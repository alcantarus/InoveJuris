// Regressões da auditoria de segurança de 16/12/2026 (pacotes de código):
// A1 set_expiration, A2 menor fail-closed (Parceiros/Documentos/Cofre/
// alertas/busca), M1 logs, B1 open redirect, B3 GCM, M5 cofre,
// M7 DJEN, M13 advogados órfãos, M14 dedupe mínimo.
// Sem banco real, sem segredo real, escopo sempre production/test+organização
// (aqui: environment='test' + ORG fixa).

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ORG = 'org-demo'

type Row = Record<string, any>

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  permissions: new Set<string>(),
}))

class FakeQuery {
  private filters: Array<(row: Row) => boolean> = []
  private limitCount: number | null = null
  private operation: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | Row[] | null = null

  constructor(private table: string) {}

  select() { return this }
  eq(column: string, value: unknown) {
    const col = column.replace(/^"|"$/g, '')
    this.filters.push((row) => String(row[col]) === String(value))
    return this
  }
  neq(column: string, value: unknown) {
    this.filters.push((row) => String(row[column]) !== String(value))
    return this
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => (value === null ? row[column] == null : row[column] === value))
    return this
  }
  not() { return this }
  in(column: string, values: unknown[]) {
    const set = new Set(values.map(String))
    this.filters.push((row) => set.has(String(row[column])))
    return this
  }
  ilike(column: string, pattern: string) {
    const needle = pattern.replace(/%/g, '').toLowerCase()
    this.filters.push((row) => String(row[column] ?? '').toLowerCase().includes(needle))
    return this
  }
  or(expression: string) {
    const clauses = expression.split(',').map((clause) => {
      const ilike = clause.match(/^"?([\w]+)"?\.ilike\.%(.*)%$/)
      if (ilike) return (row: Row) => String(row[ilike[1]] ?? '').toLowerCase().includes(ilike[2].toLowerCase())
      const eq = clause.match(/^"?([\w]+)"?\.eq\.(.*)$/)
      if (eq) return (row: Row) => String(row[eq[1]]) === eq[2]
      return () => true
    })
    this.filters.push((row) => clauses.some((clause) => clause(row)))
    return this
  }
  order() { return this }
  limit(count: number) { this.limitCount = count; return this }
  insert(payload: Row | Row[]) { this.operation = 'insert'; this.payload = payload; return this }
  upsert(payload: Row | Row[]) { this.operation = 'insert'; this.payload = payload; return this }
  update(payload: Row) { this.operation = 'update'; this.payload = payload; return this }
  delete() { this.operation = 'delete'; return this }

  private rows(): Row[] {
    if (!state.tables[this.table]) state.tables[this.table] = []
    return state.tables[this.table]
  }
  private matching(): Row[] {
    const rows = this.rows().filter((row) => this.filters.every((f) => f(row)))
    return this.limitCount !== null ? rows.slice(0, this.limitCount) : rows
  }
  private execute(): { data: any; error: any } {
    if (this.operation === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload as Row]
      const inserted = items.map((item) => {
        const row = { id: this.rows().length + 1000, ...item }
        this.rows().push(row)
        return row
      })
      return { data: inserted, error: null }
    }
    if (this.operation === 'update') {
      const rows = this.matching()
      rows.forEach((row) => Object.assign(row, this.payload))
      return { data: rows, error: null }
    }
    if (this.operation === 'delete') {
      const rows = this.matching()
      state.tables[this.table] = this.rows().filter((row) => !rows.includes(row))
      return { data: rows, error: null }
    }
    return { data: this.matching(), error: null }
  }
  async maybeSingle() {
    const { data, error } = this.execute()
    return { data: Array.isArray(data) ? (data[0] ?? null) : data, error }
  }
  async single() {
    const { data, error } = this.execute()
    return { data: Array.isArray(data) ? data[0] : data, error }
  }
  then(resolve: (value: { data: any; error: any }) => void) {
    resolve(this.execute())
  }
}

function fakeDb() {
  return {
    from: (table: string) => new FakeQuery(table),
    rpc: async (_name: string, args: any) => ({
      data: state.permissions.has(String(args?.p_slug)),
      error: null,
    }),
  }
}

