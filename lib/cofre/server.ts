/**
 * Servidor do cofre por área (rotas de dados-area/cofre-historico/campos-area).
 *
 * Escopo SEMPRE da sessão (organization_id + environment), nunca do corpo.
 * Segredo: cifrado em repouso (lib/cofre/crypto), decifrado só aqui, só ao
 * revelar, só para quem tem o cadeado vault.<area>.read, com confirmação
 * explícita e auditoria gravada ANTES de devolver o valor (se a auditoria
 * falhar, não revela). Nunca logar segredo; listagem só leva metadados.
 *
 * Sem o SQL do cofre (docs/SQL-COFRE-POR-AREA-*-20261216.sql), as rotas
 * respondem 409 legível — nada degrada para texto puro.
 */
import { createServiceRoleClient } from '@/lib/supabase-service'
import { serverCan, type SessionContext } from '@/lib/server-auth'
import { PartnerError, canReadMinor } from '@/lib/parceiros/server'
import { isMinorRow, MINOR_REDACTED_NAME } from '@/lib/parceiros/privacy'
import {
  INSS_ROTULO, INSS_SYSTEM_KEY, MASCARA, avisosMudancaNivel, chaveDoCampo,
  codigoDaArea, ehPrevidenciario, isNivelCuidado, modoAcessoEfetivo, podeVirarVariavel,
  secoesVisiveis, slugCofreMexer, slugCofreVer, variavelDoCampo,
  type AreaVisivel, type NivelCuidado,
} from './logic'
import { aadDoSegredo, cifrarSegredo, cofreDisponivel, decifrarSegredo } from './crypto'

type Db = ReturnType<typeof createServiceRoleClient>

export function scopeOf(ctx: SessionContext) {
  if (!ctx.organizationId) throw new PartnerError('Organização da sessão não identificada.', 400)
  return { organizationId: ctx.organizationId, environment: ctx.environment }
}

function isMissingRelation(error: any): boolean {
  const code = String(error?.code || '')
  return code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204'
}

async function requireCofreSchema(db: Db) {
  const { error } = await db.from('partner_area_values').select('id', { head: true, count: 'exact' }).limit(1)
  if (error && isMissingRelation(error)) {
    throw new PartnerError(
      'Cofre por área aguardando SQL: aplique docs/SQL-COFRE-POR-AREA-FORWARD-20261216.sql no Supabase e tente de novo.',
      409
    )
  }
}

async function assertClientInScope(db: Db, ctx: SessionContext, clientId: number) {
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('clients').select('id, name, "isMinor", "birthDate"')
    .eq('organization_id', organizationId).eq('environment', environment).eq('id', clientId).maybeSingle()
  if (error) throw new PartnerError('Falha ao conferir o parceiro.', 503)
  if (!data) throw new PartnerError('Parceiro não encontrado neste escopo (organização/ambiente).', 404)
  // A2: cofre/dados por área de menor exigem clients.minor.read, além do
  // cadeado da área. Vale para listar, revelar, copiar, gravar, remover,
  // migrar/limpar legado e consentimento (todos passam por aqui).
  if (isMinorRow(data) && !(await canReadMinor(ctx))) {
    throw new PartnerError('Sem permissão clients.minor.read para acessar dados de menor.', 403)
  }
  return data as { id: number; name: string }
}

/**
 * Áreas jurídicas habilitadas na organização/ambiente da sessão e quais
 * seções existem para esta pessoa (grants multiarea). Superadmin vê todas
 * as habilitadas, como nos demais cadeados; ninguém mais ganha seção
 * silenciosamente — sem grant, a área não aparece.
 */
