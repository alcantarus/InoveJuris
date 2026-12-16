'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Download, FileText, Loader2, ShieldAlert, AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import {
  DocumentsApiError,
  generateDocumentFile,
  listDocumentTemplates,
  type DocumentTemplateSummary,
  type DocumentVersionSummary,
} from '@/lib/documents/api-client'
import { BTN_PRIMARY } from '@/lib/button-styles'
import { uploadStorageFile } from '@/lib/storage-client'
import { ageAt } from '@/lib/documents/representation'
import { DocumentPreviewModal, type PreviewFile } from '@/components/documents/DocumentPreviewModal'

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

interface ClientOption { id: number; name: string }
interface ProcessOption { id: number; number: string }
interface ContractOption { id: number; contractValue: number | null }

export function GenerateDocumentForm() {
  const [templates, setTemplates] = useState<DocumentTemplateSummary[]>([])
  const [versions, setVersions] = useState<DocumentVersionSummary[]>([])
  const [clients, setClients] = useState<ClientOption[]>([])
  const [processes, setProcesses] = useState<ProcessOption[]>([])
  const [contracts, setContracts] = useState<ContractOption[]>([])

  const [versionId, setVersionId] = useState('')
  const [clientId, setClientId] = useState('')
  const [processId, setProcessId] = useState('')
  const [contractId, setContractId] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [missingTags, setMissingTags] = useState<string[]>([])
  const [preview, setPreview] = useState<PreviewFile | null>(null)

  const [guardian, setGuardian] = useState<{ nome: string; cpf: string | null; relacao: string; compartilhada: boolean } | null>(null)
  const [minor, setMinor] = useState<{ idade: number | null; isMinor: boolean } | null>(null)

  useEffect(() => {
    let alive = true
    const id = Number(clientId)
    if (!id) {
      setGuardian(null)
      setMinor(null)
      return
    }

    ;(async () => {
      const [{ data: client }, { data: links }] = await Promise.all([
        supabase.from('clients').select('id, birthDate, isMinor').eq('id', id).maybeSingle(),
        supabase
          .from('v_client_guardians')
          .select('guardian_name, guardian_document, relationship_label, guardianship_type, is_primary')
          .eq('client_id', id)
          .order('is_primary', { ascending: false }),
      ])
      if (!alive) return

      const primary = (links ?? [])[0]
      setGuardian(
        primary
          ? {
              nome: String(primary.guardian_name || ''),
              cpf: primary.guardian_document ? String(primary.guardian_document) : null,
              relacao: String(primary.relationship_label || 'responsável legal'),
              compartilhada: /compartilhada/i.test(String(primary.guardianship_type || '')),
            }
          : null
      )
      setMinor(client ? { idade: ageAt(client.birthDate, new Date()), isMinor: Boolean(client.isMinor) } : null)
    })()

    return () => { alive = false }
  }, [clientId])

  useEffect(() => {
    let alive = true

    async function load() {
      try {
        const [documents, clientsRes, processesRes, contractsRes] = await Promise.all([
          listDocumentTemplates(),
          supabase.from('clients').select('id, name').order('name').limit(500),
          supabase.from('processes').select('id, number').order('number').limit(500),
          supabase
            .from('contracts')
            .select('id, contractValue')
            .order('created_at', { ascending: false })
            .limit(500),
        ])
        if (!alive) return

        setTemplates(documents.templates)
        setVersions(documents.versions.filter((version) => version.status === 'published'))
        setClients((clientsRes.data ?? []) as ClientOption[])
        setProcesses((processesRes.data ?? []) as ProcessOption[])
        setContracts((contractsRes.data ?? []) as ContractOption[])
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Falha ao carregar os dados.')
      }
    }

    load()
    return () => { alive = false }
  }, [])

  const published = useMemo(
    () =>
      versions
        .map((version) => ({
          ...version,
          template: templates.find((template) => template.id === version.template_id),
        }))
        .filter((version) => version.template),
    [versions, templates]
  )

  async function handleGenerate() {
    setError('')
    setMissingTags([])

    if (!versionId || !clientId) {
      setError('Selecione o modelo e o cliente.')
      return
    }

    setBusy(true)
    try {
      const file = await generateDocumentFile({
        templateVersionId: versionId,
        clientId: Number(clientId),
        processId: processId ? Number(processId) : null,
        contractId: contractId ? Number(contractId) : null,
      })

      setMissingTags(file.missingTags)
      setPreview({ blob: file.blob, fileName: file.fileName })

      // Destino canonico: Acervo do cliente. O download da previa e secundario.
      if (file.documentId) {
        try {
          const docx = new File([file.blob], file.fileName, {
            type: file.blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          })
          const uploaded = await uploadStorageFile('templates', docx, {
            clientId: String(clientId),
            path: file.fileName,
          })
          const attachResponse = await fetch(`/api/documents/${file.documentId}/attach`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ storagePath: uploaded.path }),
          })
          if (!attachResponse.ok) {
            setError('Documento gerado, mas nao foi possivel salvar no Acervo. Use a previa para baixar e tente novamente.')
          }
        } catch {
          setError('Documento gerado, mas nao foi possivel salvar no Acervo. Use a previa para baixar e tente novamente.')
        }
      }
    } catch (err) {
      setError(
        err instanceof DocumentsApiError
          ? err.message
          : 'Falha ao gerar o documento.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm">
          <FileText size={18} />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Geracao</p>
          <h2 className="text-lg font-bold text-slate-900">Gerar documento</h2>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className={LABEL}>Modelo publicado</label>
          <select className={INPUT} value={versionId} onChange={(event) => setVersionId(event.target.value)}>
            <option value="">Selecione o modelo...</option>
            {published.map((version) => (
              <option key={version.id} value={version.id}>
                {version.template?.name} · v{version.version}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Cliente principal</label>
          <select className={INPUT} value={clientId} onChange={(event) => setClientId(event.target.value)}>
            <option value="">Selecione o cliente...</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Processo (opcional)</label>
          <select className={INPUT} value={processId} onChange={(event) => setProcessId(event.target.value)}>
            <option value="">Nenhum</option>
            {processes.map((process) => (
              <option key={process.id} value={process.id}>{process.number}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={LABEL}>Contrato (opcional)</label>
          <select className={INPUT} value={contractId} onChange={(event) => setContractId(event.target.value)}>
            <option value="">Nenhum</option>
            {contracts.map((contract) => (
              <option key={contract.id} value={contract.id}>CT-{contract.id}</option>
            ))}
          </select>
        </div>

        {(guardian || (minor && (minor.isMinor || (minor.idade !== null && minor.idade < 18)))) && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 md:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Responsável legal</span>
              {minor?.idade !== null && minor?.idade !== undefined && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{minor.idade} anos</span>
              )}
              {guardian?.compartilhada && (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">guarda compartilhada</span>
              )}
            </div>
            {guardian ? (
              <p className="mt-1 text-sm text-slate-700">
                <strong>{guardian.nome}</strong> · {guardian.relacao}
                {guardian.cpf ? ` · CPF ${guardian.cpf}` : ' · CPF não informado'}
              </p>
            ) : (
              <p className="mt-1 flex items-center gap-2 text-sm text-amber-700">
                <AlertTriangle size={14} /> Cliente menor sem responsável vinculado. A geração será bloqueada.
              </p>
            )}
            {guardian && !guardian.cpf && (
              <p className="mt-1 flex items-center gap-2 text-xs text-amber-700">
                <AlertTriangle size={13} /> Complete o CPF do responsável no cadastro antes de gerar.
              </p>
            )}
          </div>
        )}

        <div className="flex items-end">
          <button type="button" onClick={handleGenerate} disabled={busy} className={BTN_PRIMARY + ' w-full'}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {busy ? 'Gerando...' : 'Gerar e baixar'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {missingTags.length > 0 && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Documento gerado, mas sem valor para: <strong>{missingTags.join(', ')}</strong>. Confira o cadastro antes de assinar.
          </span>
        </div>
      )}

      <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}
