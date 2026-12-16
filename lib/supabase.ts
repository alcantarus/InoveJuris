import { createClient } from '@supabase/supabase-js'
import { getAppEnv } from './env'
import { getAccessToken, getSessionOrganizationId, getSessionToken, awaitSessionReady } from './session-token'
import { sanitizeBrowserSelect, stripInssPasswordFromWrite } from './parceiros/privacy'
import { createTenantGuardProxy } from './tenant-scope'

// Helper to ensure URL is valid or fallback
const getValidUrl = (url: string | undefined, fallback: string, name: string) => {
  if (url && url.trim() !== '') {
    try {
      new URL(url);
      return url;
    } catch (e) {
      console.error(`[Supabase] Variável de ambiente ${name} inválida: ${url}. Usando fallback.`);
    }
  }
  return fallback;
}

// Credenciais de producao lidas das variaveis de ambiente.
// Nenhuma chave fica fixa no codigo: a chave antiga foi desativada no Supabase.
export const defaultUrlProd = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://jhlxzqsgmudkbjkynqdl.supabase.co"
export const defaultKeyProd = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""

// We now ONLY use the Production database for both environments (Logical Isolation)
const clients = new Map<string, any>();

// Classificação de escopo environment+organization: lib/tenant-scope.ts
// (compartilhada com lib/supabase-server.ts; fail-closed sem organização).

// Token de sessão (F4b-2b / Fase A). Sem token, a requisição sai como hoje.
// Com token, o Bearer da chave publicável é substituído pelo JWT de sessão.
const sessionAwareFetch: typeof fetch = async (input, init) => {
  // Após reload o JWT é reemitido pelo bootstrap do AuthProvider. Aguardar
  // evita consultar o PostgREST como anon (a RLS devolveria vazio).
  if (typeof window !== 'undefined' && !getSessionToken() && !getAccessToken()) {
    await awaitSessionReady()
  }

  const sessionToken = typeof window === 'undefined' ? null : getSessionToken()
  const accessToken = typeof window === 'undefined' ? null : getAccessToken()

  // Links públicos (onboarding/portal do indicador) não têm sessão, mas
  // precisam enviar o token da URL. Sair cedo quando não há sessão apagava
  // esse header e fazia o PostgREST enxergar tudo como anon.
  if (!sessionToken && !accessToken) return fetch(input as any, init)

  const headers = new Headers(init?.headers)
  // O supabase-js preenche Authorization com a chave publicável ANTES de chamar
  // este fetch. Quando há token de sessão, ele deve substituir esse Bearer —
  // caso contrário a requisição chega ao PostgREST como anon.
  if (sessionToken) headers.set('Authorization', `Bearer ${sessionToken}`)

  // O header é lido por RLS para limitar o acesso ao registro dono do token.
  if (accessToken) headers.set('x-inove-access-token', accessToken)

  return fetch(input as any, { ...init, headers })
}

// O canal Realtime precisa receber o token explicitamente.
const realtimeTokens = new Map<string, string>()

const applyRealtimeToken = (url: string, client: any) => {
  if (typeof window === 'undefined') return
  const token = getSessionToken()
  if (!token || realtimeTokens.get(url) === token) return
  try {
    client.realtime?.setAuth?.(token)
    realtimeTokens.set(url, token)
  } catch {
    // Realtime indisponível não pode impedir as consultas.
  }
}

const setEnvironment = async (client: any) => {
  const env = getAppEnv(); // 'production' or 'test'
  await client.rpc('set_app_environment', { env_name: env });
};

const isPublishableKey = (key: string | null | undefined): key is string =>
  typeof key === 'string' && key.trim().startsWith('sb_publishable_')

export const getSupabaseConfig = (env: 'production' | 'test') => {
  // We ignore the 'env' parameter because we always connect to PROD database.
  // The isolation is done via the 'environment' column in the tables.
  // A configuração vem exclusivamente do ambiente de deploy (env vars) - o
  // override por localStorage foi removido em 07/12/2026.
  if (typeof window !== 'undefined') {
    // Limpa sobras de versões antigas que ainda possam existir no navegador.
    localStorage.removeItem('custom_supabase_url_production')
    localStorage.removeItem('custom_supabase_key_production')
  }
  return { url: defaultUrlProd, key: defaultKeyProd, isCustom: false }
}

// Helper to get the base client
export const getSupabase = () => {
  const config = getSupabaseConfig('production')
  
  if (!clients.has(config.url)) {
    const client = createClient(config.url, config.key, {
      global: { fetch: sessionAwareFetch },
    })
    setEnvironment(client);
    clients.set(config.url, client);
  }

  const client = clients.get(config.url)
  applyRealtimeToken(config.url, client)
  return client;
}