export async function areasDaPessoa(db: Db, ctx: SessionContext): Promise<{
  habilitadas: AreaVisivel[]
  visiveis: AreaVisivel[]
  ehAdministrador: boolean
}> {
  const { organizationId, environment } = scopeOf(ctx)
  const [areas, catalogo] = await Promise.all([
    db.from('law_areas').select('id, name, is_enabled, catalog_area_id')
      .eq('organization_id', organizationId).eq('environment', environment)
      .eq('is_enabled', true).order('name'),
    db.from('legal_area_catalog').select('id, code, name, state'),
  ])
  if (areas.error) throw new PartnerError('Falha ao carregar as áreas de atuação.', 503)
  const catPorId = new Map((catalogo.data || []).map((c: any) => [c.id, c]))
  const habilitadas: AreaVisivel[] = (areas.data || []).map((a: any) => {
    const cat: any = a.catalog_area_id ? catPorId.get(a.catalog_area_id) : null
    return { id: Number(a.id), nome: String(a.name), codigo: codigoDaArea(String(a.name), cat?.code) }
  })
  if (ctx.user?.is_superadmin === true) return { habilitadas, visiveis: habilitadas, ehAdministrador: true }

  const { data: vinculo } = await db.from('user_organizations').select('id, is_admin, is_superadmin')
    .eq('user_id', ctx.userId).eq('organization_id', organizationId).eq('is_active', true).maybeSingle()
  if (!vinculo) return { habilitadas, visiveis: [], ehAdministrador: false }
  const [acesso, grants] = await Promise.all([
    db.from('organization_member_area_access').select('access_mode').eq('membership_id', vinculo.id).maybeSingle(),
    db.from('organization_member_area_grants').select('law_area_id, environment').eq('membership_id', vinculo.id),
  ])
  const ehAdministrador = Boolean((vinculo as any).is_admin || (vinculo as any).is_superadmin)
  const modo = modoAcessoEfetivo({ isAdmin: ehAdministrador, accessMode: acesso.data?.access_mode })
  const ids = (grants.data || [])
    .filter((g: any) => !g.environment || g.environment === environment)
    .map((g: any) => Number(g.law_area_id))
  return { habilitadas, visiveis: secoesVisiveis(habilitadas, modo, ids), ehAdministrador }
}

async function nomesDeUsuarios(db: Db, ids: Array<number | null | undefined>) {
  const unicos = [...new Set(ids.filter((i): i is number => Number.isInteger(i) && (i as number) > 0))]
  const mapa = new Map<number, string>()
  if (!unicos.length) return mapa
  const { data } = await db.from('users').select('id, name').in('id', unicos)
  for (const u of data || []) mapa.set(Number(u.id), String(u.name || `Pessoa ${u.id}`))
  return mapa
}

async function auditar(db: Db, ctx: SessionContext, entrada: {
  clientId: number; area: AreaVisivel | { id: number | null; codigo: string }
  fieldKey: string; fieldLabel: string; action: string
}) {
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('partner_vault_audit').insert({
    organization_id: organizationId, environment,
    client_id: entrada.clientId,
    law_area_id: entrada.area.id, area_code: entrada.area.codigo,
    field_key: entrada.fieldKey, field_label: entrada.fieldLabel,
    action: entrada.action, actor_id: ctx.userId,
  }).select('id')
  if (error || !data?.length) {
    throw new PartnerError('Não foi possível registrar a auditoria; por segurança, nada foi revelado/gravado.', 503)
  }
}

type ValorRow = Record<string, any>

async function valoresDoCliente(db: Db, ctx: SessionContext, clientId: number): Promise<ValorRow[]> {
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('partner_area_values').select('*')
    .eq('organization_id', organizationId).eq('environment', environment).eq('client_id', clientId)
  if (error) throw new PartnerError('Falha ao carregar os dados por área.', 503)
  return data || []
}

async function defsAtivas(db: Db, ctx: SessionContext) {
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('partner_area_field_defs').select('*')
    .eq('organization_id', organizationId).eq('environment', environment).eq('active', true)
    .order('label')
  if (error) throw new PartnerError('Falha ao carregar os campos por área.', 503)
  return data || []
}

/**
 * "Dados por Área" da ficha: só seções das áreas da pessoa. Campo normal
 * leva valor; sensível/cofre levam só máscara + metadados. Campo de cofre
 * sem o cadeado da área nem aparece (exceto a Senha do Meu INSS, que
 * aparece trancada para a pessoa saber onde pedir acesso).
 */
