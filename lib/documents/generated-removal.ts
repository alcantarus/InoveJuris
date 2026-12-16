// Excluir documento gerado: só prévia/erro (nunca emitido). Documento
// gerado de verdade é registro jurídico — histórico e Acervo preservados,
// igual ao arquivar de modelo. Permissão: documents.delete (rota).
import { createServiceRoleClient } from '@/lib/supabase-service'
import { logAccessAudit } from '@/lib/access-audit'
import type { SessionContext } from '@/lib/server-auth'
import { DocumentTemplateError } from './types'
import { UUID_RE, type TemplateVersionDeps } from './template-versions'

const DELETABLE_STATUSES = new Set(['preview', 'error'])

export async function deleteGeneratedDocument(
  ctx: SessionContext,
  documentId: string,
  deps: TemplateVersionDeps = {}
): Promise<{ id: string; status: string; message: string }> {
  if (!ctx.organizationId) {
    throw new DocumentTemplateError('Sessão sem organização ativa.', [
      { level: 'error', code: 'ORG_REQUIRED', message: 'Sessão sem organização ativa.' },
    ])
  }
  if (!UUID_RE.test(documentId)) {
    throw new DocumentTemplateError('Documento não encontrado.', [
      { level: 'error', code: 'DOCUMENT_NOT_FOUND', message: 'Documento não encontrado.' },
    ])
  }
  const admin = deps.admin ?? createServiceRoleClient()
  const { data: document, error } = await admin
    .from('generated_documents')
    .select('id, status')
    .eq('id', documentId)
    .eq('organization_id', ctx.organizationId)
    .eq('environment', ctx.environment)
    .maybeSingle()
  if (error || !document) {
    throw new DocumentTemplateError('Documento não encontrado nesta organização/ambiente.', [
      { level: 'error', code: 'DOCUMENT_NOT_FOUND', message: 'Documento não encontrado.' },
    ])
  }
  const status = String(document.status ?? '')
  if (!DELETABLE_STATUSES.has(status)) {
    const message =
      'Documento já gerado não pode ser apagado: ele é registro do histórico e do Acervo. ' +
      'Só prévia ou documento com erro pode ser excluído.'
    throw new DocumentTemplateError(message, [
      { level: 'error', code: 'DOCUMENT_IMMUTABLE', message },
    ])
  }
  const { data: deleted, error: deleteError } = await admin
    .from('generated_documents')
    .delete()
    .eq('id', documentId)
    .eq('organization_id', ctx.organizationId)
    .eq('environment', ctx.environment)
    .eq('status', status)
    .select('id')
  if (deleteError || !deleted || deleted.length !== 1) {
    const message = 'O documento não foi excluído (nenhuma linha removida). Confira organização e ambiente.'
    throw new DocumentTemplateError(message, [
      { level: 'error', code: 'DOCUMENT_DELETE_FAILED', message },
    ])
  }
  await logAccessAudit({
    action: 'GENERATED_DOCUMENT_DELETE',
    resource: 'generated_documents',
    resourceId: documentId,
    actorId: ctx.userId,
    environment: ctx.environment,
    organizationId: ctx.organizationId,
    ok: true,
    meta: { status },
  })
  return { id: documentId, status, message: 'Prévia/documento com erro excluído.' }
}
