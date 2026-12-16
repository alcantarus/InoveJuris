// Cliente de dados do módulo Parceiros (frontend).
//
// Contrato esperado do backend (SQL em paralelo):
//   client_roles(client_id, role in cliente|responsavel|indicador|fornecedor,
//                valid_from, valid_until, source, organization_id, environment)
//   partner_supplier_profiles(client_id, services[], pix_key, pix_key_type, ...)
//   partner_payables(client_id, description, amount, due_date, status aberto|pago|cancelado)
//   shared_custody_waivers(client_id, reason, scope, valid_until)
//   RPCs opcionais grant_client_role(p_client_id,p_role,p_source) /
//                  end_client_role(p_client_id,p_role,p_reason)
// Degradação pré-SQL: sem client_roles, todos os clients aparecem como
// cliente (+ responsável se vinculado) e indicadores vêm de `indicators`;
// fornecedor fica em estado vazio honesto até a tabela existir.
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { saveClientGuardians, type GuardianLink } from '@/lib/client-guardians'
import { generatePortalToken, hashPortalToken, isMissingTokenHashColumn } from '@/lib/portal-indicador'
import {
  mergeParceiros, commissionTotals, onlyDigits, parceiroDadosPayload, swapFixedPortalLink,
  selectGuardianCandidates, validateGuardianCandidate, normalizeRole,
  type GuardianCandidate, type Parceiro, type ParceiroDadosField, type ParceiroRole,
} from '@/components/parceiros/parceiros-logic'

export interface ParceirosData {
  parceiros: Parceiro[]
  rolesAvailable: boolean
  suppliersAvailable: boolean
  comissaoAPagar: number
  contasFornecedores: number
  warnings: string[]
}
const missingTable = (e: any) => /does not exist|not find|schema cache|42P01|PGRST205/i.test(String(e?.message || e || ''))

async function trySelect(table: string, columns = '*', limit = 2000): Promise<{ rows: any[]; available: boolean }> {
  const { data, error } = await supabase.from(table).select(columns).limit(limit)
  if (error) return { rows: [], available: !missingTable(error) ? false : false }
  return { rows: data || [], available: true }
}

export async function fetchParceiros(): Promise<ParceirosData> {
  const warnings: string[] = []
  if (!isSupabaseConfigured) {
    return { parceiros: [], rolesAvailable: false, suppliersAvailable: false, comissaoAPagar: 0, contasFornecedores: 0, warnings: ['Supabase não configurado neste ambiente.'] }
  }
  const [clientsRes, indicatorsRes, rolesRes, guardiansRes, commissionRes, suppliersRes, payablesRes] = await Promise.all([
    supabase.from('clients').select('id,name,document,phone,email,type,status,birthDate,isMinor,address,addressNumber,addressComplement,neighborhood,city,uf,cep,civilStatus,nationality,profession,pisNisNit').order('name').limit(2000),
    supabase.from('indicators').select('id,name,cpf,phone,email,pixKey,data_nascimento').order('name').limit(2000),
    trySelect('client_roles'),
    supabase.from('v_client_guardians').select('*').eq('environment', getAppEnv()).limit(2000),
    supabase.from('vw_indicator_commission_status').select('total_commission,total_paid,remaining_balance').limit(2000),
    trySelect('partner_supplier_profiles'),
    trySelect('partner_payables'),
  ])
  if (clientsRes.error) throw new Error(clientsRes.error.message || 'Erro ao carregar parceiros.')
  if (!rolesRes.available) warnings.push('Papéis ainda não ativados no banco (client_roles): mostrando clientes e indicadores do cadastro atual.')
  if (!suppliersRes.available) warnings.push('Fornecedores ainda não ativados no banco: a aba fica vazia até a estrutura ser criada.')
  const parceiros = mergeParceiros({
    clients: clientsRes.data || [], indicators: indicatorsRes.data || [],
    roles: rolesRes.rows, guardians: guardiansRes.data || [], rolesAvailable: rolesRes.available,
  })
  if (suppliersRes.available) {
    const byClient = new Map(parceiros.filter((p) => p.clientId).map((p) => [p.clientId!, p]))
    for (const s of suppliersRes.rows) {
      const p = byClient.get(Number(s.client_id ?? s.person_id))
      if (p) { p.supplierServices = Array.isArray(s.services) ? s.services.join(', ') : s.services || null; p.pixKey = p.pixKey || s.pix_key || s.pixKey || null; if (!p.roles.includes('fornecedor')) p.roles.push('fornecedor') }
    }
  }
  const contasFornecedores = payablesRes.available
    ? payablesRes.rows.filter((r: any) => !/pago|quitado|cancelad/i.test(String(r.status || ''))).reduce((a: number, r: any) => a + Number(r.amount || r.value || 0), 0)
    : 0
  return {
    parceiros, rolesAvailable: rolesRes.available, suppliersAvailable: suppliersRes.available,
    comissaoAPagar: commissionTotals(commissionRes.data || []).balance,
    contasFornecedores, warnings,
  }
}

