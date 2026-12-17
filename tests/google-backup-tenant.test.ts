import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { GoogleConnectionPublic } from '@/lib/google/connection'
import { resolveBackupDriveAccess } from '@/lib/google-drive'
import { backupRoute, LEGADO_GOOGLE_ORGS } from '@/lib/google/routine-switch'

const env = (v?: string) =>
  ({ GOOGLE_TENANT_BACKUP: v } as unknown as NodeJS.ProcessEnv)
const root = process.cwd()
const read = (path: string) => readFileSync(join(root, path), 'utf8')

const status: GoogleConnectionPublic = {
  connected: true,
  status: 'connected',
  environment: 'test',
  organizationId: LEGADO_GOOGLE_ORGS.test,
  googleAccountEmail: 'escritorio@example.com',
  googleAccountName: null,
  googleAccountPicture: null,
  scopes: [],
  acervoFolderId: 'pasta-acervo',
  acervoFolderName: 'InoveJuris/Acervo',
  backupFolderId: 'pasta-backups-tenant',
  backupFolderName: 'InoveJuris/Backups',
  connectedBy: 1,
  connectedAt: null,
  lastTestAt: null,
  lastError: null,
}

describe('chave GOOGLE_TENANT_BACKUP', () => {
  it('vale só no ambiente+organização exatos', () => {
    const scope = { environment: 'test' as const, organizationId: LEGADO_GOOGLE_ORGS.test }
    expect(backupRoute(scope, env(`test:${scope.organizationId}`))).toBe('tenant')
    expect(backupRoute({ environment: 'production', organizationId: scope.organizationId }, env(`test:${scope.organizationId}`))).toBe('bloqueado')
    expect(backupRoute(scope, env())).toBe('legado')
    expect(backupRoute({ environment: 'test', organizationId: 'outro-escritorio' }, env())).toBe('bloqueado')
  })

  it('tenant resolve conta e pasta Backups dele sem consultar legado', async () => {
    const supabase = { from: vi.fn(() => { throw new Error('legado não pode ser consultado') }) }
    const access = await resolveBackupDriveAccess(
      supabase as any,
      'test',
      LEGADO_GOOGLE_ORGS.test,
      7,
      {
        deps: {
          env: env(`test:${LEGADO_GOOGLE_ORGS.test}`),
          getStatus: async () => status,
          getTenantToken: async () => 'token-tenant',
        },
      }
    )
    expect(access).toMatchObject({
      route: 'tenant',
      token: 'token-tenant',
      folder: 'InoveJuris/Backups',
      folderId: 'pasta-backups-tenant',
    })
  })

  it('tenant sem conexão e outro escritório falham fechados', async () => {
    await expect(resolveBackupDriveAccess(
      {} as any,
      'test',
      LEGADO_GOOGLE_ORGS.test,
      7,
      {
        deps: {
          env: env(`test:${LEGADO_GOOGLE_ORGS.test}`),
          getStatus: async () => ({ ...status, connected: false, status: 'not_connected' }),
        },
      }
    )).rejects.toThrow(/conta Google do escritório/)
    await expect(resolveBackupDriveAccess(
      {} as any,
      'test',
      'outro-escritorio',
      7,
      { deps: { env: env() } }
    )).rejects.toThrow(/conta Google do escritório/)
  })
})

describe('sem fallback para qualquer tenant', () => {
  it('legado e config só leem escopo exato', () => {
    const drive = read('lib/google-drive.ts')
    expect(drive).not.toContain('qualquer registro')
    expect(drive).not.toContain('org especifica -> global')
    expect(drive).toContain("eq('organization_id', organizationId)")
    expect(drive).toContain('backupRoute(scope')
  })

  it('agente local não lê token legado nem apaga no Drive', () => {
    const agent = read('local-agent.js')
    expect(agent).not.toContain("eq('key', 'backup_google_drive')")
    expect(agent).not.toContain('refresh_token: credenciais.refresh_token')
    expect(agent).not.toContain('GOOGLE_CLIENT_SECRET')
    expect(agent).toContain('/api/backup/google/agent')
    expect(agent).toContain("action: 'sessions'")
    expect(agent).toContain("action: 'retention'")
    expect(agent).toContain('escopoDoManifestoLocal')
  })

  it('broker valida conjunto de 4 com carimbo único e não devolve token', () => {
    const broker = read('app/api/backup/google/agent/route.ts')
    expect(broker).toContain('timingSafeEqual')
    expect(broker).toContain('completo\\.(dump|sql)')
    expect(broker).toContain('storage\\.zip')
    expect(broker).toContain('manifesto\\.json')
    expect(broker).toContain('carimbos divergentes')
    expect(broker).not.toContain('accessToken')
    expect(broker).not.toContain('refreshToken')
  })

  it('OAuth legado não grava token quando a rota virou tenant', () => {
    expect(read('app/api/backup/google/auth-url/route.ts')).toContain("rota === 'tenant'")
    expect(read('app/api/backup/google/callback/route.ts')).toContain("!== 'legado'")
  })
})
