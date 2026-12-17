import { describe, expect, it, vi } from 'vitest'
import {
  chooseFolder,
  ensureFolder,
  ensureFolderPath,
  ensureOrganizationFolder,
  folderNameKey,
  listDriveChildren,
  renameDriveFile,
  FOLDER_MARKER_PROPERTY,
  ORGANIZATION_FOLDER_PROPERTY,
} from '@/lib/files/drive'

const ORG = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
const OUTRA = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'

interface PastaFake {
  id: string
  name: string
  parents: string[]
  appProperties?: Record<string, string>
  createdTime?: string
  trashed?: boolean
  mimeType?: string
}

/**
 * Drive falso mínimo com a semântica nova: lista as filhas do pai
 * (sem filtro de nome), cria, marca appProperties e manda p/ lixeira.
 * `invisiveis` simula o drive.file: pasta criada por outro cliente
 * OAuth (legado) não aparece na listagem deste token.
 */
function driveFake(iniciais: PastaFake[], invisiveis: string[] = []) {
  const pastas = [...iniciais]
  const chamadas: Array<{ method: string; url: string; body?: any }> = []
  let sequencia = 0
  const fetchFake = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method || 'GET'
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    chamadas.push({ method, url: String(url), body })
    const json = (valor: unknown) => ({
      ok: true,
      status: 200,
      json: async () => valor,
      headers: { get: () => null },
    })
    const caminho = String(url)
    if (method === 'GET' && caminho.includes('?q=')) {
      const q = decodeURIComponent(new URL(caminho).searchParams.get('q') || '')
      const pai = /'([^']*)' in parents/.exec(q)?.[1]
      return json({
        files: pastas
          .filter((p) => !p.trashed && !invisiveis.includes(p.id))
          .filter((p) => p.parents.includes(pai || ''))
          .map((p) => ({ ...p, mimeType: 'application/vnd.google-apps.folder' })),
      })
    }
    if (method === 'GET') {
      const id = decodeURIComponent(caminho.split('/files/')[1].split('?')[0])
      const pasta = pastas.find((p) => p.id === id && !invisiveis.includes(p.id))
      if (!pasta) {
        return {
          ok: false, status: 404,
          json: async () => ({ error: { message: 'File not found' } }),
          headers: { get: () => null },
        }
      }
      return json({
        id: pasta.id, name: pasta.name, parents: pasta.parents,
        trashed: Boolean(pasta.trashed),
        mimeType: pasta.mimeType || 'application/vnd.google-apps.folder',
        appProperties: pasta.appProperties,
      })
    }
    if (method === 'POST') {
      sequencia += 1
      const pasta: PastaFake = {
        id: `criada-${sequencia}`,
        name: body.name,
        parents: body.parents,
        appProperties: body.appProperties,
        createdTime: `2026-12-17T19:00:0${sequencia}Z`,
      }
      pastas.push(pasta)
      return json({ id: pasta.id })
    }
    if (method === 'PATCH') {
      const id = decodeURIComponent(caminho.split('/files/')[1].split('?')[0])
      const pasta = pastas.find((p) => p.id === id)
      if (pasta && body?.appProperties) {
        pasta.appProperties = { ...pasta.appProperties, ...body.appProperties }
      }
      if (pasta && typeof body?.name === 'string') pasta.name = body.name
      if (pasta && body?.trashed === true) pasta.trashed = true
      return json({
        id,
        name: pasta?.name,
        parents: pasta?.parents,
        trashed: Boolean(pasta?.trashed),
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: pasta?.appProperties,
      })
    }
    throw new Error(`método inesperado ${method}`)
  })
  return { pastas, chamadas, deps: { fetch: fetchFake as unknown as typeof fetch, apiUrl: 'https://drive.test/v3' } }
}

