import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  extrairIdPastaDrive,
  googleStatusPayload,
  rotuloEventoGoogle,
  type GoogleConnectionPublic,
} from '@/lib/google/connection'
import {
  GOOGLE_CONNECT_SLUG,
  GOOGLE_READ_SLUG,
  aplicarCadeadoGoogle,
  alvoParaLote,
  alvoSemCofre,
  estadoCadeadoGoogle,
  ganhosSensiveis,
  slugsGoogleDoCatalogo,
  slugsGoogleFaltantes,
  traduzirSlug,
  CATALOGO_SLUGS,
} from '@/lib/organizacao/acessos-logic'
import { isSensitiveSlug, sensitiveSlugsAboveCeiling } from '@/lib/organizacao/sensitive-slugs'

/**
 * Contrato fundação servidor × UI OAuth Google tenant.
 * Trava as divergências corrigidas: callback/aba/parâmetro, payloads
 * status/folders/disconnect, histórico só admin e cadeado em Acessos.
 */
const root = path.resolve(__dirname, '..')
const ler = (rel: string) => readFileSync(path.join(root, rel), 'utf8')
const callback = ler('app/api/integrations/google/callback/route.ts')
const statusRoute = ler('app/api/integrations/google/status/route.ts')
const foldersRoute = ler('app/api/integrations/google/folders/route.ts')
const disconnectRoute = ler('app/api/integrations/google/disconnect/route.ts')
const pagina = ler('app/configuracoes/page.tsx')
const secao = ler('components/settings/GoogleIntegrationSection.tsx')
const painel = ler('components/organizacao/AcessosPanel.tsx')
const unified = ler('app/api/organization/unified/route.ts')

const statusBase: GoogleConnectionPublic = {
  connected: true,
  status: 'connected',
  environment: 'test',
  organizationId: 'org-1',
  googleAccountEmail: 'escritorio@exemplo.com',
  googleAccountName: 'Escritório Exemplo',
  googleAccountPicture: null,
  scopes: [],
  acervoFolderId: 'pastaAcervo123',
  acervoFolderName: 'InoveJuris/Acervo',
  backupFolderId: 'pastaBackup123',
  backupFolderName: 'Backup Antigo',
  connectedBy: 7,
  connectedAt: '2026-12-17T12:00:00Z',
  lastTestAt: '2026-12-17T13:00:00Z',
  lastError: null,
}

describe('retorno OAuth: aba e parâmetro canônicos', () => {
  it('callback volta para a aba real integrations com ?google=conectado|erro', () => {
    expect(callback).toContain("tab: 'integrations'")
    expect(callback).toContain("status === 'success' ? 'conectado' : 'erro'")
    expect(callback).not.toContain("tab: 'integracoes'")
    expect(callback).not.toContain('google_oauth:')
  })

  it('página tem a aba integrations e aceita o apelido antigo', () => {
    expect(pagina).toContain("id: 'integrations', name: 'Integrações & API'")
    expect(pagina).toContain("tab === 'integracoes' ? 'integrations' : tab")
  })

  it('UI lê o contrato atual e tolera a forma antiga em cache', () => {
    expect(secao).toContain("parametros.get('google') ?? parametros.get('google_oauth')")
    expect(secao).toContain("'conectado'")
    expect(secao).toContain("mensagemDiagnosticoGoogle(parametros.get('msg'))")
  })
})

describe('payload status que a UI lê', () => {
  it('expõe email/name, pastas com caminho/link/padrão e lastTestOk', () => {
    const payload = googleStatusPayload(statusBase)
    expect(payload.email).toBe('escritorio@exemplo.com')
    expect(payload.name).toBe('Escritório Exemplo')
    expect(payload.folders.acervo).toEqual({
      id: 'pastaAcervo123',
      name: 'InoveJuris/Acervo',
      path: 'Meu Drive › InoveJuris › Acervo',
      url: 'https://drive.google.com/drive/folders/pastaAcervo123',
      isDefault: true,
    })
    expect(payload.folders.backup?.isDefault).toBe(false)
    expect(payload.lastTestOk).toBe(true)
    expect(googleStatusPayload({ ...statusBase, lastError: 'falhou' }).lastTestOk).toBe(false)
    expect(googleStatusPayload({ ...statusBase, lastTestAt: null }).lastTestOk).toBeNull()
  })

  it('UI também lê os campos originais do servidor (googleAccount*, *FolderId)', () => {
    for (const campo of ['googleAccountEmail', 'googleAccountName', 'acervoFolderId', 'backupFolderId', 'connectedByName']) {
      expect(secao, campo).toContain(campo)
    }
  })

  it('histórico só entra para admin, escopado por organização+ambiente', () => {
    expect(statusRoute).toContain('isGoogleHistoryAdmin')
    expect(statusRoute).toContain("eq('new_data->>organization_id', organizationId)")
    expect(statusRoute).toContain("eq('environment', environment)")
    expect(statusRoute).toContain('isAdmin ? carregarHistorico')
    expect(secao).toContain('estado?.isAdmin ?? ehAdminLocal')
    expect(rotuloEventoGoogle('GOOGLE_TENANT_CONNECT')).toBe('Conta Google conectada')
    expect(rotuloEventoGoogle('GOOGLE_TENANT_DISCONNECT', { revogadoNoGoogle: false })).toContain(
      'não confirmada'
    )
  })
})