vi.mock('@/lib/access-audit', () => ({ logAccessAudit: vi.fn(async () => undefined) }))
vi.mock('@/lib/supabase-service', () => ({
  createServiceRoleClient: () => fakeDb(),
  ServiceRoleConfigError: class extends Error {},
}))

import { safeNextPath } from '@/lib/safe-next'
import { decideSetExpiration } from '@/lib/organizacao/set-expiration'
import { classifyDjenPublications } from '@/lib/djen-scope'
import { aadDoSegredo, cifrarSegredo, decifrarSegredo } from '@/lib/cofre/crypto'
import { getDadosPorArea, gravarValor, removerValor, revelarValor } from '@/lib/cofre/server'
import { canReadMinor, createParceiro, listParceiros, listPartnerAlerts } from '@/lib/parceiros/server'
import { excludeMinorsFromSearch, isMinorRow, redactMinorPerson } from '@/lib/parceiros/privacy'
import { redactMinorAlerts, computePartnerAlerts } from '@/lib/parceiros/alerts'
import { safeErrorLabel } from '@/lib/safe-log'
import { checkReadiness, generateBatch } from '@/lib/documents/batch'
import { generateDocument } from '@/lib/documents/service'
import { buildDocx, paragraph } from './documents/helpers/docx-fixture'
import { createFakeAdmin } from './documents/helpers/fake-admin'

process.env.COFRE_CHAVE_MESTRA = Buffer.alloc(32, 7).toString('base64')

const ctx = {
  sessionId: 'sessao-1',
  environment: 'test',
  userId: 2,
  user: { id: 2, is_superadmin: false },
  organizationId: ORG,
} as any

function baseTables(): Record<string, Row[]> {
  return {
    clients: [
      { id: 10, name: 'Maria Silva', document: '529.982.247-25', document_normalized: '52998224725', email: 'maria@exemplo.com', phone: '119999', birthDate: '1990-05-20', isMinor: false, type: 'Pessoa Física', status: 'Ativo', organization_id: ORG, environment: 'test' },
      { id: 20, name: 'Menor Silva', document: '390.533.447-05', document_normalized: '39053344705', email: 'menor@exemplo.com', phone: '118888', birthDate: '2016-05-10', isMinor: true, type: 'Pessoa Física', status: 'Ativo', organization_id: ORG, environment: 'test' },
    ],
    client_roles: [],
    client_relationships: [{ client_id: 20, valid_until: null, environment: 'test' }],
    law_areas: [{ id: 1, name: 'Previdenciário', is_enabled: true, catalog_area_id: 1, organization_id: ORG, environment: 'test' }],
    legal_area_catalog: [{ id: 1, code: 'previdenciario', name: 'Previdenciário', state: 'active' }],
    user_organizations: [{ id: 9, user_id: 2, organization_id: ORG, is_active: true, is_admin: true, is_superadmin: false }],
    organization_member_area_access: [],
    organization_member_area_grants: [],
    partner_area_field_defs: [
      { id: 5, key: 'obs', label: 'Observação', nivel: 'normal', area_code: 'previdenciario', active: true, organization_id: ORG, environment: 'test' },
    ],
    partner_area_values: [],
    partner_vault_audit: [],
    partner_alerts: [],
    users: [{ id: 2, name: 'Pessoa Teste' }],
  }
}

beforeEach(() => {
  state.tables = baseTables()
  state.permissions = new Set()
})

describe('A1 set_expiration: vínculo do ator + bloqueio de superadmin', () => {
  const base = {
    actorIsSuperadmin: false,
    actorIsActiveMember: true,
    actorCanManageMembersInTargetOrg: true,
    targetIsActiveMember: true,
    targetIsSuperadmin: false,
  }
  it('gerente da organização alvo altera membro comum', () => {
    expect(decideSetExpiration(base).ok).toBe(true)
  })
  it('ator de outro escritório (sem vínculo na alvo) é negado', () => {
    expect(decideSetExpiration({ ...base, actorIsActiveMember: false }).ok).toBe(false)
  })
  it('sem members.manage NA organização alvo é negado', () => {
    expect(decideSetExpiration({ ...base, actorCanManageMembersInTargetOrg: false }).ok).toBe(false)
  })
  it('alvo superadmin só para ator superadmin', () => {
    expect(decideSetExpiration({ ...base, targetIsSuperadmin: true }).ok).toBe(false)
    expect(decideSetExpiration({
      ...base, targetIsSuperadmin: true, actorIsSuperadmin: true,
      actorIsActiveMember: false, actorCanManageMembersInTargetOrg: false,
    }).ok).toBe(true)
  })
  it('alvo fora da organização é negado inclusive para superadmin', () => {
    expect(decideSetExpiration({ ...base, targetIsActiveMember: false, actorIsSuperadmin: true }).ok).toBe(false)
  })
})

