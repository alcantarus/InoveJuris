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
