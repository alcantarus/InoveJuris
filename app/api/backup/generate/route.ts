import { NextResponse } from 'next/server'
import archiver from 'archiver'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  authErrorResponse,
  requireAdminContext,
  serverCan,
  AdminContext,
} from '@/lib/server-auth'
import { BACKUP_TABLES, TABLES_WITHOUT_ENVIRONMENT } from '@/lib/backup-tables'
import { createSmtpTransport, loadSmtpConfig } from '@/lib/smtp-config'

export const dynamic = 'force-dynamic'

const BACKUP_VERSION = 2

type Supabase = ReturnType<typeof createServiceRoleClient>

type FetchTableResult = {
  data: any[]
  error: Error | null
  filteredEnvironment: boolean
  filteredOrganization: boolean
}

function streamToBuffer(stream: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: any[] = []
    stream.on('data', (chunk: any) => chunks.push(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

function stamp(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
}

function backupFileName(environment: string): string {
  return `backup_${environment}_${stamp()}.zip`
}

function isMissingColumn(error: any): boolean {
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  return /(does not exist|schema cache|column)/.test(message)
}

/**
 * Le uma tabela tentando filtrar ambiente e organizacao. Se o banco disser
 * que a coluna nao existe, refaz sem ela e informa no manifesto — em vez de
 * abortar o backup inteiro.
 */
async function fetchTable(
  supabase: Supabase,
  table: string,
  environment: string,
  organizationId: string | null
): Promise<FetchTableResult> {
  let withEnvironment = !TABLES_WITHOUT_ENVIRONMENT.has(table)
  let withOrganization = Boolean(organizationId)

  for (let attempt = 0; attempt < 3; attempt++) {
    let query = supabase.from(table).select('*')
    if (withEnvironment) query = query.eq('environment', environment)
    if (withOrganization && organizationId) {
      query = query.eq('organization_id', organizationId)
    }

    const { data, error } = await query

    if (!error) {
      return {
        data: data ?? [],
        error: null,
        filteredEnvironment: withEnvironment,
        filteredOrganization: withOrganization,
      }
    }

    const message = `${error.message ?? ''} ${(error as any).details ?? ''}`.toLowerCase()

    if (withOrganization && isMissingColumn(error) && message.includes('organization_id')) {
      withOrganization = false
      continue
    }

    if (withEnvironment && isMissingColumn(error) && message.includes('environment')) {
      withEnvironment = false
      continue
    }

    return {
      data: [],
      error: new Error(error.message || `Falha ao ler ${table}`),
      filteredEnvironment: withEnvironment,
      filteredOrganization: withOrganization,
    }
  }

  return {
    data: [],
    error: new Error(`Nao foi possivel montar a consulta de ${table}`),
    filteredEnvironment: withEnvironment,
    filteredOrganization: withOrganization,
  }
}

/**
 * `backup_logs` ganhou environment/organization_id/actor_user_id no FORWARD
 * de 01/12. Enquanto o SQL nao for aplicado, cai para as colunas antigas para
 * nao perder o registro.
 */
async function insertBackupLog(supabase: Supabase, row: Record<string, unknown>) {
  const { error } = await supabase.from('backup_logs').insert([row])
  if (!error) return null
  if (!isMissingColumn(error)) return error

  const legacy = {
    status: row.status,
    file_name: row.file_name,
    message: row.message,
  }
  const retry = await supabase.from('backup_logs').insert([legacy])
  return retry.error ?? null
}

async function upsertBackupStatus(
  supabase: Supabase,
  environment: string,
  organizationId: string | null,
  value: Record<string, unknown>
) {
  const { error } = await supabase.from('system_settings').upsert(
    {
      key: 'backup_status',
      value,
      environment,
      organization_id: organizationId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key,environment,organization_id' }
  )
  return error ?? null
}

export async function POST(request: Request) {
  let admin: AdminContext | null = null

  try {
    admin = await requireAdminContext('settings')

    if (!(await serverCan(admin, 'backup.create'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    const sendEmail = body?.sendEmail === true
    const appEnv = admin.environment
    const organizationId = admin.organizationId

    // Service role obrigatoria para ler todas as tabelas e gravar log/status.
    // O corpo da requisicao NAO fornece mais credencial SMTP.
    const supabase = createServiceRoleClient()

    const fileName = backupFileName(appEnv)
    const archive = archiver('zip', { zlib: { level: 9 } })
    const archivePromise = streamToBuffer(archive)

    const warnings: string[] = []
    const manifest = {
      version: BACKUP_VERSION,
      generated_at: new Date().toISOString(),
      environment: appEnv,
      organization_id: organizationId,
      tables: [] as Array<{
        table: string
        rows: number
        filtered_environment: boolean
        filtered_organization: boolean
      }>,
      warnings,
    }

    for (const table of BACKUP_TABLES) {
      const result = await fetchTable(supabase, table, appEnv, organizationId)

      if (result.error) {
        console.error(`[backup] Falha ao ler ${table}:`, result.error.message)
        warnings.push(`${table}: ${result.error.message}`)
        archive.append(JSON.stringify({ error: result.error.message }), {
          name: `${table}_error.json`,
        })
        continue
      }

      archive.append(JSON.stringify(result.data, null, 2), { name: `${table}.json` })

      manifest.tables.push({
        table,
        rows: result.data.length,
        filtered_environment: result.filteredEnvironment,
        filtered_organization: result.filteredOrganization,
      })

      if (!result.filteredEnvironment) {
        warnings.push(
          `${table}: sem coluna environment; o conteudo pode incluir outros ambientes.`
        )
      }
      if (organizationId && !result.filteredOrganization) {
        warnings.push(`${table}: sem coluna organization_id; o conteudo pode incluir outras organizacoes.`)
      }
    }

    archive.append(JSON.stringify(manifest, null, 2), { name: '_manifest.json' })
    archive.finalize()

    const zipBuffer = await archivePromise

    // Envio por e-mail: configuracao lida do servidor, nunca do navegador.
    let emailSent = false
    if (sendEmail) {
      const smtp = await loadSmtpConfig(supabase, appEnv, organizationId)

      if (!smtp || !smtp.host || !smtp.user || !smtp.password) {
        warnings.push('email: smtp_config incompleto; o backup nao foi enviado.')
      } else {
        try {
          const transporter = createSmtpTransport(smtp)
          await transporter.sendMail({
            from: smtp.from_email || smtp.user,
            to: smtp.user,
            subject: `Backup do Sistema - ${new Date().toLocaleDateString('pt-BR', {
              timeZone: 'America/Sao_Paulo',
            })}`,
            text: `Segue em anexo o backup gerado em ${new Date().toLocaleString('pt-BR', {
              timeZone: 'America/Sao_Paulo',
            })}. Ambiente: ${appEnv}.`,
            attachments: [{ filename: fileName, content: zipBuffer }],
          })
          emailSent = true
        } catch (emailError) {
          const message =
            emailError instanceof Error ? emailError.message : 'falha desconhecida'
          console.error('[backup] Falha ao enviar e-mail:', message)
          warnings.push(`email: ${message}`)
        }
      }
    }

    // Auditoria (best effort, nao derruba o download).
    const { error: auditError } = await supabase.from('audit_logs').insert([
      {
        table_name: 'backups',
        action: 'generate',
        performed_by: admin.userId,
        environment: appEnv,
        new_data: {
          filename: fileName,
          generated_at: new Date().toISOString(),
          email_sent: emailSent,
          warnings: warnings.length,
        },
      },
    ])
    if (auditError) {
      console.error('[backup] Falha ao registrar audit_logs:', auditError.message)
      warnings.push('audit_logs: falha ao registrar a geracao.')
    }

    const logError = await insertBackupLog(supabase, {
      status: 'success',
      file_name: fileName,
      message: warnings.length
        ? `Backup gerado com ${warnings.length} aviso(s).`
        : 'Backup gerado com sucesso.',
      environment: appEnv,
      organization_id: organizationId,
      actor_user_id: admin.userId,
    })
    if (logError) {
      console.error('[backup] Falha ao registrar backup_logs:', logError.message)
      warnings.push('backup_logs: falha ao registrar a geracao.')
    }

    const statusError = await upsertBackupStatus(supabase, appEnv, organizationId, {
      last_backup_date: new Date().toISOString(),
      status: 'SUCCESS',
      error_message: null,
      file_name: fileName,
      email_sent: emailSent,
      environment: appEnv,
      organization_id: organizationId,
      warnings,
    })
    if (statusError) {
      console.error('[backup] Falha ao atualizar backup_status:', statusError.message)
      warnings.push('backup_status: falha ao atualizar o ultimo backup.')
    }

    const headerValue = warnings.length ? `warnings:${warnings.length}` : 'ok'

    return new NextResponse(zipBuffer as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'x-backup-log': headerValue,
        'x-backup-environment': appEnv,
      },
    })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized

    if (error instanceof ServiceRoleConfigError) {
      console.error('[backup] Servico sem service role:', error.message)
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      )
    }

    console.error('[backup] Erro na geracao:', error)

    const appEnv = admin?.environment || 'production'
    const organizationId = admin?.organizationId ?? null
    const message = error?.message || 'Falha desconhecida ao gerar backup'

    try {
      const supabase = createServiceRoleClient()

      await insertBackupLog(supabase, {
        status: 'error',
        file_name: backupFileName(appEnv),
        message,
        environment: appEnv,
        organization_id: organizationId,
        actor_user_id: admin?.userId ?? null,
      })

      await upsertBackupStatus(supabase, appEnv, organizationId, {
        last_backup_date: new Date().toISOString(),
        status: 'FAILURE',
        error_message: message,
        environment: appEnv,
        organization_id: organizationId,
      })
    } catch (logError) {
      console.error('[backup] Falha ao registrar o erro:', logError)
    }

    return NextResponse.json({ error: message }, { status: 500 })
  }
}
