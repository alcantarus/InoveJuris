import { describe, expect, it } from 'vitest'
import {
  createTenantGuardProxy,
  injectsEnvironment,
  injectsOrganization,
  isMissingOrganizationColumnError,
  requiresOrganization,
  scopeBrowserWritePayload,
  scopeServerWritePayload,
  tenantScopeKind,
  TENANT_SCOPE_MISSING_CODE,
} from '@/lib/tenant-scope'
import { sanitizeBrowserSelect, stripInssPasswordFromWrite } from '@/lib/parceiros/privacy'

// Fase 1 — Frente B: primeira cobertura da fronteira de isolamento
// (Proxy environment+organization). Builder falso registra a cadeia; nenhum
// banco, nenhum process.env.

type Call = { method: string; args: unknown[] }

function fakeBuilder(result: unknown = { data: [{ id: 1 }], error: null }) {
  const calls: Call[] = []
  const builder: any = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'then') {
          return (onFulfilled: any, onRejected: any) =>
            Promise.resolve(result).then(onFulfilled, onRejected)
        }
        return (...args: unknown[]) => {
          calls.push({ method: String(prop), args })
          return builder
        }
      },
    },
  )
  return { builder, calls }
}

function guard(
  table: string,
  organizationId: () => string | null,
  awaitReady?: () => Promise<void>,
) {
  const { builder, calls } = fakeBuilder()
  const proxy = createTenantGuardProxy(builder, {
    table,
    environment: 'test',
    getOrganizationId: organizationId,
    awaitReady,
    sanitizeSelect: (t, columns) => sanitizeBrowserSelect(t, columns as any),
    stripWriteSecrets: (t, data) => (t === 'clients' ? stripInssPasswordFromWrite(data) : data),
  })
  return { proxy, calls }
}

const eqCalls = (calls: Call[]) => calls.filter((c) => c.method === 'eq').map((c) => c.args)

describe('classificação de escopo', () => {
  it('tenant completo injeta environment+organization e exige org', () => {
    for (const table of ['clients', 'contracts', 'process_deadlines', 'files', 'generated_documents', 'member_invites']) {
      expect(tenantScopeKind(table)).toBe('organization')
      expect(requiresOrganization(table)).toBe(true)
      expect(injectsOrganization(table)).toBe(true)
      expect(injectsEnvironment(table)).toBe(true)
    }
  })

  it('pré-SQL (leads/publications) exige org mas não injeta organization_id', () => {
    for (const table of ['leads', 'publications', 'publication_sync_log']) {
      expect(tenantScopeKind(table)).toBe('environment-pending-organization')
      expect(requiresOrganization(table)).toBe(true)
      expect(injectsOrganization(table)).toBe(false)
      expect(injectsEnvironment(table)).toBe(true)
    }
  })

  it('exceções globais/membership não exigem org nem injetam escopo', () => {
    for (const table of ['users', 'organizations', 'permissions', 'permission_aliases', 'client_onboarding_tokens', 'indicator_tokens', 'contract_diseases']) {
      expect(requiresOrganization(table)).toBe(false)
      expect(injectsEnvironment(table)).toBe(false)
      expect(injectsOrganization(table)).toBe(false)
    }
    expect(tenantScopeKind('user_organizations')).toBe('membership')
    expect(requiresOrganization('user_organizations')).toBe(false)
  })

  it('tabela não classificada cai no padrão pré-SQL fail-closed', () => {
    expect(tenantScopeKind('tabela_nova_qualquer')).toBe('environment-pending-organization')
    expect(requiresOrganization('tabela_nova_qualquer')).toBe(true)
    expect(injectsOrganization('tabela_nova_qualquer')).toBe(false)
  })

  it('audit_logs só environment, sem exigir org', () => {
    expect(tenantScopeKind('audit_logs')).toBe('environment')
    expect(requiresOrganization('audit_logs')).toBe(false)
    expect(injectsOrganization('audit_logs')).toBe(false)
  })
})