export async function getDadosPorArea(ctx: SessionContext, clientId: number, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const { visiveis, habilitadas, ehAdministrador } = await areasDaPessoa(db, ctx)
  const [defs, valores] = await Promise.all([defsAtivas(db, ctx), valoresDoCliente(db, ctx, clientId)])
  const nomes = await nomesDeUsuarios(db, valores.flatMap((v) => [v.consent_by, v.updated_by]))

  const secoes = []
  for (const area of visiveis) {
    const [canVaultRead, canVaultUpdate] = await Promise.all([
      serverCan(ctx, slugCofreVer(area.codigo)),
      serverCan(ctx, slugCofreMexer(area.codigo)),
    ])
    const campos: any[] = []

    if (ehPrevidenciario(area.codigo, area.nome)) {
      const row = valores.find((v) => v.system_key === INSS_SYSTEM_KEY)
      let legadoPendente = false
      if (!row && canVaultRead) {
        // Só a EXISTÊNCIA do texto antigo; o valor nunca sai daqui.
        const { organizationId, environment } = scopeOf(ctx)
        const { data } = await db.from('clients').select('id')
          .eq('organization_id', organizationId).eq('environment', environment).eq('id', clientId)
          .not('inssPassword', 'is', null).neq('inssPassword', '').maybeSingle()
        legadoPendente = Boolean(data)
      }
      campos.push({
        key: INSS_SYSTEM_KEY, label: INSS_ROTULO, nivel: 'cofre' as NivelCuidado,
        sistema: true, trancado: !canVaultRead,
        temValor: Boolean(row?.ciphertext), mascara: row?.ciphertext ? MASCARA : null,
        legadoPendente,
        consentAt: row?.consent_at ?? null,
        consentByName: row?.consent_by ? nomes.get(Number(row.consent_by)) ?? null : null,
        updatedAt: row?.updated_at ?? null,
        updatedByName: row?.updated_by ? nomes.get(Number(row.updated_by)) ?? null : null,
      })
    }

    for (const def of defs.filter((d: any) => d.area_code === area.codigo)) {
      const row = valores.find((v) => Number(v.field_def_id) === Number(def.id))
      const nivel = def.nivel as NivelCuidado
      // Valor cifrado continua cofre mesmo se o campo foi rebaixado depois.
      const protegido = Boolean(row?.ciphertext)
      if ((nivel === 'cofre' || protegido) && !canVaultRead) continue
      campos.push({
        key: def.key, defId: Number(def.id), label: def.label, nivel,
        fieldType: def.field_type || 'text',
        isDocumentVariable: Boolean(def.is_document_variable),
        variavel: def.is_document_variable && nivel === 'normal'
          ? variavelDoCampo(area.codigo, def.key) : null,
        temValor: Boolean(row && (row.ciphertext || row.value_text)),
        valor: nivel === 'normal' && !protegido ? (row?.value_text ?? null) : null,
        mascara: row && (nivel !== 'normal' || protegido) && (row.ciphertext || row.value_text) ? MASCARA : null,
        consentAt: row?.consent_at ?? null,
        consentByName: row?.consent_by ? nomes.get(Number(row.consent_by)) ?? null : null,
        updatedAt: row?.updated_at ?? null,
        updatedByName: row?.updated_by ? nomes.get(Number(row.updated_by)) ?? null : null,
      })
    }
    secoes.push({ area, canVaultRead, canVaultUpdate, campos })
  }
  return { secoes, cofreDisponivel: cofreDisponivel(), areasHabilitadas: habilitadas.length, ehAdministrador }
}

async function areaVisivelOuErro(db: Db, ctx: SessionContext, areaCode: string): Promise<AreaVisivel> {
  const { visiveis } = await areasDaPessoa(db, ctx)
  const area = visiveis.find((a) => a.codigo === areaCode)
  if (!area) throw new PartnerError('Você não tem acesso a esta área; a seção não está disponível para você.', 403)
  return area
}

async function acharValor(db: Db, ctx: SessionContext, clientId: number, areaCode: string,
  alvo: { defId?: number; systemKey?: string }): Promise<ValorRow | null> {
  const { organizationId, environment } = scopeOf(ctx)
  let q = db.from('partner_area_values').select('*')
    .eq('organization_id', organizationId).eq('environment', environment)
    .eq('client_id', clientId).eq('area_code', areaCode)
  q = alvo.systemKey ? q.eq('system_key', alvo.systemKey) : q.eq('field_def_id', alvo.defId)
  const { data, error } = await q.maybeSingle()
  if (error) throw new PartnerError('Falha ao carregar o valor guardado.', 503)
  return data
}

/**
 * Revelar: confirmação explícita + permissão + auditoria antes de devolver.
 * Sensível: quem vê a área. Cofre/INSS: cadeado vault.<area>.read.
 */
