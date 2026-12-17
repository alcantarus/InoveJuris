import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import {
  createServiceRoleClient,
  getServiceRoleKey,
  ServiceRoleConfigError,
} from '@/lib/supabase-service'
import {
  cleanupBackupDriveRetention,
  createBackupUploadSession,
  DriveError,
  listBackupDriveFiles,
  repairDriveFolders,
  resolveBackupDriveAccess,
} from '@/lib/google-drive'
import { getClientIp, rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

/**
 * Broker do agente local de backup.
 *
 * O agente autentica com a mesma SUPABASE_SERVICE_ROLE_KEY que já usa no
 * .env.local (comparação timing-safe, nunca registrada). O servidor resolve
 * a rota GOOGLE_TENANT_BACKUP no escopo exato, garante InoveJuris/Backups e
 * devolve só URLs de sessão resumível por arquivo — refresh/access token da
 * conta do escritório nunca chegam ao agente. Listagem, reparo e retenção
 * também rodam aqui; o agente só faz PUT dos bytes direto ao Google.
 */

const NOME_BACKUP_RE =
  /^backup-(\d{2}-\d{2}-\d{4}-\d{2}-\d{2})-(completo\.(dump|sql)|globais\.sql|storage\.zip)\.enc$|^backup-(\d{2}-\d{2}-\d{4}-\d{2}-\d{2})-manifesto\.json$|^kit-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.zip$/

function autorizado(request: Request): boolean {
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  let esperado = ''
  try {
    esperado = getServiceRoleKey()
  } catch {
    return false
  }
  const a = Buffer.from(token)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

function mimeDoNome(nome: string): string {
  if (nome.endsWith('.json')) return 'application/json'
  if (nome.endsWith('.zip')) return 'application/zip'
  return 'application/octet-stream'
}

export async function POST(request: Request) {
  const rl = rateLimit(`backup-agent-drive:${getClientIp(request)}`, 120, 10 * 60 * 1000)
  if (!rl.ok) {
    return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
  }
  if (!autorizado(request)) {
    return NextResponse.json({ error: 'Agente não autorizado.' }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({} as any))
    const action = String(body?.action || '')
    const environment = body?.environment === 'test' ? 'test' : 'production'
    const organizationId =
      typeof body?.organizationId === 'string' && body.organizationId
        ? body.organizationId
        : null
    const supabase = createServiceRoleClient()
    const opcoes = { allowLegacyGlobal: true }

    if (action === 'status') {
      const access = await resolveBackupDriveAccess(
        supabase, environment, organizationId, 0, opcoes
      )
      return NextResponse.json({
        ok: true,
        route: access.route,
        environment: access.environment,
        organizationId: access.organizationId,
        email: access.email,
        folder: access.folder,
        folderId: access.folderId,
      })
    }

    if (action === 'list') {
      const access = await resolveBackupDriveAccess(
        supabase, environment, organizationId, 0, opcoes
      )
      const files = await listBackupDriveFiles(access.token, access.folderId)
      return NextResponse.json({
        ok: true,
        route: access.route,
        folder: access.folder,
        folderId: access.folderId,
        files,
      })
    }

    if (action === 'repair') {
      const result = await repairDriveFolders(
        supabase, environment, organizationId, 0, opcoes
      )
      return NextResponse.json({ ok: result.errors.length === 0, ...result })
    }

    if (action === 'retention') {
      const access = await resolveBackupDriveAccess(
        supabase, environment, organizationId, 0, opcoes
      )
      const mode = body?.mode === 'days' ? 'days' : 'gfs'
      const retentionDays = Number(body?.retentionDays)
      const result = await cleanupBackupDriveRetention(
        access.token,
        access.folderId,
        {
          mode,
          retentionDays:
            Number.isFinite(retentionDays) && retentionDays > 0
              ? Math.min(3650, Math.trunc(retentionDays))
              : 30,
        }
      )
      return NextResponse.json({ ok: true, route: access.route, ...result })
    }

    if (action === 'sessions') {
      const arquivos = Array.isArray(body?.files) ? body.files : []
      if (arquivos.length === 0 || arquivos.length > 10) {
        return NextResponse.json({ error: 'Inventário de arquivos inválido.' }, { status: 400 })
      }
      const carimbos = new Set<string>()
      for (const arquivo of arquivos) {
        const nome = String(arquivo?.name || '')
        const tamanho = Number(arquivo?.size)
        const match = nome.match(NOME_BACKUP_RE)
        if (!match || !Number.isFinite(tamanho) || tamanho <= 0) {
          return NextResponse.json(
            { error: `Arquivo fora do conjunto de backup permitido: ${nome || '(sem nome)'}` },
            { status: 400 }
          )
        }
        const carimbo = match[1] || match[3]
        if (carimbo) carimbos.add(carimbo)
      }
      if (carimbos.size > 1) {
        return NextResponse.json(
          { error: 'Conjunto de backup com carimbos divergentes.' },
          { status: 400 }
        )
      }

      // Consolida duplicatas antes de emitir sessões (best-effort, como antes).
      await repairDriveFolders(supabase, environment, organizationId, 0, opcoes)
      const access = await resolveBackupDriveAccess(
        supabase, environment, organizationId, 0, opcoes
      )
      const sessions = []
      for (const arquivo of arquivos) {
        const nome = String(arquivo.name)
        const uploadUrl = await createBackupUploadSession(access.token, {
          name: nome,
          size: Number(arquivo.size),
          mimeType: mimeDoNome(nome),
          folderId: access.folderId,
        })
        sessions.push({ name: nome, uploadUrl })
      }
      return NextResponse.json({
        ok: true,
        route: access.route,
        environment: access.environment,
        organizationId: access.organizationId,
        folder: access.folder,
        folderId: access.folderId,
        sessions,
      })
    }

    return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 })
  } catch (error: any) {
    if (error instanceof ServiceRoleConfigError) {
      return NextResponse.json({ error: 'Servidor sem configuração de service role.' }, { status: 503 })
    }
    if (error instanceof DriveError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.code === 'not_connected' ? 409 : 502 }
      )
    }
    return NextResponse.json(
      { error: error?.message || 'Falha no broker de backup do Google Drive.' },
      { status: 500 }
    )
  }
}
