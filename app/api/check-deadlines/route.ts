import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth';
import { formatDateTime } from '@/lib/utils';

export async function GET() {
  try {
    const ctx = await requireSessionContext();

    // 9.5 hardening: a checagem gera notificacoes, mas o dominio e prazos.
    // Usa prazos.read (flag canAccessPrazos em producao; prazos.read na
    // homologacao). prazos.update nao tem flag de producao ate a Fase 3D,
    // o que bloquearia todos exceto superadmin.
    if (!(await serverCan(ctx, 'prazos.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 });
    }

    const supabase = await getSupabaseServer(ctx);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 9.5: escopo por tenant/env; service_role bypassa RLS.
    // A tabela process_deadlines não tem coluna alert_sent; a idempotência é
    // feita verificando notificação não lida com a mesma mensagem.
    let deadlinesQuery = supabase
      .from('process_deadlines')
      .select('*, processes(number, client)')
      .lte(
        'deadline_date',
        new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      );
    if (ctx.organizationId) deadlinesQuery = deadlinesQuery.eq('organization_id', ctx.organizationId);

    const { data: deadlines, error } = await deadlinesQuery;

    if (error) throw error;

    let created = 0;
    for (const d of deadlines || []) {
      const clientName = d.processes?.client || 'Cliente não informado';
      const deadlineDate = formatDateTime(d.deadline_date);
      const title = 'Prazo Próximo';
      const message = `O prazo "${d.description}" do processo ${d.processes?.number} do cliente ${clientName} vence em ${deadlineDate}.`;

      let existingQuery = supabase
        .from('notifications')
        .select('id')
        .eq('title', title)
        .eq('message', message)
        .eq('is_read', false)
        .limit(1);
      if (ctx.organizationId) existingQuery = existingQuery.eq('organization_id', ctx.organizationId);

      const { data: existing, error: existingError } = await existingQuery;
      if (existingError) throw existingError;
      if (existing && existing.length > 0) continue;

      const notification: Record<string, unknown> = {
        title,
        message,
        type: 'warning',
        user_id: null,
        is_read: false,
      };
      if (ctx.organizationId) notification.organization_id = ctx.organizationId;

      const { error: insertError } = await supabase.from('notifications').insert([notification]);
      if (insertError) throw insertError;
      created += 1;
    }

    return NextResponse.json({ success: true, count: deadlines?.length || 0, created });
  } catch (error) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;
    console.error('Error checking deadlines:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}