async function tryBackend(path: string, init: RequestInit): Promise<boolean> {
  try {
    const response = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    })
    return response.ok
  } catch {
    return false
  }
}

export async function grantRole(clientId: number, role: ParceiroRole, source = 'manual'): Promise<{ error: string | null; degraded?: boolean }> {
  // Rota do backend primeiro (escopo/auditoria no servidor); pré-SQL ela
  // responde 409 e caímos para RPC/direto com degradação honesta.
  if (await tryBackend(`/api/parceiros/${clientId}/roles`, { method: 'POST', body: JSON.stringify({ role, source }) })) {
    return { error: null }
  }
  const rpc = await supabase.rpc('grant_client_role', { p_client_id: clientId, p_environment: getAppEnv(), p_role: role, p_source: source })
  if (!rpc.error) return { error: null }
  const { error } = await supabase.from('client_roles').insert([{ client_id: clientId, role, source, valid_from: new Date().toISOString().slice(0, 10) }])
  if (!error) return { error: null }
  if (missingTable(error)) return { error: null, degraded: true } // pré-SQL: papel inferido pela origem
  return { error: error.message || String(error) }
}
export async function endRole(clientId: number, role: ParceiroRole, reason: string): Promise<{ error: string | null; degraded?: boolean }> {
  if (await tryBackend(`/api/parceiros/${clientId}/roles`, { method: 'DELETE', body: JSON.stringify({ role, reason }) })) {
    return { error: null }
  }
  const rpc = await supabase.rpc('end_client_role', { p_client_id: clientId, p_environment: getAppEnv(), p_role: role, p_reason: reason })
  if (!rpc.error) return { error: null }
  const { error } = await supabase.from('client_roles')
    .update({ valid_until: new Date().toISOString().slice(0, 10) })
    .eq('client_id', clientId).eq('role', role).is('valid_until', null)
  if (!error) return { error: null }
  if (missingTable(error)) return { error: 'Papéis ainda não ativados no banco: não é possível encerrar papel por enquanto.', degraded: true }
  return { error: error.message || String(error) }
}

export interface NewParceiroInput {
  name: string; type: string; document: string; phone: string; email: string
  birthDate: string; isMinor: boolean; roles: ParceiroRole[]; pixKey: string; services: string
  guardian?: { name: string; document: string; phone: string; birthDate: string; relationship: string; guardianshipType: string } | null
  userId?: number | null
}
/** Cria a pessoa uma vez e concede os papéis escolhidos (+ responsável rápido do menor). */
export async function createParceiro(input: NewParceiroInput): Promise<{ clientId: number | null; error: string | null; notes: string[] }> {
  const notes: string[] = []
  const { data, error } = await supabase.from('clients').insert([{
    name: input.name.trim(), type: input.type, document: input.document || null,
    phone: input.phone || null, email: input.email || null, status: 'Ativo',
    birthDate: input.birthDate || null, isMinor: input.isMinor, tags: [],
    created_by: input.userId ?? null, updated_by: input.userId ?? null,
  }]).select('id').single()
  if (error) return { clientId: null, error: error.message || String(error), notes }
  const clientId = Number(data.id)
  for (const role of input.roles) {
    const r = await grantRole(clientId, role, 'cadastro')
    if (r.degraded) notes.push(`Papel ${role} registrado no cadastro; a tabela de papéis ainda não existe no banco.`)
    else if (r.error) notes.push(`Não foi possível conceder o papel ${role}: ${r.error}`)
    if (role === 'indicador') {
      const ind = await supabase.from('indicators').insert([{ name: input.name.trim(), cpf: onlyDigits(input.document).length === 11 ? input.document : null, phone: input.phone || null, email: input.email || null, pixKey: input.pixKey || '', data_nascimento: input.birthDate || null, created_by: input.userId ?? null, updated_by: input.userId ?? null }]).select('id').single()
      if (ind.error) notes.push(`Indicador não criado na tabela atual: ${ind.error.message}`)
    }
    if (role === 'fornecedor') {
      const sup = await supabase.from('partner_supplier_profiles').insert([{ client_id: clientId, services: input.services ? input.services.split(',').map((x) => x.trim()).filter(Boolean) : [], pix_key: input.pixKey || null }])
      if (sup.error) notes.push(missingTable(sup.error) ? 'Fornecedor salvo como pessoa; serviços/PIX aguardam a tabela de fornecedores.' : `Fornecedor: ${sup.error.message}`)
    }
  }
  if (input.isMinor && input.guardian?.name) {
    const g = await createGuardianQuick(input.guardian, input.userId)
    if (g.error) notes.push(`Responsável não vinculado: ${g.error}`)
    else if (g.clientId) {
      const link: GuardianLink = {
        related_client_id: g.clientId,
        relationship_type: (input.guardian.relationship === 'mae' || input.guardian.relationship === 'pai' ? input.guardian.relationship : 'outro') as GuardianLink['relationship_type'],
        relationship_label: input.guardian.relationship === 'mae' ? 'mãe' : input.guardian.relationship === 'pai' ? 'pai' : 'responsável legal',
        guardianship_type: input.guardian.guardianshipType || null, is_primary: true,
      }
      const saved = await saveClientGuardians(clientId, [link], getAppEnv(), input.userId ?? null)
      if (saved.error) notes.push(`Responsável criado, mas o vínculo falhou: ${saved.error}`)
      await grantRole(g.clientId, 'responsavel', 'vinculo_responsavel')
    }
  }
  return { clientId, error: null, notes }
}