describe('B1 open redirect por barra invertida', () => {
  it('rejeita barra invertida, // e codificações; aceita caminho interno', () => {
    for (const bad of ['/\\evil.com', '/\\\\evil.com', '//evil.com', '/%5cevil.com', '/%2fevil.com', 'https://evil.com', 'evil.com', '', null, undefined]) {
      expect(safeNextPath(bad as any)).toBe('/')
    }
    expect(safeNextPath('/convite/abc')).toBe('/convite/abc')
    expect(safeNextPath('/parceiros?aba=cliente')).toBe('/parceiros?aba=cliente')
  })
})

describe('B3 GCM authTagLength 16', () => {
  it('tag de 16 bytes e tag truncada não decifra', () => {
    const aad = aadDoSegredo({ organizationId: ORG, environment: 'test', clientId: 10, fieldKey: 'def:5' })
    const cifrado = cifrarSegredo('valor-de-teste', aad)
    expect(Buffer.from(cifrado.tag, 'base64')).toHaveLength(16)
    expect(decifrarSegredo(cifrado, aad)).toBe('valor-de-teste')
    const truncada = { ...cifrado, tag: Buffer.from(cifrado.tag, 'base64').subarray(0, 8).toString('base64') }
    expect(() => decifrarSegredo(truncada, aad)).toThrow()
  })
})

describe('A2 menor fail-closed em Parceiros', () => {
  it('canReadMinor nega sem permissão e sem organização; superadmin passa', async () => {
    expect(await canReadMinor(ctx)).toBe(false)
    expect(await canReadMinor({ ...ctx, organizationId: null })).toBe(false)
    state.permissions.add('clients.minor.read')
    expect(await canReadMinor(ctx)).toBe(true)
    state.permissions.clear()
    expect(await canReadMinor({ ...ctx, user: { id: 1, is_superadmin: true } })).toBe(true)
  })

  it('listagem redige nome/documento/contato/nascimento/idade do menor', async () => {
    const result = await listParceiros(ctx)
    const minor = result.data.find((p: any) => p.id === 20)
    expect(minor.name).not.toContain('Menor Silva')
    expect(minor.document).toBeNull()
    expect(minor.email).toBeNull()
    expect(minor.phone).toBeNull()
    expect(minor.birthDate).toBeNull()
    expect(minor.capacity.age).toBeNull()
    expect(minor.minorRedacted).toBe(true)
    const adult = result.data.find((p: any) => p.id === 10)
    expect(adult.name).toBe('Maria Silva')
  })

  it('busca não casa campo redigido: menor some do resultado de busca', async () => {
    const byDocument = await listParceiros(ctx, { search: '390533' })
    expect(byDocument.data.map((p: any) => p.id)).not.toContain(20)
    const byName = await listParceiros(ctx, { search: 'Menor Silva' })
    expect(byName.data.map((p: any) => p.id)).not.toContain(20)
    const adult = await listParceiros(ctx, { search: 'Maria' })
    expect(adult.data.map((p: any) => p.id)).toContain(10)
  })

  it('com clients.minor.read, listagem e busca voltam ao normal', async () => {
    state.permissions.add('clients.minor.read')
    const result = await listParceiros(ctx, { search: 'Menor Silva' })
    expect(result.data[0].name).toBe('Menor Silva')
    expect(result.data[0].document).toBe('390.533.447-05')
  })

  it('alertas de menor saem redigidos sem data-marco', async () => {
    // Menor faz 16 em ~60 dias a partir de uma referência fixa via birthDate.
    const soon = new Date(Date.now() + 60 * 86_400_000)
    const birth = new Date(Date.UTC(soon.getUTCFullYear() - 16, soon.getUTCMonth(), soon.getUTCDate()))
    state.tables.clients[1].birthDate = birth.toISOString().slice(0, 10)
    const alerts = await listPartnerAlerts(ctx)
    const minorAlerts = alerts.filter((a) => a.client_id === 20)
    expect(minorAlerts.length).toBeGreaterThan(0)
    for (const alert of minorAlerts) {
      expect(alert.milestone_date).toBeNull()
      expect(alert.days_until).toBeNull()
      expect(alert.type).toBe('menor_protegido')
      expect(alert.message).not.toMatch(/16|18/)
    }
    state.permissions.add('clients.minor.read')
    const full = await listPartnerAlerts(ctx)
    expect(full.some((a) => a.client_id === 20 && a.milestone_date)).toBe(true)
  })

  it('helpers puros de redação', () => {
    const redacted = redactMinorPerson({ name: 'X', document: '1', capacity: { isMinor: true, age: 9, warnings: ['a'] } })
    expect(redacted.name).not.toBe('X')
    expect(redacted.capacity.age).toBeNull()
    expect(excludeMinorsFromSearch([{ capacity: { isMinor: true } }, { capacity: { isMinor: false } }], 'x', false)).toHaveLength(1)
    expect(excludeMinorsFromSearch([{ capacity: { isMinor: true } }], '', false)).toHaveLength(1)
    expect(isMinorRow({ isMinor: false, birthDate: '2016-01-01' }, new Date('2026-12-16'))).toBe(true)
    expect(isMinorRow({ isMinor: true, birthDate: '1990-01-01' })).toBe(true)
    expect(isMinorRow({ isMinor: false, birthDate: '1990-01-01' })).toBe(false)
    const alerts = computePartnerAlerts([{ id: 1, birthDate: '2011-01-10', activeGuardianCount: 1 }], new Date(2026, 11, 16))
    expect(redactMinorAlerts(alerts, new Set([1]), false)[0].milestone_date).toBeNull()
    expect(redactMinorAlerts(alerts, new Set([1]), true)[0].milestone_date).toBeTruthy()
  })
})