export async function revelarValor(ctx: SessionContext, clientId: number, input: {
  areaCode: string; defId?: number; systemKey?: string; confirm?: boolean
}, db: Db = createServiceRoleClient()) {
  if (input.confirm !== true) {
    throw new PartnerError('Revelar exige confirmação explícita na tela.', 400)
  }
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  const row = await acharValor(db, ctx, clientId, area.codigo, input)
  if (!row || (!row.ciphertext && !row.value_text)) {
    throw new PartnerError('Não há valor guardado neste campo.', 404)
  }
  let label = INSS_ROTULO
  let nivel: NivelCuidado = 'cofre'
  if (!input.systemKey) {
    const defs = await defsAtivas(db, ctx)
    const def = defs.find((d: any) => Number(d.id) === Number(input.defId))
    if (!def || def.area_code !== area.codigo) throw new PartnerError('Campo não encontrado nesta área.', 404)
    label = def.label
    nivel = row.ciphertext ? 'cofre' : (def.nivel as NivelCuidado)
  }
  if (nivel === 'cofre' && !(await serverCan(ctx, slugCofreVer(area.codigo)))) {
    throw new PartnerError(`Sem o cadeado do cofre de ${area.nome}. Peça a liberação em Usuários & Organizações.`, 403)
  }
  await auditar(db, ctx, {
    clientId, area,
    fieldKey: input.systemKey || String(row.field_key || input.defId),
    fieldLabel: label, action: 'reveal',
  })
  const valor = row.ciphertext
    ? decifrarSegredo(
        { ciphertext: row.ciphertext, iv: row.iv, tag: row.tag },
        aadDoSegredo({ ...scopeOf(ctx), clientId, fieldKey: input.systemKey || `def:${input.defId}` })
      )
    : String(row.value_text)
  return { valor, label, remascararEmSegundos: 10 }
}

/** Copiar valor revelado: mesmo cadeado do revelar, auditado. */
export async function registrarCopia(ctx: SessionContext, clientId: number, input: {
  areaCode: string; defId?: number; systemKey?: string
}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  const row = await acharValor(db, ctx, clientId, area.codigo, input)
  if (!row || (!row.ciphertext && !row.value_text)) throw new PartnerError('Não há valor guardado neste campo.', 404)
  let label = INSS_ROTULO
  let nivel: NivelCuidado = 'cofre'
  if (!input.systemKey) {
    const defs = await defsAtivas(db, ctx)
    const def = defs.find((d: any) => Number(d.id) === Number(input.defId))
    if (!def || def.area_code !== area.codigo) throw new PartnerError('Campo não encontrado nesta área.', 404)
    label = def.label
    nivel = row.ciphertext ? 'cofre' : (def.nivel as NivelCuidado)
  }
  if (nivel === 'cofre' && !(await serverCan(ctx, slugCofreVer(area.codigo)))) {
    throw new PartnerError(`Sem o cadeado do cofre de ${area.nome}.`, 403)
  }
  await auditar(db, ctx, { clientId, area, fieldKey: input.systemKey || String(row.field_key || input.defId), fieldLabel: label, action: 'copy' })
  return { registrado: true }
}

