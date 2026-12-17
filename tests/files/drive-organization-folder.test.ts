import { describe, expect, it, vi } from 'vitest'
import {
  ensureFolderPath,
  ensureOrganizationFolder,
  ORGANIZATION_FOLDER_PROPERTY,
} from '@/lib/files/drive'

const ORG = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
const OUTRA = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'

interface PastaFake {
  id: string
  name: string
  parents: string[]
  appProperties?: Record<string, string>
}

/** Drive falso mínimo: lista por nome+parente, cria e marca appProperties. */
function driveFake(iniciais: PastaFake[]) {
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
    if (method === 'GET') {
      const q = decodeURIComponent(new URL(String(url)).searchParams.get('q') || '')
      const nome = /name = '([^']*)'/.exec(q)?.[1]
      const pai = /'([^']*)' in parents/.exec(q)?.[1]
      return json({
        files: pastas.filter((p) => p.name === nome && p.parents.includes(pai || '')),
      })
    }
    if (method === 'POST') {
      sequencia += 1
      const pasta: PastaFake = {
        id: `criada-${sequencia}`,
        name: body.name,
        parents: body.parents,
        appProperties: body.appProperties,
      }
      pastas.push(pasta)
      return json({ id: pasta.id })
    }
    if (method === 'PATCH') {
      const id = decodeURIComponent(String(url).split('/files/')[1].split('?')[0])
      const pasta = pastas.find((p) => p.id === id)
      if (pasta) pasta.appProperties = { ...pasta.appProperties, ...body.appProperties }
      return json({ id })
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
