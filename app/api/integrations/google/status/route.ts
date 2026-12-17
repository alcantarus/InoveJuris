import { NextResponse } from 'next/server'
import {
  getGoogleConnectionStatus,
  googleStatusPayload,
  rotuloEventoGoogle,
  GOOGLE_TENANT_TABLE,
} from '@/lib/google/connection'
import {
  googleRouteError,
  isGoogleHistoryAdmin,
  requireGoogleContext,
} from '@/lib/google/route-guard'
import { createServiceRoleClient } from '@/lib/supabase-service'

export const dynamic = 'force-dynamic'

type EventoHistorico = {
  id: string
  label: string
  actor: string | null
  at: string | null
}

/**
 * Histórico auditado da conexão, escopado por organização+ambiente.
 * Só entra no payload para administrador do escritório/superadmin;
 * para os demais, history vai vazio e isAdmin=false.
 */
async function carregarHistorico(
  organizationId: string,
  environment: 'production' | 'test'
): Promise<EventoHistorico[]> {
  try {
    const service = createServiceRoleClient()
    const { data, error } = await service
      .from('audit_logs')
      .select('id, action, performed_by, created_at, new_data')
      .eq('table_name', GOOGLE_TENANT_TABLE)
      .eq('environment', environment)
      .eq('new_data->>organization_id', organizationId)
      .like('action', 'GOOGLE_TENANT_%')
      .order('created_at', { ascending: false })
      .limit(20)
    if (error || !Array.isArray(data)) return []
    const actorIds = Array.from(
      new Set(data.map((r: any) => Number(r.performed_by)).filter((n: number) => Number.isFinite(n) && n > 0))
    )
    const nomes = new Map<number, string>()
    if (actorIds.length) {
      const { data: usuarios } = await service.from('users').select('id, name').in('id', actorIds)
      for (const u of usuarios || []) {
        if (typeof u?.name === 'string' && u.name.trim()) nomes.set(Number(u.id), u.name.trim())
      }
    }
    return data.map((r: any, i: number) => ({
      id: String(r.id ?? i),
      label: rotuloEventoGoogle(String(r.action || ''), r.new_data || null),
      actor: nomes.get(Number(r.performed_by)) ?? null,
      at: typeof r.created_at === 'string' ? r.created_at : null,
    }))
  } catch {
    return []
  }
}

async function nomeDeUsuario(userId: number | null): Promise<string | null> {
  if (!userId) return null
  try {
    const service = createServiceRoleClient()
    const { data } = await service.from('users').select('name').eq('id', userId).maybeSingle()
    return typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : null
  } catch {
    return null
  }
}

/**
 * Status da conexão Google do escritório da sessão (organização+ambiente).
 * Só leitura do registro guardado: não renova token nem chama o Google
 * (quem prova a conexão é o POST /test). Nunca devolve token/cifrado.
 */
export async function GET() {
  try {
    const { ctx, scope, canConnect } = await requireGoogleContext('read')
    const status = await getGoogleConnectionStatus(scope)
    const isAdmin = await isGoogleHistoryAdmin(ctx, scope)
    const [history, connectedByName] = await Promise.all([
      isAdmin ? carregarHistorico(scope.organizationId, scope.environment) : Promise.resolve([]),
      nomeDeUsuario(status.connectedBy),
    ])
    return NextResponse.json(
      { ...googleStatusPayload(status), canConnect, isAdmin, connectedByName, history },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return googleRouteError(error)
  }
}
