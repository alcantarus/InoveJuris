import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { authErrorResponse, requireAdminContext, serverCan } from '@/lib/server-auth'
import { getClientIp, rateLimit } from '@/lib/rate-limit';

export async function GET(request: Request) {
  try {
    const rl = rateLimit(`email-auth-url:${getClientIp(request)}`, 20, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    const admin = await requireAdminContext('settings');
    // Conectar e-mail grava tokens em system_settings: exige escrita.
    if (!(await serverCan(admin, 'settings.update'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
    }
    const { searchParams } = new URL(request.url);
    const provider = searchParams.get('provider');
    const redirectUri = `${new URL(request.url).origin}/api/auth/email/callback`;

    if (provider !== 'google' && provider !== 'outlook') {
      return NextResponse.json({ error: 'Provider invÃ¡lido.' }, { status: 400 });
    }

    // 9.5: state ligado Ã  sessÃ£o/tenant para reduzir CSRF no callback.
    const nonce = randomBytes(16).toString('hex');
    const state = `${nonce}:${provider}`;
    const cookieStore = await cookies();
    cookieStore.set('oauth_email_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60,
    });
    cookieStore.set('oauth_email_ctx', JSON.stringify({
      provider,
      organizationId: admin.organizationId,
      environment: admin.environment,
      userId: admin.userId,
    }), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60,
    });

    let authUrl = '';

    if (provider === 'google') {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        return NextResponse.json({ error: 'Google Client ID nÃ£o configurado.' }, { status: 500 });
      }
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'https://mail.google.com/ email profile',
        access_type: 'offline',
        prompt: 'consent',
        state,
      });
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    } else {
      const clientId = process.env.OUTLOOK_CLIENT_ID;
      if (!clientId) {
        return NextResponse.json({ error: 'Outlook Client ID nÃ£o configurado.' }, { status: 500 });
      }
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'https://outlook.office.com/SMTP.Send offline_access user.read',
        state,
      });
      authUrl = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
    }

    return NextResponse.json({ url: authUrl });
  } catch (error) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;
    console.error('[auth/email/url]', error);
    return NextResponse.json({ error: 'Falha ao iniciar OAuth.' }, { status: 500 });
  }
}
