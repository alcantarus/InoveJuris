import { NextResponse } from 'next/server';
import archiver from 'archiver';
import nodemailer from 'nodemailer';
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service';
import { authErrorResponse, requireAdminContext, AdminContext } from '@/lib/server-auth';

// Helper to convert stream to buffer
async function streamToBuffer(stream: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: any[] = [];
    stream.on('data', (chunk: any) => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

export async function POST(request: Request) {
  let admin: AdminContext | null = null;

  try {
    admin = await requireAdminContext('settings');

    const body = await request.json();
    const { sendEmail, smtpConfig } = body;
    const appEnv = admin.environment;

    // Backup precisa ler information_schema, system_settings e audit_logs.
    // Service role e obrigatoria: sem a chave a rota falha fechado em vez de
    // ler com privilegio anon e mascarar a falha de configuracao.
    const supabase = createServiceRoleClient();

    // 1. Get list of tables in public schema
    const { data: tables, error: tablesError } = await supabase
      .from('information_schema.tables')
      .select('table_name')
      .eq('table_schema', 'public');

    // Note: querying information_schema might fail with anon key if permissions are tight.
    // If so, we might need a hardcoded list or service role key.
    // Let's assume anon key has access or we use a fallback list.
    
    let tableNames: string[] = [];
    
    if (tablesError || !tables) {
      console.warn('Could not fetch tables from information_schema, using fallback list.', tablesError);
      // Fallback list of known tables
      tableNames = [
        'users', 
        'clients', 
        'sales', 
        'products', 
        'financial_records', 
        'system_settings',
        'audit_logs'
      ];
    } else {
      tableNames = tables.map((t: any) => t.table_name);
    }

    // 2. Create Archive
    const archive = archiver('zip', {
      zlib: { level: 9 } // Sets the compression level.
    });

    // Create a promise to handle the archiving process
    const archivePromise = streamToBuffer(archive);

    // 3. Fetch data and append to archive
    for (const tableName of tableNames) {
      let query = supabase.from(tableName).select('*');
      
      // Apply environment filter for all tables except 'users'
      if (tableName !== 'users') {
        // We need to check if the table has an 'environment' column first?
        // Or just assume it does based on our architecture.
        // If we try to filter by a column that doesn't exist, it might error.
        // But our architecture enforces 'environment' column on all data tables.
        // Let's try to filter. If it fails, we might catch it.
        // Ideally we should check columns, but for now let's assume standard architecture.
        query = query.eq('environment', appEnv);
      }

      const { data, error } = await query;

      if (error) {
        console.error(`Error fetching data for ${tableName}:`, error);
        // Add error log to zip?
        archive.append(JSON.stringify({ error: error.message }), { name: `${tableName}_error.json` });
      } else {
        // Format as JSON
        const jsonContent = JSON.stringify(data, null, 2);
        archive.append(jsonContent, { name: `${tableName}.json` });
        
        // Optional: Also add CSV?
        // For simplicity, just JSON as requested "JSON/CSV" (user said "JSON or CSV", JSON is easier to structure).
      }
    }

    // Finalize the archive
    archive.finalize();

    // Wait for buffer
    const zipBuffer = await archivePromise;

    // 4. Send Email if requested
    if (sendEmail && smtpConfig && smtpConfig.host) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpConfig.host,
          port: Number(smtpConfig.port) || 587,
          secure: smtpConfig.secure || false,
          auth: {
            user: smtpConfig.user,
            pass: smtpConfig.password,
          },
          tls: { rejectUnauthorized: false }
        });

        await transporter.sendMail({
          from: smtpConfig.from_email || smtpConfig.user,
          to: smtpConfig.user, // Send to self
          subject: `Backup do Sistema - ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
          text: `Segue em anexo o backup do sistema gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Ambiente: ${appEnv}`,
          attachments: [
            {
              filename: `backup_${appEnv}_${new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })}.zip`,
              content: zipBuffer
            }
          ]
        });
        console.log('Email sent successfully');
      } catch (emailError) {
        console.error('Error sending email:', emailError);
        // We don't fail the request if email fails, just log it. 
        // The user will get the download anyway.
      }
    }

    // 4.5. Registra a geracao. O cliente do Supabase devolve `error` no
    // resultado (so lanca em falha de transporte), entao cada escrita precisa
    // ser conferida explicitamente — o try/catch antigo escondia as falhas.
    const backupStatus = {
      last_backup_date: new Date().toISOString(),
      status: 'SUCCESS',
      error_message: null
    };
    const logWarnings: string[] = [];
    const fileName = `backup_${appEnv}_${new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })}.zip`;

    const { error: auditError } = await supabase.from('audit_logs').insert([{
      table_name: 'backups',
      action: 'generate',
      performed_by: admin.userId,
      environment: appEnv,
      new_data: {
        filename: fileName,
        generated_at: new Date().toISOString()
      }
    }]);
    if (auditError) {
      console.error('Erro ao registrar backup em audit_logs:', auditError.message);
      logWarnings.push('audit_logs');
    }

    // backup_logs.user_id e uuid, mas admin.userId e numerico. A coluna e
    // anulavel: deixar sem vinculo e melhor que enviar tipo incompativel.
    const { error: backupLogError } = await supabase.from('backup_logs').insert([{
      status: 'success',
      file_name: fileName,
      message: 'Backup realizado com sucesso.'
    }]);
    if (backupLogError) {
      console.error('Erro ao registrar backup em backup_logs:', backupLogError.message);
      logWarnings.push('backup_logs');
    }

    // `value` e jsonb: enviar o objeto, nao JSON.stringify — string JSON
    // quebrava `value ->> 'status'` usado pelo card "Ultimo Backup".
    const { error: updateError } = await supabase
      .from('system_settings')
      .upsert({
        key: 'backup_status',
        value: backupStatus,
        environment: appEnv,
        organization_id: admin.organizationId ?? null
      }, {
        onConflict: 'key,environment,organization_id'
      });
    if (updateError) {
      console.error('Erro ao atualizar backup_status:', updateError.message);
      logWarnings.push('backup_status');
    }

    // 5. Return the zip file
    return new NextResponse(zipBuffer as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'x-backup-log': logWarnings.length ? `warnings: ${logWarnings.join(',')}` : 'ok',
      },
    });

  } catch (error: any) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;

    if (error instanceof ServiceRoleConfigError) {
      console.error('Backup Generation Error:', error.message);
      return NextResponse.json(
        { error: 'Servidor sem configuração de service role.' },
        { status: 503 }
      );
    }

    console.error('Backup Generation Error:', error);
    
    // Log failure to backup_status in system_settings
    try {
      const appEnv = admin?.environment || 'production';
      const supabase = createServiceRoleClient();

      await supabase
        .from('system_settings')
        .upsert({
          key: 'backup_status',
          value: {
            last_backup_date: new Date().toISOString(),
            status: 'FAILURE',
            error_message: error.message || 'Falha desconhecida ao gerar backup'
          },
          environment: appEnv,
          organization_id: admin?.organizationId ?? null
        }, {
          onConflict: 'key,environment,organization_id'
        });
      console.log('Backup failure logged to system_settings');
    } catch (logError) {
      console.error('Error logging backup failure to system_settings:', logError);
    }

    return NextResponse.json(
      { error: error.message || 'Falha ao gerar backup' },
      { status: 500 }
    );
  }
}
