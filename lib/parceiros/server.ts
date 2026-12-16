// Serviço de servidor do módulo Parceiros (rotas app/api/parceiros/**).
// Escopo sempre da sessão (organização+ambiente), nunca do corpo.
// Feature-detect: sem o SQL F1, leitura degrada (todos cliente) e escrita
// de papel/fornecedor/dispensa retorna 409 explícito com a instrução.

import { createServiceRoleClient } from '@/lib/supabase-service'
import { serverCan, type SessionContext } from '@/lib/server-auth'
import { logAccessAudit } from '@/lib/access-audit'
import { activeRoles, canEndRole, isPartnerRole, UI_PARTNER_ROLES, type PartnerRole } from './roles'
import { findDuplicate, normalizeDocument, validateDocument } from './document'
import { deriveCapacity, validateGuardianPerson } from './capacity'
import { evaluateSharedCustody, type GuardianEndReason } from './custody'
import { computePartnerAlerts, redactMinorAlerts } from './alerts'
import { excludeMinorsFromSearch, isMinorRow, redactMinorPerson } from './privacy'
import { validatePartnerPayable, validateSupplierProfile, type SupplierProfileInput } from './supplier'

export class PartnerError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

type Db = ReturnType<typeof createServiceRoleClient>

export function scopeOf(ctx: SessionContext): { organizationId: string; environment: string } {
  if (!ctx.organizationId) throw new PartnerError('Organização da sessão não identificada.', 400)
  return { organizationId: ctx.organizationId, environment: ctx.environment }
}

function isMissingRelation(error: any): boolean {
  const code = String(error?.code || '')
  return code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204'
}

async function tableExists(db: Db, table: string): Promise<boolean> {
  const { error } = await db.from(table).select('*', { head: true, count: 'exact' }).limit(1)
  if (!error) return true
  if (isMissingRelation(error)) return false
  return true
}

export async function partnerSchemaReady(db: Db = createServiceRoleClient()): Promise<boolean> {
  return tableExists(db, 'client_roles')
}

function requireSchema(ready: boolean) {
  if (!ready) {
    throw new PartnerError(
      'Módulo Parceiros aguardando SQL: aplique docs/SQL-PARCEIROS-F0/F1 (FORWARD) no Supabase e tente de novo.',
      409,
    )
  }
}

const PERSON_COLUMNS = 'id, name, document, email, phone, type, status, "birthDate", "isMinor", created_at, organization_id, environment'

async function rolesMap(db: Db, ctx: SessionContext, ids: number[]): Promise<Map<number, PartnerRole[]> | null> {
  if (!ids.length) return new Map()
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('client_roles')
    .select('client_id, role, valid_from, valid_until')
    .eq('organization_id', organizationId).eq('environment', environment).in('client_id', ids)
  if (error) {
    if (isMissingRelation(error)) return null
    throw new PartnerError('Falha ao carregar papéis.', 503)
  }
  const grouped = new Map<number, any[]>()
  for (const row of data || []) grouped.set(row.client_id, [...(grouped.get(row.client_id) || []), row])
  const result = new Map<number, PartnerRole[]>()
  for (const id of ids) result.set(id, activeRoles(grouped.get(id) || []))
  return result
}

function present(row: any, map: Map<number, PartnerRole[]> | null) {
  const rolesKnown = map !== null
  const capacity = deriveCapacity({
    birthDate: row.birthDate, isMinor: row.isMinor,
    capacityStatus: row.capacity_status, emancipationDate: row.emancipation_date,
  })
  return {
    ...row,
    document_normalized: row.document_normalized ?? normalizeDocument(row.document),
    roles: rolesKnown ? (map.get(row.id) || []) : ['cliente'],
    rolesKnown,
    capacity,
  }
}

/**
 * A2 (auditoria 16/12/2026): fail-closed. Erro, slug ausente ou RPC fora
 * do ar NEGAM (serverCan já é fail-closed; superadmin passa). Antes, erro
 * na consulta do slug liberava o cadastro de menor para qualquer pessoa.
 */