/** Gravar/trocar valor. Cofre exige vault.<area>.update e cifra sempre. */
export async function gravarValor(ctx: SessionContext, clientId: number, input: {
  areaCode: string; defId?: number; systemKey?: string; valor: string
  consentimentoConfirmado?: boolean; consentimentoFonte?: string
}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  const valor = String(input.valor ?? '')
  if (!valor.trim()) throw new PartnerError('Informe o valor. Para apagar, use a opção de remover.', 400)
  if (valor.length > 500) throw new PartnerError('Valor muito longo (máximo 500 caracteres).', 400)

  let nivel: NivelCuidado = 'cofre'
  let label = INSS_ROTULO
  if (!input.systemKey) {
    const defs = await defsAtivas(db, ctx)
    const def = defs.find((d: any) => Number(d.id) === Number(input.defId))
    if (!def || def.area_code !== area.codigo) throw new PartnerError('Campo não encontrado nesta área.', 404)
    nivel = def.nivel as NivelCuidado
    label = def.label
  }
  // M5: valor já cifrado continua cofre mesmo se o campo foi rebaixado
  // para sensível/normal — gravar exige o cadeado e continua cifrando,
  // nunca zera o ciphertext em texto puro sem vault.<area>.update.
  const existente = await acharValor(db, ctx, clientId, area.codigo, input)
  if (existente?.ciphertext) nivel = 'cofre'
  if (nivel === 'cofre') {
    if (!(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
      throw new PartnerError(`Sem permissão para mexer no cofre de ${area.nome}.`, 403)
    }
  } else if (!(await serverCan(ctx, 'clients.update'))) {
    throw new PartnerError('Sem permissão para editar o cadastro (clients.update).', 403)
  }

  const { organizationId, environment } = scopeOf(ctx)
  const fieldKey = input.systemKey || `def:${input.defId}`
  const payload: Record<string, unknown> = {
    organization_id: organizationId, environment, client_id: clientId,
    law_area_id: area.id, area_code: area.codigo,
    field_def_id: input.systemKey ? null : input.defId,
    system_key: input.systemKey ?? null,
    field_key: input.systemKey || null,
    updated_by: ctx.userId, updated_at: new Date().toISOString(),
  }
  if (nivel === 'cofre') {
    const cifrado = cifrarSegredo(valor, aadDoSegredo({ organizationId, environment, clientId, fieldKey }))
    payload.ciphertext = cifrado.ciphertext; payload.iv = cifrado.iv; payload.tag = cifrado.tag
    payload.value_text = null
  } else {
    payload.value_text = valor
    payload.ciphertext = null; payload.iv = null; payload.tag = null
  }
  if (input.consentimentoConfirmado) {
    payload.consent_at = new Date().toISOString()
    payload.consent_by = ctx.userId
    payload.consent_source = String(input.consentimentoFonte || 'confirmado na ficha').slice(0, 200)
  }

  let gravado: ValorRow | null = null
  if (existente) {
    const { data, error } = await db.from('partner_area_values').update(payload)
      .eq('id', existente.id).eq('organization_id', organizationId).eq('environment', environment)
      .select('id')
    if (error) throw new PartnerError('Falha ao gravar o valor.', 503)
    if (!data?.length) throw new PartnerError('Nada foi gravado: o registro não foi encontrado neste escopo. Recarregue a ficha.', 409)
    gravado = data[0]
  } else {
    const { data, error } = await db.from('partner_area_values').insert(payload).select('id')
    if (error) throw new PartnerError('Falha ao gravar o valor.', 503)
    if (!data?.length) throw new PartnerError('Nada foi gravado. Tente de novo.', 409)
    gravado = data[0]
  }
  await auditar(db, ctx, {
    clientId, area, fieldKey: input.systemKey || String(input.defId),
    fieldLabel: label, action: existente ? 'update' : 'create',
  })
  return { ok: true, id: gravado.id }
}

/** Remover valor guardado (cofre exige vault update; auditado). */
export async function removerValor(ctx: SessionContext, clientId: number, input: {
  areaCode: string; defId?: number; systemKey?: string; confirm?: boolean
}, db: Db = createServiceRoleClient()) {
  if (input.confirm !== true) throw new PartnerError('Remover exige confirmação explícita.', 400)
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  const row = await acharValor(db, ctx, clientId, area.codigo, input)
  if (!row) throw new PartnerError('Não há valor guardado neste campo.', 404)
  // M5: remover nunca é ação de somente-leitura. Valor cifrado ou campo
  // de cofre exige o cadeado vault.<area>.update; valor normal/sensível
  // exige clients.update.
  let nivel: NivelCuidado = 'cofre'
  if (!input.systemKey) {
    const defs = await defsAtivas(db, ctx)
    const def = defs.find((d: any) => Number(d.id) === Number(input.defId))
    if (!def || def.area_code !== area.codigo) throw new PartnerError('Campo não encontrado nesta área.', 404)
    nivel = def.nivel as NivelCuidado
  }
  if (row.ciphertext || nivel === 'cofre') {
    if (!(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
      throw new PartnerError(`Sem permissão para mexer no cofre de ${area.nome}.`, 403)
    }
  } else if (!(await serverCan(ctx, 'clients.update'))) {
    throw new PartnerError('Sem permissão para editar o cadastro (clients.update).', 403)
  }
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('partner_area_values').delete()
    .eq('id', row.id).eq('organization_id', organizationId).eq('environment', environment)
    .select('id')
  if (error) throw new PartnerError('Falha ao remover o valor.', 503)
  if (!data?.length) throw new PartnerError('Nada foi removido: registro não encontrado neste escopo.', 409)
  await auditar(db, ctx, {
    clientId, area, fieldKey: input.systemKey || String(input.defId),
    fieldLabel: input.systemKey ? INSS_ROTULO : 'campo personalizado', action: 'delete',
  })
  return { ok: true }
}

/**
 * Migração da Senha do Meu INSS antiga (clients.inssPassword, texto puro)
 * para o cofre cifrado. NÃO apaga o texto antigo: ele só sai depois, pela
 * ação limpar-legado, com o cofre já conferido.
 */
export async function migrarInssLegado(ctx: SessionContext, clientId: number, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const { visiveis } = await areasDaPessoa(db, ctx)
  const area = visiveis.find((a) => ehPrevidenciario(a.codigo, a.nome))
  if (!area) throw new PartnerError('Área Previdenciário não está visível para você; peça o acesso à área.', 403)
  if (!(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
    throw new PartnerError('Sem permissão para mexer no cofre previdenciário.', 403)
  }
  const existente = await acharValor(db, ctx, clientId, area.codigo, { systemKey: INSS_SYSTEM_KEY })
  if (existente?.ciphertext) throw new PartnerError('A senha já está no cofre. O texto antigo pode ser apagado.', 409)
  const { organizationId, environment } = scopeOf(ctx)
  const { data: cliente, error } = await db.from('clients').select('inssPassword')
    .eq('organization_id', organizationId).eq('environment', environment).eq('id', clientId).maybeSingle()
  if (error) throw new PartnerError('Falha ao ler o cadastro antigo.', 503)
  const legado = String(cliente?.inssPassword || '')
  if (!legado) throw new PartnerError('Não há senha antiga para migrar neste cadastro.', 404)
  const cifrado = cifrarSegredo(legado, aadDoSegredo({ organizationId, environment, clientId, fieldKey: INSS_SYSTEM_KEY }))
  // Conferência em memória antes de gravar: decifra e compara, sem logar.
  const conferido = decifrarSegredo(cifrado, aadDoSegredo({ organizationId, environment, clientId, fieldKey: INSS_SYSTEM_KEY }))
  if (conferido !== legado) throw new PartnerError('A conferência da cifra falhou; nada foi gravado.', 503)
  const { data, error: insertError } = await db.from('partner_area_values').insert({
    organization_id: organizationId, environment, client_id: clientId,
    law_area_id: area.id, area_code: area.codigo, system_key: INSS_SYSTEM_KEY,
    field_key: INSS_SYSTEM_KEY, ciphertext: cifrado.ciphertext, iv: cifrado.iv, tag: cifrado.tag,
    updated_by: ctx.userId,
  }).select('id')
  if (insertError || !data?.length) throw new PartnerError('Falha ao gravar a senha no cofre; o texto antigo foi mantido.', 503)
  await auditar(db, ctx, { clientId, area, fieldKey: INSS_SYSTEM_KEY, fieldLabel: INSS_ROTULO, action: 'migrate' })
  return { ok: true, legadoMantido: true }
}

/** Apaga o texto antigo só com o cofre presente e decifrando. */
export async function limparInssLegado(ctx: SessionContext, clientId: number, input: { confirm?: boolean },
  db: Db = createServiceRoleClient()) {
  if (input.confirm !== true) throw new PartnerError('Apagar o texto antigo exige confirmação explícita.', 400)
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const { visiveis } = await areasDaPessoa(db, ctx)
  const area = visiveis.find((a) => ehPrevidenciario(a.codigo, a.nome))
  if (!area) throw new PartnerError('Área Previdenciário não está visível para você.', 403)
  if (!(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
    throw new PartnerError('Sem permissão para mexer no cofre previdenciário.', 403)
  }
  const row = await acharValor(db, ctx, clientId, area.codigo, { systemKey: INSS_SYSTEM_KEY })
  if (!row?.ciphertext) throw new PartnerError('A senha ainda não está no cofre; migre antes de apagar o texto antigo.', 409)
  const { organizationId, environment } = scopeOf(ctx)
  decifrarSegredo({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag },
    aadDoSegredo({ organizationId, environment, clientId, fieldKey: INSS_SYSTEM_KEY }))
  const { data, error } = await db.from('clients').update({ inssPassword: null })
    .eq('id', clientId).eq('organization_id', organizationId).eq('environment', environment)
    .not('inssPassword', 'is', null).select('id')
  if (error) throw new PartnerError('Falha ao apagar o texto antigo.', 503)
  if (!data?.length) throw new PartnerError('Nada foi apagado: texto antigo não encontrado neste escopo.', 409)
  await auditar(db, ctx, { clientId, area, fieldKey: INSS_SYSTEM_KEY, fieldLabel: INSS_ROTULO, action: 'legacy_clear' })
  return { ok: true }
}

/** Registrar consentimento do cliente para guardar o segredo. */
export async function registrarConsentimento(ctx: SessionContext, clientId: number, input: {
  areaCode: string; defId?: number; systemKey?: string; fonte?: string
}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  await assertClientInScope(db, ctx, clientId)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  if (!(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
    throw new PartnerError(`Sem permissão para mexer no cofre de ${area.nome}.`, 403)
  }
  const row = await acharValor(db, ctx, clientId, area.codigo, input)
  if (!row) throw new PartnerError('Guarde o valor antes de registrar o consentimento.', 404)
  const { organizationId, environment } = scopeOf(ctx)
  const { data, error } = await db.from('partner_area_values').update({
    consent_at: new Date().toISOString(), consent_by: ctx.userId,
    consent_source: String(input.fonte || 'confirmado na ficha').slice(0, 200),
  }).eq('id', row.id).eq('organization_id', organizationId).eq('environment', environment).select('id')
  if (error) throw new PartnerError('Falha ao registrar o consentimento.', 503)
  if (!data?.length) throw new PartnerError('Consentimento não gravado: registro não encontrado neste escopo.', 409)
  await auditar(db, ctx, {
    clientId, area, fieldKey: input.systemKey || String(input.defId),
    fieldLabel: input.systemKey ? INSS_ROTULO : 'campo personalizado', action: 'consent',
  })
  return { ok: true }
}

/** Criar campo personalizado: nasce na seção da área escolhida. */
export async function criarCampoArea(ctx: SessionContext, input: {
  areaCode: string; label: string; nivel: NivelCuidado
  fieldType?: string; isDocumentVariable?: boolean
}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  const area = await areaVisivelOuErro(db, ctx, input.areaCode)
  const label = String(input.label || '').trim()
  if (label.length < 2 || label.length > 80) throw new PartnerError('Nome do campo deve ter entre 2 e 80 caracteres.', 400)
  if (!isNivelCuidado(input.nivel)) throw new PartnerError('Escolha o nível de cuidado: Normal, Sensível ou Cofre.', 400)
  if (input.isDocumentVariable && !podeVirarVariavel(input.nivel)) {
    throw new PartnerError('Campo Sensível ou de Cofre nunca vira variável de documento. Só campo Normal pode.', 400)
  }
  if (input.nivel === 'cofre' && !(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
    throw new PartnerError(`Criar campo de cofre exige o cadeado do cofre de ${area.nome}.`, 403)
  }
  if (!(await serverCan(ctx, 'clients.update'))) {
    throw new PartnerError('Sem permissão para criar campos (clients.update).', 403)
  }
  const { organizationId, environment } = scopeOf(ctx)
  const key = chaveDoCampo(label)
  const { data, error } = await db.from('partner_area_field_defs').insert({
    organization_id: organizationId, environment, law_area_id: area.id, area_code: area.codigo,
    key, label, nivel: input.nivel,
    field_type: ['text', 'number', 'date'].includes(String(input.fieldType)) ? input.fieldType : 'text',
    is_document_variable: Boolean(input.isDocumentVariable) && input.nivel === 'normal',
    created_by: ctx.userId,
  }).select('*')
  if (error) {
    if (String(error.code) === '23505') {
      throw new PartnerError(`Já existe um campo "${label}" na área ${area.nome}.`, 409)
    }
    throw new PartnerError('Falha ao criar o campo.', 503)
  }
  if (!data?.length) throw new PartnerError('Campo não criado. Tente de novo.', 409)
  return { campo: data[0], variavel: data[0].is_document_variable ? variavelDoCampo(area.codigo, key) : null }
}

/** Editar campo (rótulo/nível/variável) com avisos de rebaixamento. */
export async function editarCampoArea(ctx: SessionContext, defId: number, input: {
  label?: string; nivel?: NivelCuidado; isDocumentVariable?: boolean; confirmWarnings?: boolean
}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  const defs = await defsAtivas(db, ctx)
  const def = defs.find((d: any) => Number(d.id) === Number(defId))
  if (!def) throw new PartnerError('Campo não encontrado neste escopo.', 404)
  const area = await areaVisivelOuErro(db, ctx, def.area_code)
  if (!(await serverCan(ctx, 'clients.update'))) {
    throw new PartnerError('Sem permissão para editar campos (clients.update).', 403)
  }
  const novoNivel = input.nivel ?? (def.nivel as NivelCuidado)
  if (!isNivelCuidado(novoNivel)) throw new PartnerError('Nível de cuidado inválido.', 400)
  const querVariavel = input.isDocumentVariable ?? Boolean(def.is_document_variable)
  if (querVariavel && !podeVirarVariavel(novoNivel)) {
    throw new PartnerError('Campo Sensível ou de Cofre nunca vira variável de documento. Só campo Normal pode.', 400)
  }
  if ((def.nivel === 'cofre' || novoNivel === 'cofre') && !(await serverCan(ctx, slugCofreMexer(area.codigo)))) {
    throw new PartnerError(`Mexer em campo de cofre exige o cadeado do cofre de ${area.nome}.`, 403)
  }
  const { organizationId, environment } = scopeOf(ctx)
  const { count: qtdComValor } = await db.from('partner_area_values').select('id', { head: true, count: 'exact' })
    .eq('organization_id', organizationId).eq('environment', environment).eq('field_def_id', defId)
  const avisos = avisosMudancaNivel(
    { nivel: def.nivel, isDocumentVariable: Boolean(def.is_document_variable), temValorGuardado: Boolean(qtdComValor) },
    novoNivel
  )
  if (avisos.length && input.confirmWarnings !== true) {
    return { ok: false, precisaConfirmar: true, avisos }
  }
  const patch: Record<string, unknown> = {
    nivel: novoNivel,
    is_document_variable: querVariavel && novoNivel === 'normal',
    updated_at: new Date().toISOString(),
  }
  if (input.label?.trim()) patch.label = input.label.trim().slice(0, 80)
  const { data, error } = await db.from('partner_area_field_defs').update(patch)
    .eq('id', defId).eq('organization_id', organizationId).eq('environment', environment).select('*')
  if (error) throw new PartnerError('Falha ao editar o campo.', 503)
  if (!data?.length) throw new PartnerError('Nada foi alterado: campo não encontrado neste escopo.', 409)
  return { ok: true, campo: data[0], avisos }
}

/** Histórico de acessos ao cofre (quem revelou/trocou, quando, qual cliente). */
export async function historicoCofre(ctx: SessionContext, filtros: {
  clientId?: number; actorId?: number; areaCode?: string; action?: string; limit?: number
} = {}, db: Db = createServiceRoleClient()) {
  await requireCofreSchema(db)
  const pode = (await serverCan(ctx, 'audit.read')) || (await serverCan(ctx, 'members.manage'))
  if (!pode) throw new PartnerError('Histórico do cofre é só para quem tem auditoria ou gerencia acessos.', 403)
  const { organizationId, environment } = scopeOf(ctx)
  let q = db.from('partner_vault_audit').select('*')
    .eq('organization_id', organizationId).eq('environment', environment)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(filtros.limit || 100, 1), 500))
  if (filtros.clientId) q = q.eq('client_id', filtros.clientId)
  if (filtros.actorId) q = q.eq('actor_id', filtros.actorId)
  if (filtros.areaCode) q = q.eq('area_code', filtros.areaCode)
  if (filtros.action) q = q.eq('action', filtros.action)
  const { data, error } = await q
  if (error) throw new PartnerError('Falha ao carregar o histórico do cofre.', 503)
  const rows = data || []
  const nomes = await nomesDeUsuarios(db, rows.map((r: any) => r.actor_id))
  const clientIds = [...new Set(rows.map((r: any) => Number(r.client_id)).filter(Boolean))]
  const clientes = new Map<number, string>()
  if (clientIds.length) {
    const { data: cs } = await db.from('clients').select('id, name, "isMinor", "birthDate"')
      .eq('organization_id', organizationId).eq('environment', environment).in('id', clientIds)
    const minorAllowed = await canReadMinor(ctx)
    for (const c of cs || []) {
      clientes.set(
        Number(c.id),
        !minorAllowed && isMinorRow(c) ? MINOR_REDACTED_NAME : String(c.name),
      )
    }
  }
  return {
    historico: rows.map((r: any) => ({
      id: r.id, action: r.action, areaCode: r.area_code,
      fieldLabel: r.field_label, createdAt: r.created_at,
      actorId: r.actor_id, actorName: nomes.get(Number(r.actor_id)) ?? `Pessoa ${r.actor_id}`,
      clientId: r.client_id, clientName: clientes.get(Number(r.client_id)) ?? `Cliente ${r.client_id}`,
    })),
  }
}

/**
 * Valores NORMAIS marcados como variável, para o motor de documentos.
 * Sensível/cofre nunca entram aqui. Sem SQL do cofre, devolve {} (o motor
 * segue como hoje) em vez de quebrar a geração.
 */
export async function valoresNormaisParaDocumento(
  scope: { organizationId: string; environment: string },
  clientId: number,
  db: Db = createServiceRoleClient()
): Promise<Record<string, string>> {
  try {
    const { data: defs, error } = await db.from('partner_area_field_defs')
      .select('id, area_code, key, nivel, is_document_variable')
      .eq('organization_id', scope.organizationId).eq('environment', scope.environment)
      .eq('active', true).eq('nivel', 'normal').eq('is_document_variable', true)
    if (error || !defs?.length) return {}
    const { data: valores } = await db.from('partner_area_values')
      .select('field_def_id, value_text, ciphertext')
      .eq('organization_id', scope.organizationId).eq('environment', scope.environment)
      .eq('client_id', clientId).in('field_def_id', defs.map((d: any) => d.id))
    const porDef = new Map((valores || []).map((v: any) => [Number(v.field_def_id), v]))
    const out: Record<string, string> = {}
    for (const def of defs) {
      const v = porDef.get(Number(def.id))
      if (v && !v.ciphertext && v.value_text != null) {
        out[variavelDoCampo(def.area_code, def.key)] = String(v.value_text)
      }
    }
    return out
  } catch {
    return {}
  }
}
