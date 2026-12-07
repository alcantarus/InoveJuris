import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service';
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serializa um valor para dentro de <script>. JSON.stringify NAO escapa
 * `</script>`, entao os caracteres perigosos viram escapes unicode.
 */
function toScriptLiteral(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  // Nonce da CSP gerada no middleware; sem ele o script inline não executa.
  const nonce = (await headers()).get('x-nonce') || '';
  const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : '';
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  const htmlError = (msg: string) =>
    new NextResponse(
      `<html><body><script${nonceAttr}>window.opener?.postMessage({ type: 'OAUTH_ERROR', error: ${toScriptLiteral(msg)} }, ${toScriptLiteral(origin)}); window.close();</script><p>${escapeHtml(msg)}</p></body></html>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );

  if (error) return htmlError(error);
  if (!code || !state) return htmlError('Missing code or state');

  try {
    const admin = await requireAdminContext('settings');
    // O callback grava (upsert) os tokens do e-mail em system_settings.
    if (!(await serverCan(admin, 'settings.update'))) {
      return htmlError('Acesso negado.');
    }
    const cookieStore = await cookies();
    const expectedState = cookieStore.get('oauth_email_state')?.value;
    const ctxRaw = cookieStore.get('oauth_email_ctx')?.value;

    // 9.5: valida state ligado à sessão/tenant para reduzir CSRF.
    if (!expectedState || !ctxRaw || state !== expectedState) {
      return htmlError('Estado OAuth inválido ou expirado.');
    }

    let oauthCtx: { provider?: string; organizationId?: string | null; environment?: string } = {};
    try { oauthCtx = JSON.parse(ctxRaw); } catch { return htmlError('Contexto OAuth inválido.'); }

    const provider = state.split(':')[1] || oauthCtx.provider;
    if (provider !== 'google' && provider !== 'outlook') return htmlError('Provider inválido.');
    if (oauthCtx.provider !== provider) return htmlError('Provider inconsistente.');

    const environment = oauthCtx.environment === 'test' ? 'test' : 'production';
    const organizationId = typeof oauthCtx.organizationId === 'string' ? oauthCtx.organizationId : null;
    if (admin.environment !== environment) return htmlError('Ambiente da sessão mudou. Tente novamente.');
    if ((admin.organizationId || null) !== (organizationId || null)) {
      return htmlError('Organização da sessão mudou. Tente novamente.');
    }

    cookieStore.delete('oauth_email_state');
    cookieStore.delete('oauth_email_ctx');

    const redirectUri = `${new URL(request.url).origin}/api/auth/email/callback`;
    let tokenData: any = {};
    let userEmail = '';

    if (provider === 'google') {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
      if (!clientId || !clientSecret) throw new Error('Google credentials missing');

      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenResponse.ok) throw new Error(`Google token error: ${await tokenResponse.text()}`);
      tokenData = await tokenResponse.json();

      const userResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userResponse.json();
      userEmail = userData.email;
    } else {
      const clientId = process.env.OUTLOOK_CLIENT_ID;
      const clientSecret = process.env.OUTLOOK_CLIENT_SECRET;
      if (!clientId || !clientSecret) throw new Error('Outlook credentials missing');

      const tokenResponse = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenResponse.ok) throw new Error(`Outlook token error: ${await tokenResponse.text()}`);
      tokenData = await tokenResponse.json();

      const userResponse = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const userData = await userResponse.json();
      userEmail = userData.mail || userData.userPrincipalName;
    }

    const supabase = createServiceRoleClient();
    const settingKey = `email_oauth_${provider}`;

    await supabase.from('system_settings').upsert({
      key: settingKey,
      value: {
        provider,
        email: userEmail,
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        expiry_date: Date.now() + (tokenData.expires_in * 1000),
        connected_at: new Date().toISOString(),
      },
      category: 'integration',
      description: `OAuth2 tokens for ${provider} email integration`,
      environment,
      organization_id: organizationId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key,environment,organization_id' });

    return new NextResponse(
      `<html><body><script${nonceAttr}>if(window.opener){window.opener.postMessage({ type: 'OAUTH_SUCCESS', provider: ${toScriptLiteral(provider)}, email: ${toScriptLiteral(userEmail)} }, ${toScriptLiteral(origin)}); window.close();} else { document.body.innerHTML='Authentication successful! You can close this window.'; }</script><p>Authentication successful. Closing...</p></body></html>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    const unauthorized = authErrorResponse(err);
    if (unauthorized) return htmlError('Sessão inválida. Faça login e tente novamente.');
    if (err instanceof ServiceRoleConfigError) return htmlError('Servidor sem configuração de service role.');
    console.error('OAuth Callback Error:', err);
    return htmlError(err?.message || 'Erro no callback OAuth.');
  }
}