export async function canReadMinor(ctx: SessionContext): Promise<boolean> {
  return serverCan(ctx, 'clients.minor.read')
}

export async function listParceiros(ctx: SessionContext, options: {
  roles?: PartnerRole[]
  search?: string
  limit?: number
  offset?: number
} = {}) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const limit = Math.min(Math.max(options.limit || 100, 1), 500)
  const offset = Math.max(options.offset || 0, 0)

  let query = db.from('clients').select(PERSON_COLUMNS)
    .eq('organization_id', organizationId).eq('environment', environment).order('name')
  if (options.search?.trim()) {
    const term = options.search.trim().replace(/[%_,()]/g, ' ')
    const digits = normalizeDocument(term)
    query = digits && digits.length >= 3
      ? query.or(`name.ilike.%${term}%,document.ilike.%${digits}%,email.ilike.%${term}%`)
      : query.or(`name.ilike.%${term}%,email.ilike.%${term}%`)
  }
  // Com filtro de papel, busca janela maior e filtra pelo mapa (a RPC
  // get_clients_with_process_summary faz o mesmo no banco pós-F1).
  const fetchLimit = options.roles?.length ? 2000 : offset + limit
  const { data, error } = await query.limit(fetchLimit)
  if (error) throw new PartnerError('Falha ao listar parceiros.', 503)

  const rows = data || []
  const map = await rolesMap(db, ctx, rows.map((r: any) => r.id))
  let people = rows.map((row: any) => present(row, map))
  if (options.roles?.length && map !== null) {
    people = people.filter(p => p.roles.some((r: PartnerRole) => options.roles!.includes(r)))
  }

  const minorAllowed = await canReadMinor(ctx)
  if (!minorAllowed) {
    // Busca não casa campo redigido (nome/documento/e-mail): menor fora do
    // resultado de busca; na listagem, cadastro protegido redigido (A2).
    people = excludeMinorsFromSearch(people, options.search, minorAllowed)
    people = people.map(p => p.capacity.isMinor ? redactMinorPerson(p) : p)
  }

  const total = people.length
  return {
    data: people.slice(offset, offset + limit),
    total,
    rolesKnown: map !== null,
    minorRedacted: !minorAllowed,
  }
}

export async function getParceiro(ctx: SessionContext, id: number) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('clients').select(PERSON_COLUMNS)
    .eq('organization_id', organizationId).eq('environment', environment).eq('id', id).maybeSingle()
  if (error) throw new PartnerError('Falha ao carregar parceiro.', 503)
  if (!data) throw new PartnerError('Parceiro não encontrado neste escopo.', 404)
  const map = await rolesMap(db, ctx, [id])
  const person = present(data, map)
  if (person.capacity.isMinor) {
    if (!(await canReadMinor(ctx))) throw new PartnerError('Sem permissão clients.minor.read para ver cadastro de menor.', 403)
    await logAccessAudit({
      action: 'parceiros.minor.read', resource: 'clients', resourceId: String(id),
      actorId: ctx.userId, environment, organizationId, ok: true,
    })
  }
  return person
}

export interface CreateParceiroInput {
  name: string
  document?: string | null
  documentType?: string | null
  type?: string | null
  email?: string | null
  phone?: string | null
  birthDate?: string | null
  roles: PartnerRole[]
  source?: string
  /** indicador: cria também a linha legada em indicators (compatibilidade) */
  indicator?: { pixKey?: string | null }
  supplier?: SupplierProfileInput
}

