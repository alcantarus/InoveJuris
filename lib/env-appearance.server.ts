import { unstable_cache } from 'next/cache'
import { createServiceRoleClient } from './supabase-service'
import {
  ENV_APPEARANCE_KEY,
  ENV_APPEARANCE_TAG,
  resolveEnvUi,
  type EnvUiConfig,
} from './env-appearance'

/**
 * Lê a configuração da aparência da homologação.
 *
 * - Sempre do ambiente `test` (nunca se aplica à produção).
 * - Sem filtro por organização: nesta base o próprio banco carimba a empresa
 *   demo em linhas gravadas como globais (organization_id nulo no payload),
 *   então a linha mais recente da chave é a fonte de verdade.
 * - Qualquer falha (banco fora, service role ausente, valor inválido) cai nos
 *   defaults: a homologação continua sinalizada, nunca quebra o layout.
 * - Cacheado por tag; a rota de gravação chama revalidateTag para o próximo
 *   request já enxergar o valor novo.
 */
async function readEnvAppearance(): Promise<EnvUiConfig> {
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', ENV_APPEARANCE_KEY)
      .eq('environment', 'test')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) {
      console.warn('[env-appearance] Falha ao ler system_settings:', error.message)
      return resolveEnvUi(null)
    }

    return resolveEnvUi(data?.value)
  } catch (error) {
    console.warn('[env-appearance] Usando padrão:', error)
    return resolveEnvUi(null)
  }
}

export const getEnvAppearance = unstable_cache(readEnvAppearance, ['env-appearance'], {
  tags: [ENV_APPEARANCE_TAG],
})
