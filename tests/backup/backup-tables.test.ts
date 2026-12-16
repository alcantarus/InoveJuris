import { describe, expect, it } from 'vitest'
import {
  BACKUP_NOT_RESTORED,
  BACKUP_NOT_RESTORED_NOTICE,
  BACKUP_TABLES,
  BACKUP_USER_SAFE_COLUMNS,
  RESTORE_ALLOWED_TABLES,
  isBackupForbiddenColumn,
  sanitizeBackupRows,
} from '@/lib/backup-tables'

// Contenção Fase 0: ZIP de backup sem usuários inteiros nem segredo.
describe('sanitizeBackupRows — users por allowlist', () => {
  it('remove hash de senha, segredo MFA e auth_id; mantém identidade legível', () => {
    const { rows, removedColumns } = sanitizeBackupRows('users', [{
      id: 1, name: 'Admin', email: 'admin@exemplo.com',
      password: '$2b$hash', mfa_secret: 'BASE32SEGREDO', auth_id: 'uuid-auth',
      is_superadmin: true, environment: 'production', organization_id: 'org-1',
      mfa_enabled: true,
    }])
    expect(rows).toEqual([{
      id: 1, name: 'Admin', email: 'admin@exemplo.com',
      is_superadmin: true, environment: 'production', organization_id: 'org-1',
      mfa_enabled: true,
    }])
    expect(removedColumns).toEqual(['auth_id', 'mfa_secret', 'password'])
    expect(JSON.stringify(rows)).not.toContain('hash')
    expect(JSON.stringify(rows)).not.toContain('BASE32SEGREDO')
  })

  it('coluna nova desconhecida de users não vaza (allowlist, não denylist)', () => {
    const { rows } = sanitizeBackupRows('users', [{ id: 1, coluna_futura_secreta: 'x' }])
    expect(rows).toEqual([{ id: 1 }])
  })

  it('allowlist não contém segredo', () => {
    for (const column of BACKUP_USER_SAFE_COLUMNS) {
      expect(isBackupForbiddenColumn('users', column)).toBe(false)
    }
  })
})

describe('sanitizeBackupRows — clients e padrão de segredo', () => {
  it('clients sai sem a senha do Meu INSS, resto intacto p/ restore', () => {
    const { rows, removedColumns } = sanitizeBackupRows('clients', [{
      id: 7, name: 'Maria', document: '123', inssPassword: 'senha-inss',
      environment: 'test', organization_id: 'org-1',
    }])
    expect(rows).toEqual([{
      id: 7, name: 'Maria', document: '123', environment: 'test', organization_id: 'org-1',
    }])
    expect(removedColumns).toEqual(['inssPassword'])
  })

  it('coluna com cara de segredo sai de qualquer tabela', () => {
    const { rows } = sanitizeBackupRows('contracts', [{
      id: 1, status: 'Ativo', access_token: 'tok', api_secret: 'sec', password_hash: 'h',
    }])
    expect(rows).toEqual([{ id: 1, status: 'Ativo' }])
  })

  it('tabela de dados comum passa sem remoção', () => {
    const input = [{ id: 1, name: 'Contrato', environment: 'production', organization_id: 'org-1' }]
    const { rows, removedColumns } = sanitizeBackupRows('contracts', input)
    expect(rows).toEqual(input)
    expect(removedColumns).toEqual([])
  })
})

describe('restore não recria acesso', () => {
  it('users é export-only: fora da allowlist de restore', () => {
    expect(BACKUP_TABLES).toContain('users')
    expect(RESTORE_ALLOWED_TABLES.has('users')).toBe(false)
    expect(RESTORE_ALLOWED_TABLES.has('organizations')).toBe(false)
    expect(RESTORE_ALLOWED_TABLES.has('user_organizations')).toBe(false)
    expect(RESTORE_ALLOWED_TABLES.has('roles')).toBe(false)
  })

  it('aviso diz o que o backup não reconstrói', () => {
    expect(BACKUP_NOT_RESTORED.join(' ')).toMatch(/organiza/i)
    expect(BACKUP_NOT_RESTORED.join(' ')).toMatch(/acessos/i)
    expect(BACKUP_NOT_RESTORED_NOTICE).toMatch(/NÃO reconstrói organizações nem acessos/)
    expect(BACKUP_NOT_RESTORED_NOTICE).toMatch(/sem senhas/)
  })
})
