import { NextResponse } from 'next/server'
import archiver from 'archiver'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import {
  authErrorResponse,
  requireAdminContext,
  serverCan,
  AdminContext,
} from '@/lib/server-auth'
import { logAccessAudit } from '@/lib/access-audit'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import { BACKUP_TABLES, TABLES_WITHOUT_ENVIRONMENT } from '@/lib/backup-tables'
import { createSmtpTransport, loadSmtpConfig } from '@/lib/smtp-config'
import {
  driveLogSuffix,
  loadBackupConfig,
  uploadBackupToDrive,
} from '@/lib/google-drive'
import type { DriveUploadResult } from '@/lib/google-drive'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const execFileAsync = promisify(execFile)
const BACKUP_VERSION = 3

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

function pad(n: number) { return String(n).padStart(2, '0') }

function backupFileName(format: 'dump' | 'zip', when = new Date()): string {
  const d = new Date(when.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
  const dd = pad(d.getDate()); const mm = pad(d.getMonth() + 1); const yyyy = d.getFullYear()
  const hh = pad(d.getHours()); const mi = pad(d.getMinutes())
  return `backup-${dd}-${mm}-${yyyy}-${hh}-${mi}-completo.${format}`
}

function isMissingColumn(error: any): boolean {
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  return /(does not exist|schema cache|column)/.test(message)
}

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
    if (withOrganization && organizationId) query = query.eq('organization_id', organizationId)
    const { data, error } = await query
    if (!error) return { data: data ?? [], error: null, filteredEnvironment: withEnvironment, filteredOrganization: withOrganization }
    const message = `${error.message ?? ''} ${(error as any).details ?? ''}`.toLowerCase()
    if (withOrganization && isMissingColumn(error) && message.includes('organization_id')) { withOrganization = false; continue }
    if (withEnvironment && isMissingColumn(error) && message.includes('environment')) { withEnvironment = false; continue }
    return { data: [], error: new Error(error.message || `Falha ao ler ${table}`), filteredEnvironment: withEnvironment, filteredOrganization: withOrganization }
  }
  return { data: [], error: new Error(`Nao foi possivel montar a consulta de ${table}`), filteredEnvironment: withEnvironment, filteredOrganization: withOrganization }
}

async function insertBackupLog(supabase: Supabase, row: Record<string, unknown>) {
  const { error } = await supabase.from('backup_logs').insert([row])
  if (!error) return null
  if (!isMissingColumn(error)) return error
  const legacy = { status: row.status, file_name: row.file_name, message: row.message }
  const retry = await supabase.from('backup_logs').insert([legacy])
  return retry.error ?? null
}

async function upsertBackupStatus(supabase: Supabase, environment: string, organizationId: string | null, value: Record<string, unknown>) {
  const { error } = await supabase.from('system_settings').upsert(
    { key: 'backup_status', value, environment, organization_id: organizationId, updated_at: new Date().toISOString() },
    { onConflict: 'key,environment,organization_id' }
  )
  return error ?? null
}

async function canRunPgDump(): Promise<string | null> {
  const cmd = process.platform === 'win32' ? 'where' : 'which'
  const bin = process.platform === 'win32' ? 'pg_dump' : 'pg_dump'
  try {
    const { stdout } = await execFileAsync(cmd, [bin])
    const line = stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean)
    return line || null
  } catch {
    // common Windows install path
    if (process.platform === 'win32') {
      for (const p of [
        'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
        'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
      ]) {
        try { await fs.access(p); return p } catch { /* next */ }
      }
    }
    return null
  }
}

