import { createServiceRoleClient } from '@/lib/supabase-service'

type AccessAuditInput = {
  action: string
  resource: string
  resourceId?: string | null
  actorId?: string | number | null
  environment?: string | null
  organizationId?: string | null
  ok: boolean
  meta?: Record<string, unknown>
}

/**
 * Best-effort: registra trilha de acesso/ação sensível sem bloquear a operação.
 * Não inclua segredos, tokens, payloads ou conteúdo de documentos em meta.
 */
export async function logAccessAudit(input: AccessAuditInput): Promise<void> {
  try {
    const supabase = createServiceRoleClient()
    await supabase.from('audit_logs').insert({
      table_name: input.resource,
      record_id: input.resourceId ?? null,
      action: input.action,
      old_data: null,
      new_data: {
        ok: input.ok,
        organization_id: input.organizationId ?? null,
        ...(input.meta || {}),
      },
      changed_fields: null,
      performed_by: input.actorId ?? null,
      environment: input.environment || 'production',
    })
  } catch {
    // não bloqueia fluxo principal
  }
}