describe('M14 dedupe com retorno mínimo', () => {
  it('sem clients.read, dedupe de menor devolve só id (sem oráculo 403)', async () => {
    const result = await createParceiro(ctx, {
      name: 'Outra Pessoa', document: '39053344705', roles: ['cliente'],
    })
    expect(result.reused).toBe(true)
    expect(result.person).toEqual({ id: 20, redacted: true, minorRedacted: true })
  })

  it('com clients.read mas sem minor.read, dedupe de menor continua mínimo', async () => {
    state.permissions.add('clients.read')
    const result = await createParceiro(ctx, {
      name: 'Outra Pessoa', document: '39053344705', roles: ['cliente'],
    })
    expect(result.person).toEqual({ id: 20, redacted: true, minorRedacted: true })
  })

  it('sem clients.read, dedupe de adulto também é mínimo; com leitura, completo', async () => {
    const minimal = await createParceiro(ctx, {
      name: 'Maria', document: '52998224725', roles: ['cliente'],
    })
    expect(minimal.person).toEqual({ id: 10, redacted: true })
    state.permissions.add('clients.read')
    const full = await createParceiro(ctx, {
      name: 'Maria', document: '52998224725', roles: ['cliente'],
    })
    expect((full.person as any).name).toBe('Maria Silva')
  })
})