describe('Proxy fail-closed sem organização', () => {
  it('select em clients sem org devolve erro legível e não executa a query', async () => {
    const { proxy, calls } = guard('clients', () => null, async () => {})
    const result = await proxy.select('*')
    expect(result.data).toBeNull()
    expect(result.error.code).toBe(TENANT_SCOPE_MISSING_CODE)
    expect(result.error.message).toContain('sem organização ativa')
    // select+eq foram montados, mas o builder nunca foi executado (then do
    // builder falso não roda): nenhum eq de organization_id saiu.
    expect(eqCalls(calls)).not.toContainEqual(['organization_id', null])
  })

  it('insert em contracts sem org não grava (erro, sem chamar insert)', async () => {
    const { proxy, calls } = guard('contracts', () => null, async () => {})
    const result = await proxy.insert([{ name: 'x' }]).select('id')
    expect(result.error.code).toBe(TENANT_SCOPE_MISSING_CODE)
    expect(calls.find((c) => c.method === 'insert')).toBeUndefined()
  })

  it('leads/publications sem org também falham fechado (pré-SQL)', async () => {
    for (const table of ['leads', 'publications']) {
      const { proxy } = guard(table, () => null, async () => {})
      const result = await proxy.select('*')
      expect(result.error.code).toBe(TENANT_SCOPE_MISSING_CODE)
    }
  })

  it('exceção global (users/permissions) consulta sem org — bootstrap/login', async () => {
    for (const table of ['users', 'permissions', 'indicator_tokens']) {
      const { proxy, calls } = guard(table, () => null, async () => {})
      const result = await proxy.select('id')
      expect(result.error).toBeNull()
      expect(eqCalls(calls)).toEqual([])
    }
  })
})

describe('Proxy com organização: injeção de escopo', () => {
  it('select injeta environment+organization da sessão', async () => {
    const { proxy, calls } = guard('clients', () => 'org-1')
    const result = await proxy.select('id, name').eq('id', 7)
    expect(result.error).toBeNull()
    expect(eqCalls(calls)).toContainEqual(['environment', 'test'])
    expect(eqCalls(calls)).toContainEqual(['organization_id', 'org-1'])
  })

  it('organização que chega no bootstrap é aplicada na execução', async () => {
    let org: string | null = null
    const { proxy, calls } = guard('processes', () => org, async () => {
      org = 'org-boot'
    })
    const result = await proxy.select('id')
    expect(result.error).toBeNull()
    expect(eqCalls(calls)).toContainEqual(['organization_id', 'org-boot'])
  })

  it('insert montado antes do bootstrap grava com escopo da sessão (replay)', async () => {
    let org: string | null = null
    const { proxy, calls } = guard('contracts', () => org, async () => {
      org = 'org-boot'
    })
    const result = await proxy
      .insert([{ name: 'x', environment: 'production', organization_id: 'org-forjada' }])
      .select('id')
    expect(result.error).toBeNull()
    const insert = calls.find((c) => c.method === 'insert')
    expect(insert?.args[0]).toEqual([
      { name: 'x', environment: 'test', organization_id: 'org-boot' },
    ])
  })

  it('insert sobrescreve environment/organization forjados pela tela', async () => {
    const { proxy, calls } = guard('clients', () => 'org-1')
    await proxy.insert({ name: 'x', environment: 'production', organization_id: 'outra' })
    const insert = calls.find((c) => c.method === 'insert')
    expect((insert?.args[0] as any).environment).toBe('test')
    expect((insert?.args[0] as any).organization_id).toBe('org-1')
  })

  it('update filtra environment+organization e sobrescreve escopo do payload', async () => {
    const { proxy, calls } = guard('clients', () => 'org-1')
    await proxy.update({ name: 'y', organization_id: 'outra' }).eq('id', 3)
    const update = calls.find((c) => c.method === 'update')
    expect((update?.args[0] as any).organization_id).toBe('org-1')
    expect(eqCalls(calls)).toContainEqual(['environment', 'test'])
    expect(eqCalls(calls)).toContainEqual(['organization_id', 'org-1'])
  })

  it('delete filtra environment+organization', async () => {
    const { proxy, calls } = guard('tasks', () => 'org-1')
    await proxy.delete().eq('id', 3)
    expect(eqCalls(calls)).toContainEqual(['environment', 'test'])
    expect(eqCalls(calls)).toContainEqual(['organization_id', 'org-1'])
  })

  it('pré-SQL: publications filtra só environment, sem organization_id', async () => {
    const { proxy, calls } = guard('publications', () => 'org-1')
    const result = await proxy.select('*').eq('id', 1)
    expect(result.error).toBeNull()
    expect(eqCalls(calls)).toContainEqual(['environment', 'test'])
    expect(eqCalls(calls).some(([col]) => col === 'organization_id')).toBe(false)
  })
})