/**
 * Busca pessoa já cadastrada para vincular como responsável, sem duplicar.
 * Escopo explícito environment + organization da sessão; colunas mínimas
 * (nada de cofre/sensível). Papéis atuais vêm de client_roles no mesmo escopo.
 */
export async function searchGuardianCandidates(
  search: string,
  minorId: number,
): Promise<{ candidates: GuardianCandidate[]; error: string | null }> {
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('clients')
    .select('id,name,document,phone,type,birthDate,isMinor,capacity_status,emancipation_date,environment,organization_id')
    .eq('environment', getAppEnv())
    .order('name')
    .limit(2000)
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { data, error } = await query
  if (error) return { candidates: [], error: error.message || 'Erro ao buscar pessoas cadastradas.' }
  const rows = (data || []) as any[]
  const ids = rows.map((r) => Number(r.id)).filter(Boolean)
  const rolesByClient = new Map<number, ParceiroRole[]>()
  if (ids.length) {
    let rolesQuery = supabase.from('client_roles')
      .select('client_id,role,valid_until,environment,organization_id')
      .in('client_id', ids)
      .eq('environment', getAppEnv())
      .is('valid_until', null)
    if (organizationId) rolesQuery = rolesQuery.eq('organization_id', organizationId)
    const { data: roleRows } = await rolesQuery
    for (const r of roleRows || []) {
      const role = normalizeRole((r as any).role)
      if (!role) continue
      const list = rolesByClient.get(Number((r as any).client_id)) || []
      if (!list.includes(role)) list.push(role)
      rolesByClient.set(Number((r as any).client_id), list)
    }
  }
  const candidates: GuardianCandidate[] = rows.map((r) => ({
    clientId: Number(r.id), name: r.name || 'Sem nome', document: r.document || null,
    phone: r.phone || null, type: r.type || null, birthDate: r.birthDate || null,
    isMinor: Boolean(r.isMinor), capacityStatus: r.capacity_status || null,
    emancipationDate: r.emancipation_date || null,
    roles: rolesByClient.get(Number(r.id)) || [],
    environment: r.environment || null, organizationId: r.organization_id || null,
  }))
  return {
    candidates: selectGuardianCandidates(candidates, {
      minorId, search, environment: getAppEnv(), organizationId,
    }),
    error: null,
  }
}