describe('pasta da organização no Drive sem duplicar', () => {
  it('reaproveita a pasta existente com nome exato e marca a posse', async () => {
    const fake = driveFake([
      { id: 'existente', name: 'InoveJuris Demonstração', parents: ['acervo'] },
      // A duplicada com sufixo de uma rodada anterior fica intocada: os
      // arquivos dela continuam baixáveis pelo índice, não pelo caminho.
      { id: 'sufixo', name: 'InoveJuris Demonstração (cf4c416b)', parents: ['acervo'] },
    ])
    const resolvida = await ensureOrganizationFolder(
      'acervo', 'InoveJuris Demonstração', ORG, 'token', fake.deps
    )
    expect(resolvida).toEqual({
      folderId: 'existente',
      folderName: 'InoveJuris Demonstração',
      collision: false,
    })
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
    expect(fake.pastas.find((p) => p.id === 'existente')?.appProperties)
      .toEqual({ [ORGANIZATION_FOLDER_PROPERTY]: ORG })
    expect(fake.pastas.find((p) => p.id === 'sufixo')).toBeTruthy()
  })

  it('sem pasta existente cria com nome exato, já marcada, sem sufixo', async () => {
    const fake = driveFake([])
    const resolvida = await ensureOrganizationFolder(
      'acervo', 'Alcântara Advocacia', OUTRA, 'token', fake.deps
    )
    expect(resolvida.folderName).toBe('Alcântara Advocacia')
    expect(resolvida.collision).toBe(false)
    expect(fake.pastas).toHaveLength(1)
    expect(fake.pastas[0].appProperties).toEqual({ [ORGANIZATION_FOLDER_PROPERTY]: OUTRA })
  })

  it('sufixo só quando o nome exato é comprovadamente de outra organização', async () => {
    const fake = driveFake([
      {
        id: 'outra',
        name: 'Escritório Central',
        parents: ['acervo'],
        appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: OUTRA },
      },
    ])
    const resolvida = await ensureOrganizationFolder(
      'acervo', 'Escritório Central', ORG, 'token', fake.deps
    )
    expect(resolvida.folderName).toBe('Escritório Central (cf4c416b)')
    expect(resolvida.collision).toBe(true)
    expect(fake.pastas.find((p) => p.id === resolvida.folderId)?.appProperties)
      .toEqual({ [ORGANIZATION_FOLDER_PROPERTY]: ORG })
  })

  it('caminho completo grava dentro da pasta exata existente', async () => {
    const fake = driveFake([
      { id: 'acervo', name: 'Acervo', parents: ['raiz'] },
      { id: 'org', name: 'InoveJuris Demonstração', parents: ['acervo'] },
    ])
    const { path } = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'raiz' },
      ['Acervo', 'InoveJuris Demonstração', 'Homologação', 'Clientes', 'Maria Silva (7)', 'Contratos'],
      'token',
      fake.deps,
      { organizationSegmentIndex: 1, organizationId: ORG }
    )
    expect(path).toBe('Acervo/InoveJuris Demonstração/Homologação/Clientes/Maria Silva (7)/Contratos')
    expect(fake.pastas.filter((p) => p.name.includes('(cf4c416b)'))).toHaveLength(0)
  })
})