describe('A2/M5 Cofre', () => {
  function seedValue(over: Row = {}) {
    const row = {
      id: 50, organization_id: ORG, environment: 'test', client_id: 10,
      area_code: 'previdenciario', field_def_id: 5, system_key: null,
      value_text: 'texto normal', ciphertext: null, iv: null, tag: null,
      ...over,
    }
    state.tables.partner_area_values = [row]
    return row
  }

  it('remover valor normal exige clients.update (somente-leitura não apaga)', async () => {
    seedValue()
    await expect(removerValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any))
      .rejects.toThrow(/clients\.update/)
    expect(state.tables.partner_area_values).toHaveLength(1)
    state.permissions.add('clients.update')
    await removerValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any)
    expect(state.tables.partner_area_values).toHaveLength(0)
  })

  it('remover ciphertext exige cadeado, mesmo com clients.update', async () => {
    const aad = aadDoSegredo({ organizationId: ORG, environment: 'test', clientId: 10, fieldKey: 'def:5' })
    seedValue({ value_text: null, ...cifrarSegredo('segredo', aad) })
    state.permissions.add('clients.update')
    await expect(removerValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any))
      .rejects.toThrow(/cofre/)
    state.permissions.add('vault.previdenciario.update')
    await removerValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any)
    expect(state.tables.partner_area_values).toHaveLength(0)
  })

  it('gravar sobre ciphertext de campo rebaixado exige cadeado e continua cifrando', async () => {
    const aad = aadDoSegredo({ organizationId: ORG, environment: 'test', clientId: 10, fieldKey: 'def:5' })
    seedValue({ value_text: null, ...cifrarSegredo('segredo-antigo', aad) })
    state.permissions.add('clients.update')
    await expect(gravarValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, valor: 'novo' }, fakeDb() as any))
      .rejects.toThrow(/cofre/)
    // Ciphertext intacto depois da tentativa negada.
    expect(decifrarSegredo(state.tables.partner_area_values[0] as any, aad)).toBe('segredo-antigo')
    state.permissions.add('vault.previdenciario.update')
    await gravarValor(ctx, 10, { areaCode: 'previdenciario', defId: 5, valor: 'novo-segredo' }, fakeDb() as any)
    const row = state.tables.partner_area_values[0]
    expect(row.value_text).toBeNull()
    expect(row.ciphertext).not.toContain('novo-segredo')
    expect(decifrarSegredo(row as any, aad)).toBe('novo-segredo')
  })

  it('cofre de menor exige clients.minor.read além do cadeado', async () => {
    const aad = aadDoSegredo({ organizationId: ORG, environment: 'test', clientId: 20, fieldKey: 'def:5' })
    state.tables.partner_area_values = [{
      id: 51, organization_id: ORG, environment: 'test', client_id: 20,
      area_code: 'previdenciario', field_def_id: 5, system_key: null,
      value_text: null, ...cifrarSegredo('segredo-menor', aad),
    }]
    state.permissions.add('vault.previdenciario.read')
    state.permissions.add('vault.previdenciario.update')
    await expect(getDadosPorArea(ctx, 20, fakeDb() as any)).rejects.toThrow(/minor\.read/)
    await expect(revelarValor(ctx, 20, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any))
      .rejects.toThrow(/minor\.read/)
    state.permissions.add('clients.minor.read')
    const revealed = await revelarValor(ctx, 20, { areaCode: 'previdenciario', defId: 5, confirm: true }, fakeDb() as any)
    expect(revealed.valor).toBe('segredo-menor')
  })
})

describe('M7 DJEN não reatribui organização', () => {
  it('classifica inserir/atualizar/pular outra organização', () => {
    const actions = classifyDjenPublications(
      ['a', 'b', 'c', 'd'],
      [
        { id: 1, external_id: 'b', organization_id: ORG },
        { id: 2, external_id: 'c', organization_id: 'outra-org' },
        { id: 3, external_id: 'd', organization_id: null },
      ],
      ORG,
    )
    expect(actions).toEqual([
      { kind: 'insert', externalId: 'a' },
      { kind: 'update', externalId: 'b', id: 1 },
      { kind: 'skip_other_organization', externalId: 'c' },
      { kind: 'skip_other_organization', externalId: 'd' },
    ])
  })
})