/** Cadastro rápido de responsável (PF): reaproveita por CPF no mesmo escopo, senão cria só-responsável. */
export async function createGuardianQuick(
  input: { name: string; document: string; phone?: string; birthDate?: string },
  userId?: number | null,
  minorId?: number,
): Promise<{ clientId: number | null; error: string | null; reused?: boolean; existingName?: string }> {
  const doc = onlyDigits(input.document)
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('clients')
    .select('id,name,document,phone,type,birthDate,isMinor,capacity_status,emancipation_date,environment,organization_id')
    .eq('environment', getAppEnv())
    .limit(2000)
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { data: existing, error: searchError } = await query
  if (searchError) return { clientId: null, error: searchError.message || 'Erro ao conferir duplicidade por CPF.' }
  const found = (existing || []).find((c: any) => onlyDigits(c.document) === doc && doc)
  if (found) {
    // Dedupe: mesma pessoa ganha o papel Responsável, sem novo cadastro.
    const candidate: GuardianCandidate = {
      clientId: Number(found.id), name: found.name || 'Sem nome', document: found.document || null,
      phone: found.phone || null, type: found.type || null, birthDate: found.birthDate || null,
      isMinor: Boolean(found.isMinor), capacityStatus: found.capacity_status || null,
      emancipationDate: found.emancipation_date || null, roles: [],
      environment: found.environment || null, organizationId: found.organization_id || null,
    }
    const errors = validateGuardianCandidate(candidate, minorId ?? -1)
    if (errors.length) {
      return { clientId: null, error: `Já existe pessoa com este CPF (${candidate.name}), mas ela não pode ser responsável: ${errors.join(' ')}`, existingName: candidate.name }
    }
    const granted = await grantRole(candidate.clientId, 'responsavel', 'vinculo_responsavel')
    if (granted.error) return { clientId: null, error: `Pessoa existente localizada (${candidate.name}), mas o papel Responsável não foi concedido: ${granted.error}`, existingName: candidate.name }
    return { clientId: candidate.clientId, error: null, reused: true, existingName: candidate.name }
  }
  const { data, error } = await supabase.from('clients').insert([{
    name: input.name.trim(), type: 'Pessoa Física', document: input.document,
    phone: input.phone || null, birthDate: input.birthDate || null, status: 'Ativo', isMinor: false, tags: [],
    environment: getAppEnv(), organization_id: organizationId,
    created_by: userId ?? null, updated_by: userId ?? null,
  }]).select('id').single()
  if (error) return { clientId: null, error: error.message || String(error) }
  await grantRole(Number(data.id), 'responsavel', 'vinculo_responsavel')
  return { clientId: Number(data.id), error: null }
}

/** Cliente → indicador em um clique (cria em indicators se ainda não existir). */
export async function makeIndicator(p: Parceiro, userId?: number | null): Promise<{ error: string | null }> {
  if (p.clientId) { const r = await grantRole(p.clientId, 'indicador'); if (r.error) return r }
  if (!p.indicatorId) {
    const { error } = await supabase.from('indicators').insert([{
      name: p.name, cpf: onlyDigits(p.document).length === 11 ? p.document : null,
      phone: p.phone || null, email: p.email || null, pixKey: p.pixKey || '',
      data_nascimento: p.birthDate || null, created_by: userId ?? null, updated_by: userId ?? null,
    }])
    if (error) return { error: error.message || String(error) }
  }
  return { error: null }
}

