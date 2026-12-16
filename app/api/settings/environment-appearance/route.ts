import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { logAccessAudit } from '@/lib/access-audit'
import {
  authErrorResponse,
  requireSuperadminContext,
} from '@/lib/server-auth'
import {
  createServiceRoleClient,
  ServiceRoleConfigError,
} from '@/lib/supabase-service'
import {
  ENV_APPEARANCE_KEY,
  ENV_APPEARANCE_TAG,
  activeEnvUiLayers,
  resolveEnvUi,
} from '@/lib/env-appearance'

export const dynamic = 'force-dynamic'

/**
 * Grava a aparência da homologação.
 *
 * - Exige superadministrador (requireSuperadminContext).
 * - Grava SEMPRE na linha global do ambiente `test`, independentemente do
 *   ambiente em que o admin está logado: a configuração nunca afeta produção.
 * - O corpo passa por resolveEnvUi: só booleanos de camadas conhecidas são
 *   aceitos e o núcleo (faixa + selo) é religado.
 */
export async function POST(request: Request) {
  try {
    const admin = await requireSuperadminContext()

    const parsed: unknown = await request.json().catch(() => null)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Configuração inválida.' }, { status: 400 })
    }

    const value = resolveEnvUi(parsed)
    const supabase = createServiceRoleClient()

    const { data, error } = await supabase
      .from('system_settings')
      .upsert(
        {
          key: ENV_APPEARANCE_KEY,
          value,
          environment: 'test',
          organization_id: null,
          updated_at: new Date().toISOString(),
          updated_by: admin.userId,
        },
        { onConflict: 'key,environment,organization_id' }
      )
      .select('key, environment, updated_at')
      .single()

    if (error) {
      console.error('[environment-appearance] Falha ao gravar:', error)
      return NextResponse.json(
        { error: 'Não foi possível salvar a configuração.' },
        { status: 500 }
      )
    }

    // O layout lê a configuração com unstable_cache/tag: invalida para o
    // próximo request já renderizar com o valor novo.
    revalidateTag(ENV_APPEARANCE_TAG, 'max')

    await logAccessAudit({
      action: 'SETTINGS_UPDATE',
      resource: 'system_settings',
      resourceId: ENV_APPEARANCE_KEY,
      actorId: admin.userId,
      environment: 'test',
      organizationId: null,
      ok: true,
      meta: { key: ENV_APPEARANCE_KEY, layers: activeEnvUiLayers(value) },
    })

    return NextResponse.json({ ok: true, setting: data, value })
  } catch (error: unknown) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      console.error('[environment-appearance]', error.message)
      return NextResponse.json(
        { error: 'Servidor sem configuração de escrita.' },
        { status: 500 }
      )
    }

    console.error('[environment-appearance] Erro:', error)
    return NextResponse.json(
      { error: 'Falha ao salvar configuração.' },
      { status: 500 }
    )
  }
}
