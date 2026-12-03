import { NextResponse } from 'next/server';
import { authErrorResponse, requireAdminContext } from '@/lib/server-auth';
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdminContext('settings');

    // `system_settings` nao tem mais SELECT para anon/authenticated. O status
    // do banco e uma leitura de servidor e usa service_role.
    const supabase = createServiceRoleClient();

    const { error: connectionError } = await supabase
      .from('system_settings')
      .select('key')
      .limit(1);

    const isConnected = !connectionError;

    const dbName = process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
      : 'Unknown';

    const { data: sizeData, error: sizeError } = await supabase.rpc('get_db_size');

    return NextResponse.json({
      name: dbName,
      size: sizeError ? 'N/A' : sizeData,
      isConnected,
      lastBackupDate: null,
    });
  } catch (error: any) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;

    if (error instanceof ServiceRoleConfigError) {
      console.error('[db/status]', error.message);
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      );
    }

    console.error('Error fetching DB status:', error);
    return NextResponse.json({ error: 'Falha ao buscar status do banco' }, { status: 500 });
  }
}