async function generatePgDump(fileName: string, warnings: string[]): Promise<{ buffer: Buffer; sha256: string } | null> {
  const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.DIRECT_URL || process.env.POSTGRES_URL || process.env.DB_URL_POOLER
  if (!dbUrl) { warnings.push('pg_dump: DATABASE_URL/SUPABASE_DB_URL/DIRECT_URL/DB_URL_POOLER não configurada; usando fallback ZIP.'); return null }
  const pgDumpPath = await canRunPgDump()
  if (!pgDumpPath) { warnings.push('pg_dump: binário não encontrado no servidor; usando fallback ZIP. A Vercel serverless não possui pg_dump; use um worker/VPS ou o local-agent.js.'); return null }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'inovejuris-backup-'))
  const outPath = path.join(tmpDir, fileName)
  try {
    await execFileAsync(pgDumpPath, ['-Fc', '-f', outPath, dbUrl], { timeout: 10 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 })
    const buffer = await fs.readFile(outPath)
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    return { buffer, sha256 }
  } catch (e: any) {
    warnings.push(`pg_dump: falha (${e.message || 'erro'}); usando fallback ZIP.`)
    return null
  } finally {
    try { await fs.rm(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

async function generateZip(
  supabase: Supabase, environment: string, organizationId: string | null, warnings: string[]
): Promise<{ buffer: Buffer; sha256: string; manifest: any }> {
  const archive = archiver('zip', { zlib: { level: 9 } })
  const archivePromise = streamToBuffer(archive)
  const manifest = {
    version: BACKUP_VERSION,
    generated_at: new Date().toISOString(),
    environment,
    organization_id: organizationId,
    format: 'zip-json',
    tables: [] as Array<any>,
    warnings,
  }

  for (const table of BACKUP_TABLES) {
    const result = await fetchTable(supabase, table, environment, organizationId)
    if (result.error) {
      warnings.push(`${table}: ${result.error.message}`)
      archive.append(JSON.stringify({ error: result.error.message }), { name: `${table}_error.json` })
      continue
    }
    archive.append(JSON.stringify(result.data, null, 2), { name: `${table}.json` })
    manifest.tables.push({ table, rows: result.data.length, filtered_environment: result.filteredEnvironment, filtered_organization: result.filteredOrganization })
    if (!result.filteredEnvironment) warnings.push(`${table}: sem coluna environment; o conteudo pode incluir outros ambientes.`)
    if (organizationId && !result.filteredOrganization) warnings.push(`${table}: sem coluna organization_id; o conteudo pode incluir outras organizacoes.`)
  }
  archive.append(JSON.stringify(manifest, null, 2), { name: '_manifest.json' })
  archive.finalize()
  const buffer = await archivePromise
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return { buffer, sha256, manifest }
}

export async function POST(request: Request) {
  let admin: AdminContext | null = null
  try {
    const rl = rateLimit(`backup-generate:${getClientIp(request)}`, 10, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    admin = await requireAdminContext('settings')
    if (!(await serverCan(admin, 'backup.create'))) {
      return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 })
    }

    await logAccessAudit({
      action: 'BACKUP_EXPORT_GENERATE',
      resource: 'backup',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: true,
      meta: { endpoint: 'generate' },
    })

    const body = await request.json().catch(() => null)
    const sendEmail = body?.sendEmail === true
    const requestedFormat = body?.format === 'dump' ? 'dump' : 'zip'
    const appEnv = admin.environment
    const organizationId = admin.organizationId
    const supabase = createServiceRoleClient()
    const warnings: string[] = []

    // Destinos vem do body e da configuracao salva; falha no Drive nunca
    // impede o download do arquivo.
    const storedConfig = await loadBackupConfig(supabase, appEnv, organizationId)
    const bodyDestinations = Array.isArray(body?.destinations)
      ? body.destinations.filter((value: unknown): value is string => typeof value === 'string')
      : []
    const storedDestinations = Array.isArray(storedConfig?.destinations)
      ? storedConfig.destinations.filter((value: unknown): value is string => typeof value === 'string')
      : []
    const destinations = Array.from(new Set([...storedDestinations, ...bodyDestinations]))
    const wantsDrive = destinations.includes('google_drive')
    const retentionDays = Number(storedConfig?.retentionDays) > 0
      ? Number(storedConfig.retentionDays)
      : 30

    let format: 'dump' | 'zip' = requestedFormat
    let fileName = backupFileName(format)
    let buffer: Buffer
    let sha256 = ''

    if (requestedFormat === 'dump') {
      const dump = await generatePgDump(fileName, warnings)
      if (dump) {
        buffer = dump.buffer
        sha256 = dump.sha256
      } else {
        format = 'zip'
        fileName = backupFileName('zip')
        const zip = await generateZip(supabase, appEnv, organizationId, warnings)
        buffer = zip.buffer
        sha256 = zip.sha256
      }
    } else {
      const zip = await generateZip(supabase, appEnv, organizationId, warnings)
      buffer = zip.buffer
      sha256 = zip.sha256
    }

    let drive: DriveUploadResult = { uploaded: false, skipped: true }
    if (wantsDrive) {
      drive = await uploadBackupToDrive(supabase, {
        environment: appEnv,
        organizationId,
        fileName,
        buffer,
        contentType: format === 'dump' ? 'application/octet-stream' : 'application/zip',
        retentionDays,
      })
      if (drive.error) warnings.push(`google_drive: ${drive.error}`)
      if (drive.cleanup_errors?.length) {
        warnings.push(`google_drive limpeza: ${drive.cleanup_errors.join('; ')}`)
      }
    }

    const baseMessage = warnings.length
      ? `Backup gerado com ${warnings.length} aviso(s). SHA-256: ${sha256}`
      : `Backup gerado com sucesso. SHA-256: ${sha256}`
    const logMessage = `${baseMessage}${wantsDrive ? driveLogSuffix(drive) : ''}`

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
            subject: `Backup do Sistema - ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
            text: `Backup gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Ambiente: ${appEnv}. Formato: ${format}. SHA-256: ${sha256}${drive.uploaded && drive.link ? `\nGoogle Drive: ${drive.link}` : ''}`,
            attachments: [{ filename: fileName, content: buffer }],
          })
          emailSent = true
        } catch (emailError) {
          const message = emailError instanceof Error ? emailError.message : 'falha desconhecida'
          warnings.push(`email: ${message}`)
        }
      }
    }

    await supabase.from('audit_logs').insert([{
      table_name: 'backups', action: 'generate', performed_by: admin.userId, environment: appEnv,
      new_data: {
        filename: fileName, generated_at: new Date().toISOString(), email_sent: emailSent,
        warnings: warnings.length, sha256, format, size_bytes: buffer.length,
        drive: {
          uploaded: drive.uploaded, skipped: drive.skipped, file_id: drive.file_id || null,
          link: drive.link || null, error: drive.error || null, deleted_old: drive.deleted_old || 0,
        },
      },
    }]).then(({ error }) => { if (error) warnings.push('audit_logs: falha ao registrar a geracao.') })

    await insertBackupLog(supabase, {
      status: 'success', file_name: fileName,
      message: logMessage,
      environment: appEnv, organization_id: organizationId, actor_user_id: admin.userId,
    })

    await upsertBackupStatus(supabase, appEnv, organizationId, {
      last_backup_date: new Date().toISOString(), status: 'SUCCESS', error_message: null,
      file_name: fileName, email_sent: emailSent, environment: appEnv, organization_id: organizationId,
      warnings, sha256, format, size_bytes: buffer.length,
      drive_uploaded: drive.uploaded, drive_file_id: drive.file_id || null,
      drive_link: drive.link || null, drive_error: drive.error || null,
      drive_deleted_old: drive.deleted_old || 0,
    })

    const contentType = format === 'dump' ? 'application/octet-stream' : 'application/zip'
    return new NextResponse(buffer as any, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
        'x-backup-log': warnings.length ? `warnings:${warnings.length}` : 'ok',
        'x-backup-environment': appEnv,
        'x-backup-sha256': sha256,
        'x-backup-format': format,
        'x-backup-drive': drive.uploaded ? 'uploaded' : drive.skipped ? 'skipped' : 'failed',
        'x-backup-drive-link': drive.link ? encodeURIComponent(drive.link) : '',
      },
    })
  } catch (error: any) {
    const unauthorized = authErrorResponse(error)
    if (unauthorized) return unauthorized
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuracao de service role.' }, { status: 503 })
    }
    const appEnv = admin?.environment || 'production'
    const organizationId = admin?.organizationId ?? null
    const message = error?.message || 'Falha desconhecida ao gerar backup'
    try {
      const supabase = createServiceRoleClient()
      await insertBackupLog(supabase, { status: 'error', file_name: backupFileName('zip'), message, environment: appEnv, organization_id: organizationId, actor_user_id: admin?.userId ?? null })
      await upsertBackupStatus(supabase, appEnv, organizationId, { last_backup_date: new Date().toISOString(), status: 'FAILURE', error_message: message, environment: appEnv, organization_id: organizationId })
    } catch { /* ignore */ }
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
