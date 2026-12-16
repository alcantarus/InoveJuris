import { quickCreateGuardian } from '@/lib/parceiros/server'
import { handleError, json, readBody, requirePermission } from '../_shared'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST { name, document(CPF), birthDate, email?, phone? } — D2 + dedupe. */
export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('clients.create')
    const body = await readBody(request)
    const result = await quickCreateGuardian(ctx, {
      name: body.name,
      document: body.document,
      birthDate: body.birthDate,
      email: body.email ?? null,
      phone: body.phone ?? null,
      emancipationDate: body.emancipationDate ?? null,
    })
    return json({ success: true, ...result }, result.reused ? 200 : 201)
  } catch (error) {
    return handleError(error)
  }
}