describe('guarda de segredos da Fase 0 preservada', () => {
  it("select('*') em clients sai sem inssPassword", async () => {
    const { proxy, calls } = guard('clients', () => 'org-1')
    await proxy.select('*')
    const select = calls.find((c) => c.method === 'select')
    expect(String(select?.args[0])).not.toContain('inssPassword')
  })

  it("select('*') em users sai sem password/mfa_secret", async () => {
    const { proxy, calls } = guard('users', () => null)
    await proxy.select('*')
    const select = calls.find((c) => c.method === 'select')
    expect(String(select?.args[0])).not.toContain('password')
    expect(String(select?.args[0])).not.toContain('mfa_secret')
  })

  it('escrita em clients nunca carrega inssPassword', async () => {
    const { proxy, calls } = guard('clients', () => 'org-1')
    await proxy.insert({ name: 'x', inssPassword: 'segredo' })
    const insert = calls.find((c) => c.method === 'insert')
    expect(insert?.args[0]).not.toHaveProperty('inssPassword')
  })
})

describe('payload de escrita servidor (supabase-server alinhado)', () => {
  it('preenche escopo do ctx quando o chamador não declara', () => {
    expect(scopeServerWritePayload('clients', { name: 'x' }, 'test', 'org-1')).toEqual({
      name: 'x',
      environment: 'test',
      organization_id: 'org-1',
    })
  })

  it('environment divergente do ctx é erro, não sobrescrita silenciosa', () => {
    expect(() =>
      scopeServerWritePayload('clients', { environment: 'production' }, 'test', 'org-1'),
    ).toThrow(/divergente/)
  })

  it('organization_id divergente do ctx é erro', () => {
    expect(() =>
      scopeServerWritePayload('clients', { organization_id: 'outra' }, 'test', 'org-1'),
    ).toThrow(/divergente/)
  })

  it('global/membership passam intactos; pré-SQL não injeta org', () => {
    expect(scopeServerWritePayload('users', { name: 'x' }, 'test', 'org-1')).toEqual({ name: 'x' })
    expect(scopeServerWritePayload('leads', { name: 'x' }, 'test', 'org-1')).toEqual({
      name: 'x',
      environment: 'test',
    })
  })

  it('navegador pré-SQL remove organization_id do payload (não quebra pré-SQL)', () => {
    expect(
      scopeBrowserWritePayload('leads', { name: 'x', organization_id: 'org-1' }, 'test', 'org-1'),
    ).toEqual({ name: 'x', environment: 'test' })
  })
})

describe('degradação pré-SQL', () => {
  it('reconhece erro de coluna organization_id inexistente', () => {
    expect(
      isMissingOrganizationColumnError({ message: "Could not find the 'organization_id' column of 'publications' in the schema cache" }),
    ).toBe(true)
    expect(
      isMissingOrganizationColumnError({ message: 'column publications.organization_id does not exist' }),
    ).toBe(true)
    expect(isMissingOrganizationColumnError({ message: 'permission denied' })).toBe(false)
  })
})