export async function createParceiro(ctx: SessionContext, input: CreateParceiroInput) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const name = String(input.name || '').trim()
  if (!name) throw new PartnerError('Nome é obrigatório.')
  const roles = [...new Set((input.roles || []).filter(isPartnerRole))]
  if (!roles.length) throw new PartnerError('Informe pelo menos um papel.')
  if (roles.some(r => !UI_PARTNER_ROLES.includes(r))) {
    throw new PartnerError('Papel parte contrária/testemunha ainda não é liberado no cadastro (D1).')
  }
  const doc = validateDocument({ document: input.document, personType: input.type, documentType: input.documentType })
  if (!doc.ok) throw new PartnerError(doc.reason || 'Documento inválido.')

  // Dedupe por documento normalizado no escopo: reaproveita, nunca duplica.
  if (doc.normalized) {
    // document_normalized (SQL F1 + trigger) casa CPF formatado ou não;
    // pré-SQL, degrada para ilike no documento como era.
    let { data: existing, error: existingError } = await db.from('clients').select(PERSON_COLUMNS)
      .eq('organization_id', organizationId).eq('environment', environment)
      .eq('document_normalized', doc.normalized).limit(20)
    if (existingError && isMissingRelation(existingError)) {
      const fallback = await db.from('clients').select(PERSON_COLUMNS)
        .eq('organization_id', organizationId).eq('environment', environment)
        .ilike('document', `%${doc.normalized}%`).limit(20)
      existing = fallback.data
      existingError = fallback.error
    }
    if (existingError) throw new PartnerError('Falha ao conferir documento já cadastrado.', 503)
    const dup = findDuplicate(
      { name, document: input.document, documentType: input.documentType, birthDate: input.birthDate },
      (existing || []).map((r: any) => ({ ...r, birthDate: r.birthDate })),
    )
    if (dup.kind === 'exact_document') {
      // M14: dedupe não é atalho de leitura. Sem clients.read (ou, para
      // menor, sem clients.minor.read) o retorno é mínimo — só o id para
      // conceder papel — sem nome/documento/contato e sem o 403 que
      // viraria oráculo de existência de menor.
      const existingRow = (existing || []).find((r: any) => Number(r.id) === Number(dup.person.id))
      const existingIsMinor = isMinorRow(existingRow)
      const canRead = await serverCan(ctx, 'clients.read')
      const canReadThis = canRead && (!existingIsMinor || (await canReadMinor(ctx)))
      if (!canReadThis) {
        return {
          person: { id: dup.person.id, redacted: true, ...(existingIsMinor ? { minorRedacted: true } : {}) },
          reused: true,
          warning: 'Documento já cadastrado: cadastro existente reaproveitado. Conceda o papel se necessário.',
        }
      }
      const person = await getParceiro(ctx, dup.person.id)
      return { person, reused: true, warning: 'Documento já cadastrado: cadastro existente reaproveitado. Conceda o papel se necessário.' }
    }
  }

  const ready = await partnerSchemaReady(db)
  if (roles.some(r => r !== 'cliente')) requireSchema(ready)

  const insert: Record<string, unknown> = {
    name,
    document: input.document || null,
    email: input.email || null,
    phone: input.phone || null,
    type: input.type || (doc.type === 'cnpj' ? 'Pessoa Jurídica' : 'Pessoa Física'),
    status: 'Ativo',
    birthDate: input.birthDate || null,
    isMinor: deriveCapacity({ birthDate: input.birthDate }).isMinor,
    organization_id: organizationId,
    environment,
    created_by: ctx.userId,
    updated_by: ctx.userId,
  }
  const { data: created, error } = await db.from('clients').insert(insert).select(PERSON_COLUMNS).single()
  if (error) throw new PartnerError(`Falha ao criar parceiro: ${error.message}`, 503)

  if (ready) {
    for (const role of roles) await grantRole(ctx, created.id, role, input.source || 'cadastro', { justCreated: true })
  }

  let indicatorId: number | null = null
  if (roles.includes('indicador')) {
    const { data: indicator, error: indError } = await db.from('indicators').insert({
      name, cpf: input.document || null, email: input.email || null, phone: input.phone || null,
      pixKey: input.indicator?.pixKey || '', data_nascimento: input.birthDate || null,
      organization_id: organizationId, environment,
      ...(ready ? { client_id: created.id } : {}),
      created_by: ctx.userId, updated_by: ctx.userId,
    }).select('id').single()
    if (indError) throw new PartnerError(`Pessoa criada, mas falhou a linha legada do indicador: ${indError.message}`, 503)
    indicatorId = indicator.id
  }

  if (roles.includes('fornecedor') && input.supplier) {
    await upsertSupplierProfile(ctx, created.id, input.supplier)
  }

  // Retorno do cadastro recém-criado sem reler pela trava de menor: quem
  // cadastrou menor sem clients.minor.read recebe o cadastro redigido,
  // não um 403 depois de já ter gravado.
  const createdPerson = present(created, await rolesMap(db, ctx, [created.id]))
  const person = createdPerson.capacity.isMinor && !(await canReadMinor(ctx))
    ? redactMinorPerson(createdPerson)
    : createdPerson
  return { person, reused: false, indicator_id: indicatorId }
}

