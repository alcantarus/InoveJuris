import { createParceiro, listParceiros } from '@/lib/parceiros/server'
import { isPartnerRole, type PartnerRole } from '@/lib/parceiros/roles'
import { handleError, json, readBody, requirePermission } from './_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/parceiros?roles=cliente,responsavel&search=&limit=&offset= */
export async function GET(request: Request) {
  try {
    const ctx = await requirePermission('clients.read')
    const url = new URL(request.url)
    const roles = (url.searchParams.get('roles') || '')
      .split(',').map(r => r.trim()).filter(isPartnerRole) as PartnerRole[]
    const result = await listParceiros(ctx, {
      roles: roles.length ? roles : undefined,
      search: url.searchParams.get('search') || undefined,
      limit: Number(url.searchParams.get('limit') || 100),
      offset: Number(url.searchParams.get('offset') || 0),
    })
    return json({ success: true, ...result })
  } catch (error) {
    return handleError(error)
  }
}

/** POST /api/parceiros — cria pessoa com papéis (dedupe por documento). */
export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('clients.create')
    const body = await readBody(request)
    const result = await createParceiro(ctx, {
      name: body.name,
      document: body.document ?? null,
      documentType: body.documentType ?? null,
      type: body.type ?? null,
      email: body.email ?? null,
      phone: body.phone ?? null,
      birthDate: body.birthDate ?? null,
      roles: Array.isArray(body.roles) ? body.roles : [],
      source: body.source || 'cadastro',
      indicator: body.indicator,
      supplier: body.supplier,
    })
    return json({ success: true, ...result }, result.reused ? 200 : 201)
  } catch (error) {
    return handleError(error)
  }
}
