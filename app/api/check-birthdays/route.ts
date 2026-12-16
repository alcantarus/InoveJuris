import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth';
import { safeErrorLabel } from '@/lib/safe-log'

export async function GET() {
  try {
    const ctx = await requireSessionContext();

    // Usa dashboard.read como permissão conservadora para checagem operacional.
    if (!(await serverCan(ctx, 'dashboard.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 });
    }

    const supabase = await getSupabaseServer(ctx);
    const env = ctx.environment;
    if (env !== 'production' && env !== 'test') {
      return NextResponse.json({ success: false, error: 'Ambiente da sessão inválido.' }, { status: 400 });
    }
    const today = new Date();
    const mmdd = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // Busca clientes do tenant/env com aniversário hoje (birthDate pode ser date/timestamp/string).
    let clientsQuery = supabase
      .from('clients')
      .select('id, name, "birthDate"')
      .eq('environment', env)
      .not('birthDate', 'is', null);
    if (ctx.organizationId) clientsQuery = clientsQuery.eq('organization_id', ctx.organizationId);

    const { data: clients, error: clientsError } = await clientsQuery;
    if (clientsError) throw clientsError;

    // Parceiros F1: aniversário só para papel cliente (pré-SQL, todos).
    let clientRoleIds: Set<number> | null = null;
    if (ctx.organizationId && (clients || []).length) {
      const { data: roleRows, error: rolesError } = await supabase
        .from('client_roles')
        .select('client_id')
        .eq('environment', env)
        .eq('organization_id', ctx.organizationId)
        .eq('role', 'cliente')
        .is('valid_until', null);
      if (!rolesError) clientRoleIds = new Set((roleRows || []).map((r: any) => r.client_id));
    }
    const scopedClients = clientRoleIds
      ? (clients || []).filter((c: any) => clientRoleIds!.has(c.id))
      : (clients || []);

    const birthdayClients = scopedClients.filter((c: any) => {
      const raw = c?.birthDate;
      if (!raw) return false;
      const s = String(raw);
      // suporta YYYY-MM-DD, ISO timestamp, etc.
      const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return false;
      return `${m[2]}-${m[3]}` === mmdd;
    });

    // Escopo explícito é obrigatório: nunca depender do default 'production'
    // da coluna notifications.environment.
    if (!ctx.organizationId) {
      return NextResponse.json(
        { success: false, error: 'Organização da sessão não identificada.' },
        { status: 400 }
      );
    }

    // Usuários ativos da organização para receber notificação.
    let userIds: Array<string | number> = [];
    const { data: members, error: membersError } = await supabase
      .from('user_organizations')
      .select('user_id')
      .eq('organization_id', ctx.organizationId)
      .eq('is_active', true);
    if (membersError) throw membersError;
    userIds = Array.from(new Set((members || []).map((m: any) => m.user_id).filter(Boolean)));

    let created = 0;
    for (const c of birthdayClients) {
      // Mesmo título/mensagem da rotina agendada (check_daily_birthdays):
      // evita duplicatas entre o gatilho manual e o pg_cron.
      const title = 'Aniversariante do Dia';
      const message = `Hoje é aniversário de ${c.name}. [cliente ${c.id}]`;

      for (const userId of userIds) {
        let existingQuery = supabase
          .from('notifications')
          .select('id')
          .eq('user_id', userId)
          .eq('type', 'birthday')
          .eq('title', title)
          .eq('message', message)
          .eq('environment', env)
          .limit(1);
        existingQuery = existingQuery.eq('organization_id', ctx.organizationId);

        const { data: existing, error: existingError } = await existingQuery;
        if (existingError) throw existingError;
        if (existing && existing.length > 0) continue;

        const notification: Record<string, unknown> = {
          user_id: userId,
          title,
          message,
          type: 'birthday',
          is_read: false,
          environment: env,
        };
        notification.organization_id = ctx.organizationId;

        const { error: insertError } = await supabase.from('notifications').insert([notification]);
        if (insertError) throw insertError;
        created += 1;
      }
    }

    return NextResponse.json({
      success: true,
      date: mmdd,
      birthdays: birthdayClients.length,
      recipients: userIds.length,
      created,
    });
  } catch (error) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;
    console.error('Error checking birthdays:', safeErrorLabel(error));
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}
