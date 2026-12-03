import { NextResponse } from 'next/server'
import archiver from 'archiver'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service'
import { BACKUP_TABLES, TABLES_WITHOUT_ENVIRONMENT } from '@/lib/backup-tables'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
const execFileAsync = promisify(execFile)

function pad(n: number) { return String(n).padStart(2, '0') }
function backupFileName(format: 'dump' | 'zip') {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
  return `backup-${pad(d.getDate())}-${pad(d.getMonth()+1)}-${d.getFullYear()}-${pad(d.getHours())}-${pad(d.getMinutes())}-completo.${format}`
}
function isMissingColumn(error: any) { return /(does not exist|schema cache|column)/.test(`${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()) }

async function fetchTable(supabase: any, table: string, environment: string, organizationId: string | null) {
  let withEnvironment = !TABLES_WITHOUT_ENVIRONMENT.has(table)
  let withOrganization = Boolean(organizationId)
  for (let attempt = 0; attempt < 3; attempt++) {
    let query = supabase.from(table).select('*')
    if (withEnvironment) query = query.eq('environment', environment)
    if (withOrganization && organizationId) query = query.eq('organization_id', organizationId)
    const { data, error } = await query
    if (!error) return { data: data ?? [], error: null }
    const msg = `${error.message ?? ''} ${(error as any).details ?? ''}`.toLowerCase()
    if (withOrganization && isMissingColumn(error) && msg.includes('organization_id')) { withOrganization = false; continue }
    if (withEnvironment && isMissingColumn(error) && msg.includes('environment')) { withEnvironment = false; continue }
    return { data: [], error }
  }
  return { data: [], error: new Error('query failed') }
}

function streamToBuffer(stream: any): Promise<Buffer> {
  return new Promise((resolve, reject) => { const chunks: any[]=[]; stream.on('data',(c:any)=>chunks.push(c)); stream.on('error',reject); stream.on('end',()=>resolve(Buffer.concat(chunks))) })
}

async function tryPgDump(fileName: string, warnings: string[]) {
  const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.DIRECT_URL || process.env.POSTGRES_URL
  if (!dbUrl) return null
  let pgDumpPath = 'pg_dump'
  try { await execFileAsync(process.platform === 'win32' ? 'where' : 'which', ['pg_dump']) } catch { return null }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ij-bkp-'))
  const outPath = path.join(tmpDir, fileName)
  try {
    await execFileAsync(pgDumpPath, ['-Fc', '-f', outPath, dbUrl], { timeout: 10 * 60 * 1000 })
    const buffer = await fs.readFile(outPath)
    return { buffer, sha256: createHash('sha256').update(buffer).digest('hex') }
  } catch (e: any) { warnings.push(`pg_dump: ${e.message}`); return null }
  finally { try { await fs.rm(tmpDir, { recursive: true, force: true }) } catch {} }
}

export async function GET(request: Request) {
  try {
    const auth = request.headers.get('authorization') || ''
    const cronSecret = process.env.CRON_SECRET
    if (cronSecret && auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const supabase = createServiceRoleClient()
    const env = 'production'
    const warnings: string[] = []
    let format: 'dump'|'zip' = 'dump'
    let fileName = backupFileName(format)
    let buffer: Buffer | null = null
    let sha256 = ''

    const dump = await tryPgDump(fileName, warnings)
    if (dump) { buffer = dump.buffer; sha256 = dump.sha256 }
    else {
      format = 'zip'; fileName = backupFileName('zip')
      const archive = archiver('zip', { zlib: { level: 9 } })
      const p = streamToBuffer(archive)
      const manifest: any = { version: 3, generated_at: new Date().toISOString(), environment: env, format: 'zip-json', tables: [], warnings }
      for (const table of BACKUP_TABLES) {
        const r = await fetchTable(supabase, table, env, null)
        if (r.error) { warnings.push(`${table}: ${r.error.message}`); continue }
        archive.append(JSON.stringify(r.data, null, 2), { name: `${table}.json` })
        manifest.tables.push({ table, rows: r.data.length })
      }
      archive.append(JSON.stringify(manifest, null, 2), { name: '_manifest.json' })
      archive.finalize()
      buffer = await p
      sha256 = createHash('sha256').update(buffer).digest('hex')
    }

    await supabase.from('backup_logs').insert([{ status: 'success', file_name: fileName, message: `Backup agendado. SHA-256: ${sha256}${warnings.length ? ` Avisos: ${warnings.length}` : ''}`, environment: env }])
    await supabase.from('system_settings').upsert({ key: 'backup_status', value: { last_backup_date: new Date().toISOString(), status: 'SUCCESS', error_message: null, file_name: fileName, environment: env, sha256, format, size_bytes: buffer.length, scheduled: true, warnings }, environment: env, organization_id: null, updated_at: new Date().toISOString() }, { onConflict: 'key,environment,organization_id' })

    return NextResponse.json({ ok: true, file_name: fileName, sha256, format, size_bytes: buffer.length, warnings })
  } catch (error: any) {
    if (error instanceof ServiceRoleConfigError) return NextResponse.json({ error: error.message }, { status: 503 })
    return NextResponse.json({ error: error.message || 'Erro no backup agendado' }, { status: 500 })
  }
}