export async function fetchFichaExtras(p: Parceiro) {
  const empty = { processes: [] as any[], contracts: [] as any[], indicatedContracts: [] as any[], commission: [] as any[], commissionPayments: [] as any[], tokens: [] as any[], payables: [] as any[], referredBy: null as string | null, payablesAvailable: false }
  if (!isSupabaseConfigured) return empty
  // Escopo explícito nas consultas da ficha: environment atual +
  // organization da sessão (processes/contracts/partner_payables têm as
  // duas colunas; sem organization na sessão, vale só o environment).
  const organizationId = getSessionOrganizationId()
  const scoped = (query: any) => {
    let q = query.eq('environment', getAppEnv())
    if (organizationId) q = q.eq('organization_id', organizationId)
    return q
  }
  const jobs: Promise<any>[] = [
    p.clientId ? scoped(supabase.from('processes').select('id,number,type,status,court,phase,comarca,tribunal,distribution_date')).eq('client_id', p.clientId).order('distribution_date', { ascending: false, nullsFirst: false }).limit(100) : Promise.resolve({ data: [] }),
    p.clientId ? scoped(supabase.from('contracts').select('id,contractDate,contractValue,amountReceived,status,product,processNumber,paymentMethod,indicator_id,commissionValue,commissionPercent,indicators(name)')).eq('client_id', p.clientId).order('contractDate', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    p.indicatorId ? supabase.from('contracts').select('id,client_id,clients(name),contractDate,contractValue,base_comissao,commissionValue,commissionPercent,commissionPaid,status').eq('indicator_id', p.indicatorId).eq('environment', getAppEnv()).order('contractDate', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    p.indicatorId ? supabase.from('vw_indicator_commission_status').select('*').eq('indicator_id', p.indicatorId) : Promise.resolve({ data: [] }),
    p.indicatorId ? fetchIndicatorTokens(p.indicatorId).then((r) => ({ data: r.tokens })) : Promise.resolve({ data: [] }),
    p.indicatorId ? fetchCommissionPayments(p.indicatorId).then((r) => ({ data: r.payments })) : Promise.resolve({ data: [] }),
    p.clientId ? trySelect('partner_payables', '*', 100).then(async (r) => r.available ? scoped(supabase.from('partner_payables').select('*')).eq('client_id', p.clientId).order('due_date', { ascending: true, nullsFirst: false }).limit(100) : { data: [], unavailable: true }) : Promise.resolve({ data: [] }),
  ]
  // Ordem dos jobs acima: processos, contratos, contratos indicados,
  // comissão, tokens do portal, pagamentos de comissão, contas a pagar.
  // (Tokens e pagamentos já estiveram trocados aqui — P1.3 do diagnóstico;
  // há teste de regressão em tests/parceiros/ficha-extras.test.ts.)
  const [proc, contr, indicated, commission, tokens, commissionPayments, payables] = await Promise.all(jobs)
  let referredBy: string | null = null
  const indicatorIds = [...new Set((contr.data || []).map((c: any) => c.indicator_id).filter(Boolean))]
  if (indicatorIds.length) {
    const { data } = await supabase.from('indicators').select('id,name').in('id', indicatorIds)
    referredBy = (data || []).map((i: any) => i.name).join(', ') || null
  }
  return {
    processes: proc.data || [], contracts: contr.data || [], indicatedContracts: indicated.data || [],
    commission: commission.data || [], commissionPayments: commissionPayments.data || [], tokens: tokens.data || [],
    payables: payables.data || [], referredBy, payablesAvailable: !payables.unavailable,
  }
}
export const activeCount = (rows: any[]) => rows.filter((r) => !/cancelad|encerrad|conclu|arquivad|baixad/i.test(String(r.status || ''))).length


/** Edição cadastral da ficha (endereço/contato do formulário antigo). */
export async function updateParceiroDados(
  clientId: number,
  input: Partial<Record<ParceiroDadosField, string>>,
  userId?: number | null,
): Promise<{ error: string | null }> {
  const { payload, errors } = parceiroDadosPayload(input)
  if (errors.length) return { error: errors.join(' ') }
  const { error } = await supabase
    .from('clients')
    .update({ ...payload, updated_by: userId ?? null })
    .eq('id', clientId)
  return { error: error ? error.message || String(error) : null }
}

/**
 * Indicador legado sem pessoa: cria o cadastro da pessoa (clients) com os
 * dados do indicador e concede o papel, sem duplicar se o documento já
 * existir. A linha em indicators continua (comissão/portal intactos).
 */
export async function createPersonFromIndicator(
  p: Parceiro,
  userId?: number | null,
): Promise<{ clientId: number | null; error: string | null; reused?: boolean }> {
  if (p.clientId) return { clientId: p.clientId, error: null, reused: true }
  const doc = onlyDigits(p.document)
  if (doc) {
    // Dedupe por consulta de documento no escopo (Fase 2 Lote 5): achar
    // além de qualquer teto, sem varrer a base no navegador.
    let dedupeQuery = supabase.from('clients').select('id,document')
      .eq('environment', getAppEnv())
      .or(`document.eq.${p.document},document.ilike.%${doc}%`)
      .limit(20)
    const orgId = getSessionOrganizationId()
    if (orgId) dedupeQuery = dedupeQuery.eq('organization_id', orgId)
    const { data: existing } = await dedupeQuery
    const found = (existing || []).find((c: any) => onlyDigits(c.document) === doc)
    if (found) {
      await grantRole(Number(found.id), 'indicador', 'indicador_legado')
      return { clientId: Number(found.id), error: null, reused: true }
    }
  }
  const { data, error } = await supabase.from('clients').insert([{
    name: p.name, type: 'Pessoa Física', document: p.document || null,
    phone: p.phone || null, email: p.email || null, status: 'Ativo',
    birthDate: p.birthDate || null, isMinor: false, tags: [],
    created_by: userId ?? null, updated_by: userId ?? null,
  }]).select('id').single()
  if (error) return { clientId: null, error: error.message || String(error) }
  const clientId = Number(data.id)
  await grantRole(clientId, 'indicador', 'indicador_legado')
  // Liga a linha legada à pessoa quando a coluna existe (pós-F1); pré-SQL
  // o erro é ignorado e o dedupe por documento continua valendo na leitura.
  if (p.indicatorId) {
    await supabase.from('indicators').update({ client_id: clientId }).eq('id', p.indicatorId)
  }
  return { clientId, error: null }
}

export type GuardianEndReason =
  | 'troca_guarda' | 'falecimento' | 'maioridade' | 'emancipacao' | 'correcao' | 'outro'

/**
 * Troca de responsável: RPC nova save_client_guardians_v2 (F3, diff com
 * histórico + motivo) com fallback para a RPC antiga pré-F3.
 * `guardians` é a lista final vigente (a RPC encerra quem saiu).
 */
export async function swapGuardians(input: {
  clientId: number
  guardians: GuardianLink[]
  reason: string
  endReason?: GuardianEndReason
  userId?: number | null
}): Promise<{ error: string | null; usedV2: boolean }> {
  const payload = input.guardians.map((link) => ({
    related_client_id: Number(link.related_client_id),
    relationship_type: link.relationship_type,
    relationship_label: link.relationship_label,
    guardianship_type: link.guardianship_type || null,
    is_primary: Boolean(link.is_primary),
    valid_from: link.valid_from || null,
    valid_until: link.valid_until || null,
  }))
  const v2 = await supabase.rpc('save_client_guardians_v2', {
    p_client_id: input.clientId,
    p_environment: getAppEnv(),
    p_guardians: payload,
    p_edited_by: input.userId ?? null,
    p_end_reason: input.endReason ?? 'troca_guarda',
    p_proof_document_id: null,
  })
  if (!v2.error) return { error: null, usedV2: true }
  const missingFn = /does not exist|schema cache|PGRST202|42883/i.test(String(v2.error.message || ''))
  if (!missingFn) return { error: v2.error.message || String(v2.error), usedV2: false }
  const legacy = await saveClientGuardians(input.clientId, input.guardians, getAppEnv(), input.userId ?? null)
  return { error: legacy.error, usedV2: false }
}

// ---------------------------------------------------------------------------
// Indicador: pagamento de comissão e acessos ao portal.
// Mesmas ações da tela antiga de Indicadores, agora na ficha de Parceiros.
// Escopo explícito: environment atual + organization da sessão em toda
// query (indicator_tokens não passa pelo Proxy de isolamento).
// ---------------------------------------------------------------------------

/** Registra pagamento (parcial) de comissão de um contrato. Saldo e vínculo
 *  são validados no banco, na RPC — a tela não bloqueia por saldo local. */
export async function registerCommissionPayment(input: {
  contractId: number; indicatorId: number; amount: number; description?: string | null
}): Promise<{ error: string | null }> {
  if (!input.amount || input.amount <= 0) return { error: 'Informe um valor válido' }
  const { error } = await supabase.rpc('app_register_commission_payment', {
    p_contract_id: input.contractId,
    p_indicator_id: input.indicatorId,
    p_amount: input.amount,
    p_description: input.description?.trim() || null,
  })
  return { error: error ? error.message || 'Erro ao registrar pagamento.' : null }
}

/** Alterna a marcação manual de comissão paga do contrato (commissionPaid). */
export async function toggleCommissionPaid(contractId: number, currentStatus: boolean): Promise<{ error: string | null }> {
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('contracts')
    .update({ commissionPaid: !currentStatus })
    .eq('id', contractId)
    .eq('environment', getAppEnv())
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { error } = await query
  return { error: error ? error.message || 'Erro ao atualizar status da comissão.' : null }
}

/**
 * Acessos ao portal do indicador, no environment + organization atuais.
 * O token em claro NÃO é buscado: por segurança o link só pode ser copiado
 * no momento da geração (no banco fica o hash — ver lib/portal-indicador).
 */
export async function fetchIndicatorTokens(indicatorId: number): Promise<{ tokens: any[]; error: string | null }> {
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('indicator_tokens')
    .select('id,type,is_active,created_at,expires_at,last_accessed_at,environment,organization_id')
    .eq('indicator_id', indicatorId)
    .eq('environment', getAppEnv())
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { data, error } = await query.order('created_at', { ascending: false })
  return { tokens: data || [], error: error ? `Erro ao buscar acessos: ${error.message}` : null }
}

/**
 * Insere um acesso ao portal gravando só o hash do token; o token em claro
 * volta para a tela uma única vez (para copiar o link). Pré-SQL (coluna
 * token_hash ainda não existe) degrada para o insert legado, em que o
 * banco gera o token — a rota pública migra essa linha para hash no
 * primeiro uso depois que o SQL rodar. Outro erro qualquer é devolvido,
 * nunca mascarado pelo fallback.
 */
async function insertPortalToken(row: Record<string, unknown>): Promise<{ token: string | null; error: string | null }> {
  const plainToken = generatePortalToken()
  const tokenHash = await hashPortalToken(plainToken)
  const hashed = await supabase.from('indicator_tokens')
    .insert({ ...row, token: null, token_hash: tokenHash })
    .select('id').single()
  if (!hashed.error) return { token: plainToken, error: null }
  if (!isMissingTokenHashColumn(hashed.error)) return { token: null, error: hashed.error.message }
  const legacy = await supabase.from('indicator_tokens')
    .insert(row)
    .select('token').single()
  return legacy.error
    ? { token: null, error: legacy.error.message }
    : { token: legacy.data.token, error: null }
}

/** Novo link fixo com compensação: se inserir o novo falhar, o anterior
 *  é reativado — o indicador nunca fica sem link por falha no meio. */
export async function generateFixedPortalLink(indicatorId: number): Promise<{ token: string | null; error: string | null }> {
  const organizationId = getSessionOrganizationId()
  const environment = getAppEnv()
  const scoped = (query: any) => {
    let q = query.eq('indicator_id', indicatorId).eq('environment', environment)
    if (organizationId) q = q.eq('organization_id', organizationId)
    return q
  }
  return swapFixedPortalLink({
    listActiveFixedIds: async () => {
      const { data, error } = await scoped(supabase.from('indicator_tokens').select('id'))
        .eq('type', 'fixed').eq('is_active', true)
      return { ids: (data || []).map((row: any) => String(row.id)), error: error ? error.message : null }
    },
    revokeIds: async (ids) => {
      const { error } = await scoped(supabase.from('indicator_tokens').update({ is_active: false })).in('id', ids)
      return { error: error ? error.message : null }
    },
    insertFixed: () => insertPortalToken({
      indicator_id: indicatorId, environment, organization_id: organizationId, type: 'fixed', is_active: true,
    }),
    reactivateIds: async (ids) => {
      const { error } = await scoped(supabase.from('indicator_tokens').update({ is_active: true })).in('id', ids)
      return { error: error ? error.message : null }
    },
  })
}

/** Link temporário com validade em horas, no escopo atual. */
export async function generateTempPortalLink(indicatorId: number, expiresAt: string): Promise<{ token: string | null; error: string | null }> {
  const result = await insertPortalToken({
    indicator_id: indicatorId,
    environment: getAppEnv(),
    organization_id: getSessionOrganizationId(),
    type: 'temporary',
    expires_at: expiresAt,
    is_active: true,
  })
  return result.error
    ? { token: null, error: `Erro ao gerar link temporário: ${result.error}` }
    : result
}

/** Revoga ou reativa um acesso ao portal, no escopo atual. */
export async function togglePortalToken(tokenId: string, currentStatus: boolean): Promise<{ error: string | null }> {
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('indicator_tokens')
    .update({ is_active: !currentStatus })
    .eq('id', tokenId)
    .eq('environment', getAppEnv())
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { error } = await query
  return { error: error ? 'Erro ao alterar status do acesso.' : null }
}

/** Histórico de pagamentos de comissão do indicador, no escopo atual. */
export async function fetchCommissionPayments(indicatorId: number): Promise<{ payments: any[]; error: string | null }> {
  const organizationId = getSessionOrganizationId()
  let query = supabase.from('commission_payments')
    .select('id,contract_id,amount_paid,description,created_at')
    .eq('indicator_id', indicatorId)
    .eq('environment', getAppEnv())
  if (organizationId) query = query.eq('organization_id', organizationId)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(500)
  return { payments: data || [], error: error ? 'Erro ao buscar pagamentos.' : null }
}