export async function grantRole(
  ctx: SessionContext, clientId: number, role: PartnerRole, source = 'manual',
  opts: { justCreated?: boolean } = {},
) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  requireSchema(await partnerSchemaReady(db))
  // Fora do cadastro recém-criado, conceder papel em menor exige
  // clients.minor.read (getParceiro aplica a trava e audita a leitura).
  if (!opts.justCreated) await getParceiro(ctx, clientId)
  const { error } = await db.from('client_roles').insert({
    organization_id: organizationId, environment, client_id: clientId, role,
    source, created_by: ctx.userId, updated_by: ctx.userId,
  })
  if (error) {
    if (String(error.code) === '23505') return { alreadyActive: true }
    throw new PartnerError(`Falha ao conceder papel: ${error.message}`, 503)
  }
  await logAccessAudit({
    action: 'parceiros.role.grant', resource: 'client_roles', resourceId: String(clientId),
    actorId: ctx.userId, environment, organizationId, ok: true, meta: { role, source },
  })
  return { alreadyActive: false }
}

export async function endRole(ctx: SessionContext, clientId: number, role: PartnerRole, reason?: string | null) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  requireSchema(await partnerSchemaReady(db))
  const person = await getParceiro(ctx, clientId)

  const [contracts, processes, links] = await Promise.all([
    db.from('contracts').select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId).eq('environment', environment).eq('client_id', clientId)
      .not('status', 'in', '("Cancelado","Quitado")'),
    db.from('processes').select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId).eq('environment', environment).eq('client_id', clientId)
      .not('status', 'ilike', '%arquivad%').not('status', 'ilike', '%encerrad%').not('status', 'ilike', '%baixad%'),
    db.from('client_relationships').select('id', { count: 'exact', head: true })
      .eq('environment', environment).eq('related_client_id', clientId).is('valid_until', null),
  ])
  const check = canEndRole({
    role, activeRoles: person.roles,
    activeContracts: contracts.count || 0,
    activeProcesses: processes.error ? 0 : processes.count || 0,
    activeGuardianLinks: links.count || 0,
  })
  if (!check.ok) throw new PartnerError(check.reason || 'Não é possível encerrar o papel.', 409)

  const today = new Date().toISOString().slice(0, 10)
  const update = (payload: Record<string, unknown>) => db.from('client_roles')
    .update(payload)
    .eq('organization_id', organizationId).eq('environment', environment)
    .eq('client_id', clientId).eq('role', role).is('valid_until', null)
  let { error } = await update({
    valid_until: today, end_reason: reason?.slice(0, 500) || null,
    updated_by: ctx.userId, updated_at: new Date().toISOString(),
  })
  if (error && isMissingRelation(error)) {
    // client_roles sem end_reason (SQL parcial): encerra sem o motivo.
    const retry = await update({
      valid_until: today, updated_by: ctx.userId, updated_at: new Date().toISOString(),
    })
    error = retry.error
  }
  if (error) throw new PartnerError(`Falha ao encerrar papel: ${error.message}`, 503)
  await logAccessAudit({
    action: 'parceiros.role.end', resource: 'client_roles', resourceId: String(clientId),
    actorId: ctx.userId, environment, organizationId, ok: true, meta: { role, reason: reason || null },
  })
  return { ended: true, valid_until: today }
}