// Export a Proxy that intercepts queries to enforce Logical Isolation
export const supabase = new Proxy({} as any, {
  get: (target, prop) => {
    const client = getSupabase()
    const currentEnv = getAppEnv() // 'production' or 'test'

    if (prop === 'from') {
      return (table: string) =>
        // Duas guardas, nesta ordem:
        // 1. isolamento environment+organization fail-closed
        //    (lib/tenant-scope.ts): tabela tenant-scoped sem organização na
        //    sessão devolve erro legível e nenhuma requisição sai — antes a
        //    query ia só com environment (leitura cross-org silenciosa).
        //    Exceções documentadas em tenant-scope.ts (catálogo global,
        //    identidade/bootstrap, link público por token, membership).
        // 2. contenção de segredo da Fase 0 (TODAS as tabelas, inclusive as
        //    sem escopo): select reescrito sem clients.inssPassword /
        //    users.password / users.mfa_secret, e escrita em clients nunca
        //    carrega inssPassword — senha do Meu INSS só pelo Cofre auditado.
        createTenantGuardProxy(client.from(table), {
          table,
          environment: currentEnv,
          getOrganizationId: getSessionOrganizationId,
          // Páginas consultam antes de o bootstrap validar a sessão; o
          // filtro de organização é aplicado na execução, após esta espera.
          awaitReady: async () => {
            if (typeof window !== 'undefined' && !getSessionToken() && !getAccessToken()) {
              await awaitSessionReady()
            }
          },
          sanitizeSelect: (t, columns) => sanitizeBrowserSelect(t, columns as any),
          stripWriteSecrets: (t, data) =>
            t === 'clients' ? stripInssPasswordFromWrite(data) : data,
        })
    }

    // rpc() passa direto: o isolamento é responsabilidade de cada função
    // (claims do JWT + parâmetros p_environment/p_organization_id). RPC de
    // negócio nova deve validar organization+environment no banco — ver
    // diagnóstico Fase 1; não há como injetar escopo genericamente aqui.
    if (prop === 'rpc') {
      return client.rpc.bind(client)
    }
    
    const value = Reflect.get(client, prop)
    if (typeof value === 'function') {
      return value.bind(client)
    }
    return value
  }
})

// Always return true since we have hardcoded fallbacks
export const isSupabaseConfigured = true

/**
 * Robust wrapper for contract cancellation.
 * Uses the transactional DB function process_contract_cancellation.
 * The client-side fallback only runs on installations where the function
 * does not exist yet.
 */
export async function processContractCancellation(contractId: number, reason: string, userId: number | null) {
  if (!reason || !reason.trim()) {
    throw new Error('O motivo do cancelamento é obrigatório.');
  }

  // Caminho oficial: função transacional no banco
  const { data, error } = await supabase.rpc('process_contract_cancellation', {
    p_contract_id: contractId,
    p_reason: reason.trim(),
    p_user_id: userId ?? null
  });

  if (!error) {
    return data ?? { success: true };
  }

  const errorText = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
  const functionMissing =
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    errorText.includes('could not find the function');

  if (!functionMissing) {
    // Erro de negócio (ex.: parcelas recebidas) ou de banco: não mascarar
    throw new Error(error.message || 'Falha ao cancelar o contrato.');
  }

  // Banco sem a função (instalação antiga): fallback controlado
  console.warn('[processContractCancellation] RPC ausente, usando fallback local.');
  const { data: contract, error: contractFetchError } = await supabase
    .from('contracts')
    .select('observations, status')
    .eq('id', contractId)
    .single();

  if (contractFetchError) throw contractFetchError;
  if (!contract) throw new Error('Contrato não encontrado.');

  return await performFallbackCancellation(contractId, reason.trim(), userId, contract);
}

async function performFallbackCancellation(contractId: number, reason: string, userId: number | null, contract: any) {
  const normalizedStatus = (contract.status || '').toString().trim().toLowerCase();

  // Evita transições inválidas que disparam proteção no banco (ex.: quitado -> outro status)
  if (normalizedStatus === 'quitado') {
    throw new Error('Não é possível cancelar um contrato já quitado.');
  }

  const { data: insts, error: fetchError } = await supabase
    .from('installments')
    .select('id, amountPaid, status')
    .eq('contract_id', contractId);

  if (fetchError) {
    console.error('[processContractCancellation] Installments fetch error:', fetchError);
    throw fetchError;
  }

  const hasPayments = (insts || []).some((i: any) => (Number(i.amountPaid) || 0) > 0);
  if (hasPayments) {
    console.warn('[processContractCancellation] Blocked due to payments');
    throw new Error('Não é possível cancelar um contrato com parcelas recebidas. Estorne os pagamentos antes.');
  }

  const alreadyCancelled = normalizedStatus === 'cancelado' || normalizedStatus === 'cancelada';
  const oldObs = contract.observations || '';
  const updatedObs = alreadyCancelled
    ? oldObs
    : (oldObs ? `${oldObs}\n\n[CANCELAMENTO]: ${reason}` : `[CANCELAMENTO]: ${reason}`);

  const { data: updatedContracts, error: contractUpdateError } = await supabase
    .from('contracts')
    .update({
      status: 'Cancelado',
      amountReceivable: 0,
      observations: updatedObs,
      commissionValue: 0,
      commissionPaid: false,
      updated_by: userId
    })
    .eq('id', contractId)
    .select('id');

  if (contractUpdateError) throw contractUpdateError;
  if (!updatedContracts || updatedContracts.length === 0) {
    throw new Error('Nenhum contrato foi atualizado. Verifique se ele ainda existe.');
  }

  const idsToCancel = (insts || [])
    .filter((i: any) => !['quitado', 'cancelada', 'cancelado'].includes(String(i.status || '').trim().toLowerCase()))
    .map((i: any) => i.id);

  if (idsToCancel.length > 0) {
    const { data: updatedInsts, error: installmentsUpdateError } = await supabase
      .from('installments')
      .update({ status: 'Cancelada', updated_by: userId })
      .in('id', idsToCancel)
      .select('id');

    if (installmentsUpdateError) throw installmentsUpdateError;
    if (!updatedInsts || updatedInsts.length !== idsToCancel.length) {
      throw new Error('Falha ao cancelar todas as parcelas. Nenhuma alteração foi concluída.');
    }
  }

  return { success: true, installments_updated: idsToCancel.length };
}

