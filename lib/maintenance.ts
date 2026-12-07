import { createServiceRoleClient } from '@/lib/supabase-service'

export type MaintenanceState = { enabled: boolean; message: string }

export const MAINTENANCE_DEFAULT_MESSAGE =
  'O InoveJuris está em atualização. Voltamos em breve.'

/**
 * Estado do modo de manutenção (system_settings.maintenance_mode).
 * Lido no servidor com service_role; usado para bloquear o login de usuários
 * comuns enquanto o superadministrador trabalha.
 *
 * A leitura é escopada ao ambiente e à camada global (organization_id nulo):
 * uma configuração de tenant nunca pode ligar/desligar a manutenção da
 * plataforma inteira.
 */
export async function getMaintenanceState(
  environment: 'production' | 'test' = 'production'
): Promise<MaintenanceState> {
  try {
    const supabase = createServiceRoleClient()
    const { data } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'maintenance_mode')
      .eq('environment', environment)
      .is('organization_id', null)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    const value = (data?.value || {}) as Record<string, unknown>
    const message =
      typeof value.message === 'string' && value.message.trim()
        ? value.message.trim()
        : MAINTENANCE_DEFAULT_MESSAGE

    return { enabled: value.enabled === true, message }
  } catch {
    // Falha ao ler a configuração nunca deve bloquear o login.
    return { enabled: false, message: MAINTENANCE_DEFAULT_MESSAGE }
  }
}