describe('duplicação "Produção (1)" de 17/12/2026', () => {
  it('chave de nome ignora acento, caixa e forma Unicode', () => {
    expect(folderNameKey('Produção')).toBe(folderNameKey('Producao'))
    expect(folderNameKey('PRODUÇÃO')).toBe(folderNameKey('produção'))
    expect(folderNameKey('Produção'.normalize('NFD'))).toBe(folderNameKey('Produção'))
    expect(folderNameKey('  Documentos   gerados ')).toBe('documentos gerados')
  })

  it('variante de acento visível é reaproveitada, nunca nasce segunda', async () => {
    const fake = driveFake([
      { id: 'sem-acento', name: 'Producao', parents: ['org'] },
    ])
    const id = await ensureFolder('org', 'Produção', 'token', fake.deps)
    expect(id).toBe('sem-acento')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('duplicadas visíveis convergem para a mais antiga', async () => {
    const fake = driveFake([
      { id: 'nova', name: 'Produção', parents: ['org'], createdTime: '2026-12-17T19:28:00Z' },
      { id: 'antiga', name: 'Produção', parents: ['org'], createdTime: '2026-12-17T18:39:00Z' },
    ])
    const id = await ensureFolder('org', 'Produção', 'token', fake.deps)
    expect(id).toBe('antiga')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('marcador determinístico vence nome e sobrevive a renomear', async () => {
    const fake = driveFake([
      { id: 'renomeada', name: 'Produção 2026', parents: ['org'],
        appProperties: { [FOLDER_MARKER_PROPERTY]: 'chave-1' } },
      { id: 'homonima', name: 'Produção', parents: ['org'] },
    ])
    const id = await ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'chave-1' })
    expect(id).toBe('renomeada')
  })

  it('criações simultâneas na mesma instância geram uma pasta só', async () => {
    const fake = driveFake([])
    const [a, b] = await Promise.all([
      ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' }),
      ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' }),
    ])
    expect(a).toBe(b)
    expect(fake.pastas.filter((p) => !p.trashed)).toHaveLength(1)
  })

  it('pasta legada invisível ao drive.file: cria a canônica do app uma vez e reaproveita', async () => {
    // Produção legada existe no Drive, mas este token não a enxerga.
    const fake = driveFake(
      [{ id: 'legada', name: 'Produção', parents: ['org'] }],
      ['legada']
    )
    const primeira = await ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' })
    const segunda = await ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' })
    expect(primeira).not.toBe('legada')
    expect(segunda).toBe(primeira)
    expect(fake.pastas.filter((p) => p.id !== 'legada' && !p.trashed)).toHaveLength(1)
  })

  it('cache de IDs válido evita busca; inválido resolve e atualiza', async () => {
    const fake = driveFake([
      { id: 'org', name: 'Alcântara Advocacia', parents: ['acervo'],
        appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: OUTRA } },
      { id: 'prod', name: 'Produção', parents: ['org'] },
    ])
    const gravados: Array<[string, string]> = []
    let cacheOrg: string | null = 'org'
    let cacheProd: string | null = 'prod'
    let leituras = 0
    const folderCache = {
      get: async (pathKey: string) => {
        // ordem dos segmentos: org, depois Produção
        leituras += 1
        return leituras % 2 === 1 ? cacheOrg : cacheProd
      },
      put: async (pathKey: string, folderId: string) => {
        gravados.push([pathKey, folderId])
      },
    }
    const ok = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'acervo' },
      ['Alcântara Advocacia', 'Produção'],
      'token', fake.deps,
      { organizationSegmentIndex: 0, organizationId: OUTRA, folderCache }
    )
    expect(ok.folderId).toBe('prod')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)

    // Cache apontando para pasta apagada/invisível: resolve de novo.
    cacheOrg = 'sumiu'
    cacheProd = 'sumiu-tambem'
    const refeito = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'acervo' },
      ['Alcântara Advocacia', 'Produção'],
      'token', fake.deps,
      { organizationSegmentIndex: 0, organizationId: OUTRA, folderCache }
    )
    expect(refeito.folderId).toBe('prod')
    expect(gravados.length).toBeGreaterThan(0)
  })

  it('chooseFolder é determinístico sem createdTime (desempate por id)', () => {
    const escolhida = chooseFolder(
      [
        { id: 'b', name: 'Produção' },
        { id: 'a', name: 'Produção' },
      ],
      'Produção'
    )
    expect(escolhida?.id).toBe('a')
  })
})

