'use client'

import type { NivelCuidado } from './logic'

export type CampoArea = {
  key: string
  defId?: number
  label: string
  nivel: NivelCuidado
  fieldType?: string
  sistema?: boolean
  trancado?: boolean
  isDocumentVariable?: boolean
  variavel?: string | null
  temValor: boolean
  valor?: string | null
  mascara?: string | null
  legadoPendente?: boolean
  consentAt?: string | null
  consentByName?: string | null
  updatedAt?: string | null
  updatedByName?: string | null
}

export type SecaoArea = {
  area: { id: number; nome: string; codigo: string }
  canVaultRead: boolean
  canVaultUpdate: boolean
  campos: CampoArea[]
}

async function req(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.success === false) {
    const err = new Error(data?.error || 'Não foi possível concluir. Tente de novo.') as Error & {
      avisos?: string[]; precisaConfirmar?: boolean
    }
    err.avisos = data?.avisos
    err.precisaConfirmar = data?.precisaConfirmar
    throw err
  }
  return data
}

export async function fetchDadosPorArea(clientId: number): Promise<{
  secoes: SecaoArea[]; cofreDisponivel: boolean
  areasHabilitadas: number; ehAdministrador: boolean
}> {
  const data = await req(`/api/parceiros/${clientId}/dados-area`)
  return {
    secoes: data.secoes || [], cofreDisponivel: Boolean(data.cofreDisponivel),
    areasHabilitadas: Number(data.areasHabilitadas ?? (data.secoes || []).length),
    ehAdministrador: Boolean(data.ehAdministrador),
  }
}

const post = (clientId: number, body: Record<string, unknown>) =>
  req(`/api/parceiros/${clientId}/dados-area`, { method: 'POST', body: JSON.stringify(body) })

export const revelarCampoArea = (clientId: number, areaCode: string, campo: CampoArea) =>
  post(clientId, {
    action: 'reveal', area_code: areaCode, confirm: true,
    def_id: campo.defId, system_key: campo.sistema ? campo.key : undefined,
  }) as Promise<{ valor: string; label: string; remascararEmSegundos: number }>

export const gravarCampoArea = (
  clientId: number, areaCode: string, campo: CampoArea, valor: string,
  consentimentoConfirmado: boolean
) =>
  post(clientId, {
    action: 'set', area_code: areaCode, valor,
    def_id: campo.defId, system_key: campo.sistema ? campo.key : undefined,
    consentimento_confirmado: consentimentoConfirmado,
  })

export const removerCampoArea = (clientId: number, areaCode: string, campo: CampoArea) =>
  post(clientId, {
    action: 'remove', area_code: areaCode, confirm: true,
    def_id: campo.defId, system_key: campo.sistema ? campo.key : undefined,
  })

export const registrarConsentimentoArea = (clientId: number, areaCode: string, campo: CampoArea) =>
  post(clientId, {
    action: 'consent', area_code: areaCode,
    def_id: campo.defId, system_key: campo.sistema ? campo.key : undefined,
  })

export const registrarCopiaArea = (clientId: number, areaCode: string, campo: CampoArea) =>
  post(clientId, { action: 'copy', area_code: areaCode, def_id: campo.defId, system_key: campo.sistema ? campo.key : undefined })
export const migrarInss = (clientId: number) => post(clientId, { action: 'migrate_inss' })
export const limparInssLegado = (clientId: number) =>
  post(clientId, { action: 'clear_legacy_inss', confirm: true })

export const criarCampoArea = (input: {
  areaCode: string; label: string; nivel: NivelCuidado
  fieldType?: string; isDocumentVariable?: boolean
}) =>
  req('/api/parceiros/campos-area', {
    method: 'POST',
    body: JSON.stringify({
      action: 'create', area_code: input.areaCode, label: input.label,
      nivel: input.nivel, field_type: input.fieldType,
      is_document_variable: Boolean(input.isDocumentVariable),
    }),
  })

export const editarCampoArea = (defId: number, input: {
  nivel?: NivelCuidado; isDocumentVariable?: boolean; confirmWarnings?: boolean
}) =>
  req('/api/parceiros/campos-area', {
    method: 'POST',
    body: JSON.stringify({
      action: 'update', def_id: defId, nivel: input.nivel,
      is_document_variable: input.isDocumentVariable,
      confirm_warnings: Boolean(input.confirmWarnings),
    }),
  })

export type HistoricoCofreItem = {
  id: number; action: string; areaCode: string; fieldLabel: string
  createdAt: string; actorId: number; actorName: string
  clientId: number; clientName: string
}

export async function fetchHistoricoCofre(filtros: {
  clientId?: number; areaCode?: string; action?: string
} = {}): Promise<HistoricoCofreItem[]> {
  const params = new URLSearchParams()
  if (filtros.clientId) params.set('client_id', String(filtros.clientId))
  if (filtros.areaCode) params.set('area_code', filtros.areaCode)
  if (filtros.action) params.set('action', filtros.action)
  const data = await req(`/api/parceiros/cofre-historico?${params.toString()}`)
  return data.historico || []
}