describe('disconnect e folders: mesmo contrato dos dois lados', () => {
  it('UI confirma desconectar como o servidor exige', () => {
    expect(disconnectRoute).toContain('body?.confirm !== true')
    expect(secao).toContain('JSON.stringify({ confirm: true })')
    expect(secao).toContain('revogadoNoGoogle === false')
  })

  it('pastas: padrão e custom no formato do servidor, com tolerância legada', () => {
    expect(secao).toContain("action: 'ensure-default'")
    expect(secao).toContain("kind: meta.kind")
    expect(secao).toContain("'acervoFolderId' : 'backupFolderId'")
    expect(secao).not.toContain("mode: 'default'")
    expect(foldersRoute).toContain("body?.action === 'ensure-default'")
    expect(foldersRoute).toContain('options')
    expect(secao).toContain('d.options')
  })

  it('extrai id de pasta de link colado ou id puro', () => {
    expect(extrairIdPastaDrive('https://drive.google.com/drive/folders/abcDEF123_-xyz')).toBe(
      'abcDEF123_-xyz'
    )
    expect(extrairIdPastaDrive('abcDEF123_-xyz')).toBe('abcDEF123_-xyz')
    expect(extrairIdPastaDrive('não é pasta')).toBeNull()
    expect(extrairIdPastaDrive(null)).toBeNull()
  })
})

describe('Acessos: cadeado Google sem quebrar níveis nem lote', () => {
  it('slugs fora do catálogo gerenciado por área (nível não concede/revoga)', () => {
    expect(CATALOGO_SLUGS).not.toContain(GOOGLE_READ_SLUG)
    expect(CATALOGO_SLUGS).not.toContain(GOOGLE_CONNECT_SLUG)
  })

  it('cadeado off/ver/mexer, com mexer incluindo ver', () => {
    expect(aplicarCadeadoGoogle([], 'ver')).toEqual([GOOGLE_READ_SLUG])
    expect(aplicarCadeadoGoogle([], 'mexer')).toEqual([GOOGLE_CONNECT_SLUG, GOOGLE_READ_SLUG])
    expect(aplicarCadeadoGoogle([GOOGLE_CONNECT_SLUG, 'clients.read'], 'off')).toEqual(['clients.read'])
    expect(estadoCadeadoGoogle([GOOGLE_CONNECT_SLUG])).toBe('mexer')
    expect(estadoCadeadoGoogle([GOOGLE_READ_SLUG])).toBe('ver')
    expect(estadoCadeadoGoogle([])).toBe('off')
  })

  it('lote preserva o Google de cada pessoa e nunca concede novo', () => {
    const montado = ['clients.read', GOOGLE_CONNECT_SLUG, GOOGLE_READ_SLUG]
    expect(alvoSemCofre(montado)).toEqual(['clients.read'])
    expect(alvoParaLote(montado, [GOOGLE_READ_SLUG])).toEqual(['clients.read', GOOGLE_READ_SLUG])
    expect(alvoParaLote(montado, [])).toEqual(['clients.read'])
  })

  it('tradução e ganho sensível em linguagem de gente', () => {
    expect(traduzirSlug(GOOGLE_READ_SLUG)).toContain('Ver a conta Google')
    expect(traduzirSlug(GOOGLE_CONNECT_SLUG)).toContain('desconectar a conta Google')
    const ganhos = ganhosSensiveis([], [GOOGLE_CONNECT_SLUG])
    expect(ganhos.map((g) => g.id)).toContain('google')
  })

  it('teto de concessão: sensível, só quem tem ou superadmin concede', () => {
    expect(isSensitiveSlug(GOOGLE_READ_SLUG)).toBe(true)
    expect(isSensitiveSlug(GOOGLE_CONNECT_SLUG)).toBe(true)
    expect(
      sensitiveSlugsAboveCeiling({
        requested: [GOOGLE_CONNECT_SLUG],
        actorSlugs: [],
        isSuperadmin: false,
      })
    ).toEqual([GOOGLE_CONNECT_SLUG])
    expect(
      sensitiveSlugsAboveCeiling({
        requested: [GOOGLE_CONNECT_SLUG],
        actorSlugs: [GOOGLE_CONNECT_SLUG],
        isSuperadmin: false,
      })
    ).toEqual([])
  })

  it('catálogo dinâmico como o cofre: faltante nomeia o SQL', () => {
    expect(slugsGoogleDoCatalogo([{ slug: GOOGLE_READ_SLUG }, { slug: 'vault.x.read' }])).toEqual([
      GOOGLE_READ_SLUG,
    ])
    expect(slugsGoogleFaltantes([GOOGLE_CONNECT_SLUG], [GOOGLE_READ_SLUG])).toEqual([
      GOOGLE_CONNECT_SLUG,
    ])
    expect(unified).toContain('slugsGoogleExistentes')
    expect(unified).toContain('SQL-INTEGRACOES-GOOGLE-TENANT-FORWARD-20261217.sql')
    expect(painel).toContain('aplicarCadeadoGoogle')
    expect(painel).toContain('Conta Google do escritório')
  })
})