describe('pasta de ambiente exata — prevenção de duplicada', () => {
  it('marcador de outro escopo falha fechado: não adota nem cria duplicada', async () => {
    const fake = driveFake([
      { id: 'outro-escopo', name: 'Produção', parents: ['org'],
        appProperties: { [FOLDER_MARKER_PROPERTY]: 'marcador-de-outro' } },
    ])
    await expect(
      ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' })
    ).rejects.toMatchObject({ code: 'folder_marker_conflict' })
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
    expect(fake.pastas).toHaveLength(1)
  })

  it('árvore marcada por outra rota/ambiente é adotada, sem bloquear nem duplicar (Marketing 17/12)', async () => {
    // Caso real: Acervo/Produção/Marketing marcados pela conexão nova
    // (tenant) e depois o upload do Marketing volta pelo legado. O
    // marcador antigo fazia POST /api/files falhar com "pasta Acervo
    // pertence a outro ambiente/organização".
    const fake = driveFake([
      { id: 'acervo', name: 'Acervo', parents: ['raiz'],
        appProperties: { [FOLDER_MARKER_PROPERTY]: 'marcador-tenant-producao' } },
      { id: 'org', name: 'Alcântara Advocacia', parents: ['acervo'],
        appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: OUTRA } },
      { id: 'prod', name: 'Produção', parents: ['org'],
        appProperties: { [FOLDER_MARKER_PROPERTY]: 'marcador-tenant-producao' } },
      { id: 'mkt', name: 'Marketing', parents: ['prod'],
        appProperties: { [FOLDER_MARKER_PROPERTY]: 'marcador-tenant-producao' } },
    ])
    const resolvido = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'raiz' },
      ['Acervo', 'Alcântara Advocacia', 'Produção', 'Marketing'],
      'token',
      fake.deps,
      {
        organizationSegmentIndex: 1,
        organizationId: OUTRA,
        markerSeed: `legado:production:${OUTRA}`,
      }
    )
    expect(resolvido.folderId).toBe('mkt')
    expect(resolvido.folderIds).toEqual(['acervo', 'org', 'prod', 'mkt'])
    expect(resolvido.path).toBe('Acervo/Alcântara Advocacia/Produção/Marketing')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
    expect(fake.pastas).toHaveLength(4)

    // E o caminho inverso (tenant depois do legado) converge igual.
    const deNovo = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'raiz' },
      ['Acervo', 'Alcântara Advocacia', 'Produção', 'Marketing'],
      'token',
      fake.deps,
      {
        organizationSegmentIndex: 1,
        organizationId: OUTRA,
        markerSeed: `tenant:production:${OUTRA}`,
      }
    )
    expect(deNovo.folderId).toBe('mkt')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('variante normalizada escolhida é renomeada para o nome exato', async () => {
    const fake = driveFake([
      { id: 'sem-acento', name: 'Producao', parents: ['org'] },
    ])
    const id = await ensureFolder('org', 'Produção', 'token', fake.deps, { markerValue: 'k' })
    expect(id).toBe('sem-acento')
    expect(fake.pastas[0].name).toBe('Produção')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
    expect(
      fake.chamadas.some((c) => c.method === 'PATCH' && c.body?.name === 'Produção')
    ).toBe(true)
  })

  it('cache com nome variante renomeia para exato antes de usar', async () => {
    const fake = driveFake([
      { id: 'org', name: 'Alcântara Advocacia', parents: ['acervo'],
        appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: OUTRA } },
      { id: 'prod', name: 'Producao', parents: ['org'] },
    ])
    let leituras = 0
    const folderCache = {
      get: async () => {
        leituras += 1
        return leituras % 2 === 1 ? 'org' : 'prod'
      },
      put: async () => undefined,
    }
    const resolvido = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'acervo' },
      ['Alcântara Advocacia', 'Produção'],
      'token', fake.deps,
      { organizationSegmentIndex: 0, organizationId: OUTRA, folderCache }
    )
    expect(resolvido.folderId).toBe('prod')
    expect(resolvido.folderIds).toEqual(['org', 'prod'])
    expect(fake.pastas.find((p) => p.id === 'prod')?.name).toBe('Produção')
    expect(fake.chamadas.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('cache da organização com sufixo de colisão é preservado', async () => {
    const fake = driveFake([
      { id: 'org', name: 'Alcântara Advocacia (eaf29983)', parents: ['acervo'],
        appProperties: { [ORGANIZATION_FOLDER_PROPERTY]: OUTRA } },
      { id: 'prod', name: 'Produção', parents: ['org'] },
    ])
    let leituras = 0
    const folderCache = {
      get: async () => {
        leituras += 1
        return leituras % 2 === 1 ? 'org' : 'prod'
      },
      put: async () => undefined,
    }
    const resolvido = await ensureFolderPath(
      { clientEmail: '', privateKey: '', rootFolderId: 'acervo' },
      ['Alcântara Advocacia', 'Produção'],
      'token', fake.deps,
      { organizationSegmentIndex: 0, organizationId: OUTRA, folderCache }
    )
    expect(resolvido.folderId).toBe('prod')
    expect(fake.pastas.find((p) => p.id === 'org')?.name)
      .toBe('Alcântara Advocacia (eaf29983)')
  })

  it('listDriveChildren pagina e renameDriveFile confere o nome exato', async () => {
    const paginas = [
      { files: [{ id: 'a', name: 'A', mimeType: 'application/pdf', parents: ['pai'] }], nextPageToken: 'p2' },
      { files: [{ id: 'b', name: 'B', mimeType: 'application/vnd.google-apps.folder', parents: ['pai'] }] },
    ]
    let chamada = 0
    const fetchFake = vi.fn(async (url: string, init: RequestInit = {}) => {
      const json = (valor: unknown) => ({
        ok: true, status: 200, json: async () => valor,
        headers: { get: () => null },
      })
      if ((init.method || 'GET') === 'PATCH') {
        return json({ id: 'a', name: 'Produção (legado arquivado 2026-12-17)', parents: ['pai'], trashed: false })
      }
      return json(paginas[chamada++])
    })
    const deps = { fetch: fetchFake as unknown as typeof fetch, apiUrl: 'https://drive.test/v3' }
    const filhos = await listDriveChildren('pai', 'token', deps)
    expect(filhos.map((f) => f.id)).toEqual(['a', 'b'])
    const renomeado = await renameDriveFile(
      'a', 'Produção (legado arquivado 2026-12-17)', 'token', deps
    )
    expect(renomeado.name).toBe('Produção (legado arquivado 2026-12-17)')
  })
})