/** Cadastro rápido de responsável (F1): dedupe por CPF + validação D2. */
export async function quickCreateGuardian(ctx: SessionContext, input: {
  name: string
  document: string
  birthDate: string
  email?: string | null
  phone?: string | null
  emancipationDate?: string | null
}) {
  const doc = validateDocument({ document: input.document, personType: 'Pessoa Física', required: true })
  if (!doc.ok || doc.type !== 'cpf') throw new PartnerError(doc.reason || 'CPF do responsável é obrigatório e deve ser válido.')
  const validation = validateGuardianPerson({
    type: 'Pessoa Física', birthDate: input.birthDate, document: input.document,
    capacityStatus: input.emancipationDate ? 'emancipado' : undefined,
    emancipationDate: input.emancipationDate,
  })
  if (!validation.ok) throw new PartnerError(validation.reasons.join(' '))
  return createParceiro(ctx, {
    name: input.name, document: input.document, type: 'Pessoa Física',
    birthDate: input.birthDate, email: input.email, phone: input.phone,
    roles: ['responsavel'], source: 'vinculo_responsavel',
  })
}

export async function upsertSupplierProfile(ctx: SessionContext, clientId: number, input: SupplierProfileInput) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const validation = validateSupplierProfile(input)
  if (!validation.ok) throw new PartnerError(validation.reasons.join(' '))
  if (!(await tableExists(db, 'partner_supplier_profiles'))) {
    throw new PartnerError('Perfil de fornecedor aguardando SQL F1 (partner_supplier_profiles).', 409)
  }
  await getParceiro(ctx, clientId)
  const { data, error } = await db.from('partner_supplier_profiles').upsert({
    organization_id: organizationId, environment, client_id: clientId,
    services: input.services || [], pix_key: input.pixKey || null, pix_key_type: input.pixKeyType || null,
    bank_name: input.bankName || null, bank_agency: input.bankAgency || null,
    bank_account: input.bankAccount || null, bank_account_type: input.bankAccountType || null,
    notes: input.notes || null, updated_by: ctx.userId, updated_at: new Date().toISOString(),
  }, { onConflict: 'organization_id,environment,client_id' }).select('*').single()
  if (error) throw new PartnerError(`Falha ao salvar fornecedor: ${error.message}`, 503)
  return data
}

export async function createPartnerPayable(ctx: SessionContext, input: {
  client_id: number; description: string; amount: number; due_date: string; category?: string | null
}) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const validation = validatePartnerPayable(input)
  if (!validation.ok) throw new PartnerError(validation.reasons.join(' '))
  if (!(await tableExists(db, 'partner_payables'))) {
    throw new PartnerError('Contas a pagar de fornecedor aguardando SQL F1 (partner_payables).', 409)
  }
  const person = await getParceiro(ctx, input.client_id)
  if (person.rolesKnown && !person.roles.includes('fornecedor')) {
    throw new PartnerError('Pessoa não tem papel fornecedor vigente.', 409)
  }
  const { data, error } = await db.from('partner_payables').insert({
    organization_id: organizationId, environment, client_id: input.client_id,
    description: input.description, amount: input.amount, due_date: input.due_date,
    category: input.category || null, status: 'aberto', created_by: ctx.userId, updated_by: ctx.userId,
  }).select('*').single()
  if (error) throw new PartnerError(`Falha ao criar conta a pagar: ${error.message}`, 503)
  return data
}

