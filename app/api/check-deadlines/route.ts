import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';
import { authErrorResponse, requireSessionContext, serverCan } from '@/lib/server-auth';
import { formatDateTime } from '@/lib/utils';

export async function GET() {
  try {
    const ctx = await requireSessionContext();

    // 9.5 hardening: a checagem gera notificacoes e marca alert_sent, mas o
    // dominio e prazos. Usa prazos.read (flag canAccessPrazos em producao;
    // prazos.read na homologacao). prazos.update nao tem flag de producao
    // ate a Fase 3D, o que bloquearia todos exceto superadmin.
    if (!(await serverCan(ctx, 'prazos.read'))) {
      return NextResponse.json({ success: false, error: 'Acesso negado.' }, { status: 403 });
    }

    const supabase = await getSupabaseServer(ctx);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 9.5: escopo por tenant/env; service_role bypassa RLS.
    let deadlinesQuery = supabase
      .from('process_deadlines')
      .select('*, processes(number, client)')
      .eq('alert_sent', false)
      .lte(
        'deadline_date',
        new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      );
    if (ctx.organizationId) deadlinesQuery = deadlinesQuery.eq('organization_id', ctx.organizationId);

    const { data: deadlines, error } = await deadlinesQuery;

    if (error) throw error;

    for (const d of deadlines || []) {
      const clientName = d.processes?.client || 'Cliente não informado';
      const deadlineDate = formatDateTime(d.deadline_date);
      const notification: Record<string, unknown> = {
        title: 'Prazo Próximo',
        message: `O prazo "${d.description}" do processo ${d.processes?.number} do cliente ${clientName} vence em ${deadlineDate}.`,
        type: 'warning',
        user_id: null,
        read: false,
      };
      if (ctx.organizationId) notification.organization_id = ctx.organizationId;

      await supabase.from('notifications').insert([notification]);

      let updateQuery = supabase.from('process_deadlines').update({ alert_sent: true }).eq('id', d.id);
      if (ctx.organizationId) updateQuery = updateQuery.eq('organization_id', ctx.organizationId);
      await updateQuery;
    }

    return NextResponse.json({ success: true, count: deadlines?.length || 0 });
  } catch (error) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;
    console.error('Error checking deadlines:', error);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}