describe('A2 Documentos: geração de menor exige clients.minor.read', () => {
  const TEMPLATE_ID = 'd3f06d52-ea4f-4874-89ca-6d2e5c210c52'
  const VERSION_ID = 'f7a209f7-f32d-4ef6-b38e-ebad64921d06'
  function docTables() {
    return {
      organizations: [{ id: ORG, name: 'Escritorio Demo' }],
      document_templates: [{ id: TEMPLATE_ID, name: 'Procuracao', category: 'Pecas', organization_id: ORG, environment: 'test' }],
      document_template_versions: [{
        id: VERSION_ID, template_id: TEMPLATE_ID, version: 1,
        storage_path: 'drive://x', sha256: 'a'.repeat(64), status: 'published',
        organization_id: ORG, environment: 'test',
      }],
      template_variable_bindings: [{
        version_id: VERSION_ID, tag: 'nome_cliente', source_key: 'clients.name',
        is_required: false, formatter: null, organization_id: ORG, environment: 'test',
      }],
      clients: [
        { id: 20, name: 'Menor Silva', document: '39053344705', birthDate: '2016-05-10', isMinor: true, organization_id: ORG, environment: 'test' },
        { id: 21, name: 'Helena Silva', document: '98765432100', birthDate: '1990-01-01', isMinor: false, organization_id: ORG, environment: 'test' },
      ],
      processes: [], contracts: [], products: [], lawyers: [],
      v_client_guardians: [{
        relationship_id: 1, client_id: 20, guardian_id: 21,
        guardian_name: 'Helena Silva', guardian_document: '98765432100',
        relationship_type: 'mae', relationship_label: 'mãe',
        guardianship_type: 'guarda unilateral', is_primary: true,
        valid_from: null, valid_until: null, environment: 'test',
      }],
      shared_custody_waivers: [], files: [], generated_documents: [],
    }
  }
  function docDeps(admin: any, canReadMinorFlag: boolean) {
    return {
      admin,
      canReadMinor: canReadMinorFlag,
      loadTemplate: vi.fn(async () => ({
        buffer: buildDocx(paragraph('Outorgante: [[nome_cliente]].')),
        sha256: 'a'.repeat(64), name: 'procuracao.docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileId: 'x',
      })),
    } as any
  }

  it('readiness bloqueia sem vazar nome/responsável; lote e avulso não geram', async () => {
    const admin = createFakeAdmin(docTables())
    const readiness = await checkReadiness(ctx, [{ templateId: TEMPLATE_ID, clientId: 20 }], docDeps(admin, false))
    expect(readiness.items[0].ready).toBe(false)
    expect(readiness.items[0].pendencies.map((p) => p.code)).toContain('MINOR_READ_REQUIRED')
    expect(readiness.items[0].minor).toBeUndefined()
    expect(readiness.items[0].fileNameSuggestion).not.toContain('Menor')

    const batch = await generateBatch(
      ctx,
      { items: [{ templateId: TEMPLATE_ID, clientId: 20 }], format: 'docx', saveToAcervo: false },
      docDeps(admin, false),
    )
    expect(batch.results[0].status).toBe('blocked')
    await expect(generateDocument(ctx, { templateVersionId: VERSION_ID, clientId: 20 }, docDeps(admin, false)))
      .rejects.toThrow(/menor de idade/)
    expect(admin.tables.generated_documents).toHaveLength(0)
  })

  it('com clients.minor.read, gera normalmente', async () => {
    const admin = createFakeAdmin(docTables())
    const generated = await generateDocument(
      ctx, { templateVersionId: VERSION_ID, clientId: 20 }, docDeps(admin, true),
    )
    expect(generated.documentId).toBeTruthy()
  })
})

describe('M1 logs e guardas de fonte', () => {
  it('safeErrorLabel só devolve código/nome, nunca mensagem nem payload', () => {
    expect(safeErrorLabel({ code: '23505', message: 'duplicate key (document)=(52998224725)' })).toBe('23505')
    expect(safeErrorLabel(new Error('token abc123'))).toBe('Error')
    expect(safeErrorLabel('qualquer coisa')).toBe('erro')
    expect(safeErrorLabel(null)).toBe('erro')
  })

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) return sourceFiles(path)
      return /\.(ts|tsx)$/.test(name) ? [path] : []
    })
  }

  it('nenhum console.log em app/lib/components (token/PII fora do log)', () => {
    const offenders = ['app', 'lib', 'components']
      .flatMap(sourceFiles)
      .filter((path) => readFileSync(path, 'utf8').includes('console.log('))
    expect(offenders).toEqual([])
  })

  it('rotas críticas usam as travas novas', () => {
    const unified = readFileSync('app/api/organization/unified/route.ts', 'utf8')
    expect(unified).toContain('decideSetExpiration')
    expect(unified).toContain("p_slug: 'members.manage'")
    const djen = readFileSync('app/api/djen-sync/route.ts', 'utf8')
    expect(djen).toContain('rateLimitRequest(')
    expect(djen).toContain('classifyDjenPublications')
    expect(djen).not.toContain('.upsert(')
    const lawyers = readFileSync('app/api/lawyers/route.ts', 'utf8')
    expect(lawyers).not.toContain('adotado pela organização')
    expect(lawyers).toContain('isSuperadmin: ctx.user?.is_superadmin === true')
    const ficha = readFileSync('app/clientes/[id]/page.tsx', 'utf8')
    expect(ficha).not.toContain('Dados para inserir')
    expect(ficha).not.toContain('"addressNumber"')
  })
})