/** F4: dispensa registrada de guarda compartilhada. */
export async function createCustodyWaiver(ctx: SessionContext, input: {
  client_id: number; reason: string; scope?: string | null; valid_until?: string | null
}) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  if (!String(input.reason || '').trim()) throw new PartnerError('Motivo da dispensa é obrigatório.')
  if (!(await tableExists(db, 'shared_custody_waivers'))) {
    throw new PartnerError('Dispensa de guarda aguardando SQL F4 (shared_custody_waivers).', 409)
  }
  await getParceiro(ctx, input.client_id)
  const { data, error } = await db.from('shared_custody_waivers').insert({
    organization_id: organizationId, environment, client_id: input.client_id,
    reason: input.reason.trim(), scope: input.scope || null, valid_until: input.valid_until || null,
    created_by: ctx.userId,
  }).select('*').single()
  if (error) throw new PartnerError(`Falha ao registrar dispensa: ${error.message}`, 503)
  await logAccessAudit({
    action: 'parceiros.custody.waiver', resource: 'shared_custody_waivers', resourceId: String(input.client_id),
    actorId: ctx.userId, environment, organizationId, ok: true,
  })
  return data
}

export async function evaluateCustodyForClient(ctx: SessionContext, clientId: number, scope?: 'procuracao' | 'contrato') {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  await getParceiro(ctx, clientId)
  const { data: links, error } = await db.from('client_relationships')
    .select('id, related_client_id, relationship_type, guardianship_type, is_primary, valid_from, valid_until')
    .eq('environment', environment).eq('client_id', clientId)
  if (error) throw new PartnerError('Falha ao carregar vínculos.', 503)

  let waiver = null
  if (await tableExists(db, 'shared_custody_waivers')) {
    const { data } = await db.from('shared_custody_waivers').select('*')
      .eq('organization_id', organizationId).eq('environment', environment).eq('client_id', clientId)
      .order('created_at', { ascending: false }).limit(1)
    waiver = data?.[0] || null
  }
  return evaluateSharedCustody({ links: links || [], waiver, scope })
}

/** F5: alertas calculados na leitura; grava se partner_alerts existir. */
export async function listPartnerAlerts(ctx: SessionContext) {
  const db = createServiceRoleClient()
  const { organizationId, environment } = scopeOf(ctx)
  const { data: people, error } = await db.from('clients')
    .select('id, "birthDate", "isMinor"')
    .eq('organization_id', organizationId).eq('environment', environment)
    .or('"isMinor".eq.true,"birthDate".not.is.null').limit(2000)
  if (error) throw new PartnerError('Falha ao calcular alertas.', 503)

  const { data: links } = await db.from('client_relationships')
    .select('client_id, valid_until').eq('environment', environment).is('valid_until', null)
  const guardianCount = new Map<number, number>()
  for (const link of links || []) guardianCount.set(link.client_id, (guardianCount.get(link.client_id) || 0) + 1)

  const alerts = computePartnerAlerts((people || []).map((p: any) => ({
    id: p.id, birthDate: p.birthDate, isMinor: p.isMinor,
    activeGuardianCount: guardianCount.get(p.id) || 0,
  })))

  if (alerts.length && await tableExists(db, 'partner_alerts')) {
    await db.from('partner_alerts').upsert(
      alerts.map(a => ({
        organization_id: organizationId, environment, client_id: a.client_id,
        alert_type: a.type, milestone_date: a.milestone_date, message: a.message,
      })),
      { onConflict: 'organization_id,environment,client_id,alert_type,milestone_date', ignoreDuplicates: true },
    )
  }
  // A2: sem clients.minor.read, alerta de menor sai redigido (sem
  // data-marco/dias/tipo fino). O registro interno acima guarda o alerta
  // completo no escopo organization+environment.
  const minorIds = new Set<number>(
    (people || []).filter((p: any) => isMinorRow(p)).map((p: any) => Number(p.id)),
  )
  return redactMinorAlerts(alerts, minorIds, await canReadMinor(ctx))
}

export type { GuardianEndReason }
