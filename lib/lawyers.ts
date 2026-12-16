// Regras puras do cadastro de advogados (testáveis sem banco).
// O nome exibido vem do usuário vinculado; no cadastro manual, de lawyers.name.
// A captura de publicações no DJEN usa OAB (número + UF), nunca o nome.

export interface LawyerFormValues {
  user_id?: string
  name: string
  is_manual: boolean
  oab_number: string
  uf_oab: string
  specialty: string
  color_code: string
  is_partner: boolean
}

export function buildLawyerPayload(
  form: LawyerFormValues,
  opts: { organizationId?: string | null; nowIso?: string } = {}
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user_id: form.is_manual ? null : form.user_id,
    // Vinculado: o nome mora em users.name; lawyers.name fica nulo para não
    // criar uma segunda fonte que diverge da exibida.
    name: form.is_manual ? form.name.trim() : null,
    oab_number: form.oab_number.replace(/\D/g, ''),
    uf_oab: form.uf_oab.trim().toUpperCase(),
    specialty: form.specialty.trim() || null,
    color_code: form.color_code,
    is_partner: form.is_partner,
    updated_at: opts.nowIso ?? new Date().toISOString(),
  }
  // Registro legado sem organização é adotado pela organização da sessão ao
  // salvar; registro já organizado nunca muda de organização por esta tela.
  if (opts.organizationId) payload.organization_id = opts.organizationId
  return payload
}

// ---------------------------------------------------------------------------
// Salvamento via API no servidor (16/12/2026).
//
// O navegador NÃO grava mais em public.users: authenticated não tem UPDATE
// nessa tabela (nem deve ter — seria liberar a tabela de identidade inteira
// para qualquer sessão). Quem grava users.name é a rota app/api/lawyers,
// com service_role, depois de conferir sessão, permissão lawyers.* e o
// escopo organization+environment. Aqui ficam só as regras puras.
// ---------------------------------------------------------------------------

export interface LawyerSaveInput {
  /** Presente só na edição. */
  id?: number
  userId: number | null
  name: string
  isManual: boolean
  oabNumber: string
  ufOab: string
  specialty: string
  colorCode: string
  isPartner: boolean
}

export type LawyerSaveParse =
  | { ok: true; input: LawyerSaveInput }
  | { ok: false; error: string }

const MAX_NAME = 200
const MAX_SPECIALTY = 120

/**
 * Valida o corpo do salvamento aceitando SOMENTE os campos do advogado.
 * Qualquer outro campo enviado (organization_id, environment, is_superadmin,
 * password...) é ignorado por construção: nunca é lido daqui.
 */
export function parseLawyerSaveInput(body: unknown, opts: { requireId: boolean }): LawyerSaveParse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Dados do advogado inválidos.' }
  }
  const b = body as Record<string, unknown>

  let id: number | undefined
  if (opts.requireId) {
    id = Number(b.id)
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Advogado não identificado para edição.' }
  }

  const isManual = b.is_manual === true
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (!name) return { ok: false, error: 'Digite o nome do advogado.' }
  if (name.length > MAX_NAME) return { ok: false, error: 'Nome do advogado longo demais.' }

  let userId: number | null = null
  if (!isManual) {
    userId = Number(b.user_id)
    if (!Number.isInteger(userId) || userId <= 0) {
      return { ok: false, error: 'Selecione um usuário ou opte pelo cadastro manual.' }
    }
  }

  const oabNumber = typeof b.oab_number === 'string' ? b.oab_number.replace(/\D/g, '') : ''
  if (!/^\d{1,10}$/.test(oabNumber)) {
    return { ok: false, error: 'Informe um número de OAB válido (somente dígitos).' }
  }
  const ufOab = typeof b.uf_oab === 'string' ? b.uf_oab.trim().toUpperCase() : ''
  if (!/^[A-Z]{2}$/.test(ufOab)) return { ok: false, error: 'Informe a UF da OAB com 2 letras.' }

  const specialty = typeof b.specialty === 'string' ? b.specialty.trim() : ''
  if (specialty.length > MAX_SPECIALTY) return { ok: false, error: 'Especialidade longa demais.' }

  const colorCode = typeof b.color_code === 'string' ? b.color_code.trim() : ''
  if (!/^#[0-9a-fA-F]{6}$/.test(colorCode)) return { ok: false, error: 'Cor de identificação inválida.' }

  return {
    ok: true,
    input: {
      id,
      userId,
      name,
      isManual,
      oabNumber,
      ufOab,
      specialty,
      colorCode,
      isPartner: b.is_partner === true,
    },
  }
}

/**
 * O registro existente pertence ao escopo da sessão?
 * Ambiente tem de ser o da sessão; organização, a da sessão ou nula
 * (legado, adotado ao salvar). Organização de outra empresa: fora.
 */
export function lawyerInScope(
  existing: { environment?: string | null; organization_id?: string | null },
  scope: { environment: string; organizationId: string }
): boolean {
  if ((existing.environment || 'production') !== scope.environment) return false
  if (existing.organization_id && existing.organization_id !== scope.organizationId) return false
  return true
}
