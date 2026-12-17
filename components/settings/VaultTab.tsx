'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import {
  BTN_PRIMARY,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_SECONDARY_SM,
  BTN_OUTLINE,
  BTN_ICON,
} from '@/lib/button-styles'
import { BtnAcao } from '@/components/BtnAcao'
import {
  FormSection,
  ModalFooter,
  SETTINGS_INPUT,
  SETTINGS_LABEL,
  SETTINGS_SECTION_ICON,
} from './SettingsForm'
import {
  decryptVaultSecret,
  decryptWithRecoveryKey,
  encryptVaultSecret,
  encryptWithRecoveryKey,
  fingerprintSecret,
  generateBackupKeyBase64,
  generateRecoveryKey,
  maskFingerprint,
  normalizeBackupKeyVault,
  type BackupKeyVault,
  type VaultKeyEntry,
} from '@/lib/backup-vault-crypto'

function fmtDate(value: string | null | undefined) {
  if (!value) return '�'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('pt-BR')
}

function fmtShort(value: string | null | undefined) {
  if (!value) return '�'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleDateString('pt-BR')
}

async function apiGet() {
  const res = await fetch('/api/backup/vault', { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao carregar cofre')
  return { vault: normalizeBackupKeyVault(data?.vault), canReveal: Boolean(data?.can_reveal) }
}
async function apiArchive(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao arquivar chave')
  return normalizeBackupKeyVault(data?.vault)
}
async function apiAudit(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault/audit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao registrar auditoria')
  return normalizeBackupKeyVault(data?.vault)
}
async function apiCustody(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault/custody', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao atualizar custódia')
  return normalizeBackupKeyVault(data?.vault)
}

function statusLabel(status: VaultKeyEntry['status']) {
  if (status === 'active') return 'Ativa'
  if (status === 'retained') return 'Retida'
  return 'Aposentada'
}
function statusClass(status: VaultKeyEntry['status']) {
  if (status === 'active') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (status === 'retained') return 'bg-amber-50 text-amber-700 border-amber-200'
  return 'bg-slate-100 text-slate-600 border-slate-200'
}

function extractKeyFromText(text: string) {
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const m = line.match(/^\s*(?:BACKUP_ENCRYPTION_KEY|backup_encryption_key)\s*=\s*(.+?)\s*$/)
    if (m) return m[1].replace(/^['"]|['"]$/g, '').trim()
  }
  const trimmed = text.trim()
  if (trimmed && !trimmed.includes('\n') && !trimmed.includes('=')) return trimmed
  return ''
}

export function VaultTab() {
  const { can } = useAuth()
  const canManage = can('settings.update') || can('backup.create')
  const canReveal = can('backup.restore') || can('settings.update')

  const [vault, setVault] = useState<BackupKeyVault | null>(null)
  const [serverCanReveal, setServerCanReveal] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const [archiveOpen, setArchiveOpen] = useState(false)
  const [revealOpen, setRevealOpen] = useState(false)
  const [custodyOpen, setCustodyOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [rotateOpen, setRotateOpen] = useState(false)
  const [selected, setSelected] = useState<VaultKeyEntry | null>(null)

  const [keyId, setKeyId] = useState('k1')
  const [secret, setSecret] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [passphrase2, setPassphrase2] = useState('')
  const [recoveryGenerated, setRecoveryGenerated] = useState('')
  const [recoveryAck, setRecoveryAck] = useState(false)
  const [holders, setHolders] = useState('')
  const [location, setLocation] = useState('')
  const [notes, setNotes] = useState('')
  const [status, setStatus] = useState<VaultKeyEntry['status']>('active')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const [revealKeyId, setRevealKeyId] = useState('')
  const [revealPass, setRevealPass] = useState('')
  const [revealReason, setRevealReason] = useState('Restore de desastre')
  const [revealed, setRevealed] = useState('')
  const [showRevealed, setShowRevealed] = useState(false)
  const [useRecovery, setUseRecovery] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiGet()
      setVault(data.vault)
      setServerCanReveal(data.canReveal)
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao carregar cofre')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const active = useMemo(() => vault?.keys.find((k) => k.status === 'active') || null, [vault])
  const retained = useMemo(() => vault?.keys.filter((k) => k.status === 'retained').length || 0, [vault])
  const pendingCustody = useMemo(() => vault?.keys.filter((k) => !k.custody.last_verified_at).length || 0, [vault])

  const openArchive = (entry?: VaultKeyEntry) => {
    setSecret(''); setPassphrase(''); setPassphrase2(''); setRecoveryGenerated(''); setRecoveryAck(false)
    if (entry) {
      setKeyId(entry.key_id); setStatus(entry.status); setHolders(entry.custody.holders.join(', ')); setLocation(entry.custody.location || ''); setNotes(entry.custody.notes || '')
    } else {
      setKeyId(active ? `k${(vault?.keys.length || 0) + 1}` : 'k1'); setStatus('active'); setHolders(''); setLocation(''); setNotes('')
    }
    setArchiveOpen(true)
  }

  const openReveal = (entry: VaultKeyEntry) => {
    setSelected(entry); setRevealKeyId(entry.key_id); setRevealPass(''); setRevealed(''); setShowRevealed(false); setUseRecovery(false); setRevealReason('Restore de desastre'); setRevealOpen(true)
  }
  const openCustody = (entry: VaultKeyEntry) => {
    setSelected(entry); setHolders(entry.custody.holders.join(', ')); setLocation(entry.custody.location || ''); setNotes(entry.custody.notes || ''); setCustodyOpen(true)
  }
  const openDetails = (entry: VaultKeyEntry) => { setSelected(entry); setDetailsOpen(true) }

  const onImportFile = async (file: File | null) => {
    if (!file) return
    const text = await file.text()
    const extracted = extractKeyFromText(text)
    if (!extracted) { toast.error('Não encontrei BACKUP_ENCRYPTION_KEY no arquivo.'); return }
    setSecret(extracted)
    toast.success('Chave importada do arquivo. Confira o fingerprint antes de arquivar.')
  }

  const doArchive = async () => {
    const cleanSecret = secret.trim()
    if (!keyId.trim()) return toast.error('Informe o key_id.')
    if (!cleanSecret) return toast.error('Informe a chave de backup.')
    if (passphrase.length < 12) return toast.error('A passphrase mestra deve ter pelo menos 12 caracteres.')
    if (passphrase !== passphrase2) return toast.error('A confirmação da passphrase não confere.')
    if (!recoveryGenerated) return toast.error('Gere a recovery key corporativa. Ela é obrigatória para recuperação do cofre.')
    if (!recoveryAck) return toast.error('Confirme que salvou a recovery key offline.')
    if (!holders.trim() || !location.trim()) return toast.error('Preencha responsáveis e local de custódia.')

    setBusy(true)
    try {
      const fingerprint = await fingerprintSecret(cleanSecret)
      const blob = await encryptVaultSecret({ secret: cleanSecret, passphrase })
      const recovery_blob = await encryptWithRecoveryKey({ secret: cleanSecret, recoveryKey: recoveryGenerated })
      const saved = await apiArchive({
        key_id: keyId.trim(), fingerprint, status, blob, recovery_blob,
        custody: { holders: holders.split(',').map((h) => h.trim()).filter(Boolean), location: location.trim(), notes: notes.trim() || undefined },
        reason: 'Chave arquivada/atualizada no cofre',
      })
      setVault(saved)
      toast.success(`Chave ${keyId} arquivada. Fingerprint ${maskFingerprint(fingerprint)}.`)
      setArchiveOpen(false)
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao arquivar chave')
    } finally { setBusy(false) }
  }

  const doReveal = async () => {
    if (!revealKeyId) return toast.error('Selecione a chave.')
    const entry = vault?.keys.find((k) => k.key_id === revealKeyId)
    if (!entry) return toast.error('Chave não encontrada.')
    if (useRecovery && !entry.recovery_blob?.ciphertext) return toast.error('Recovery blob não disponível para esta chave.')
    if (!useRecovery && !entry.blob.ciphertext) return toast.error('Sem permissão para revelar esta chave.')
    if (!revealPass) return toast.error(useRecovery ? 'Informe a recovery key.' : 'Informe a passphrase mestra.')
    if (!revealReason.trim()) return toast.error('Informe o motivo.')
    setBusy(true); setRevealed('')
    try {
      const plain = useRecovery
        ? await decryptWithRecoveryKey({ blob: entry.recovery_blob!, recoveryKey: revealPass })
        : await decryptVaultSecret({ blob: entry.blob, passphrase: revealPass })
      const fp = await fingerprintSecret(plain)
      if (entry.fingerprint && fp !== entry.fingerprint.toLowerCase()) throw new Error('Fingerprint não confere após descriptografia.')
      setRevealed(plain); setShowRevealed(false)
      setVault(await apiAudit({ action: 'reveal', key_id: entry.key_id, fingerprint: entry.fingerprint, reason: revealReason.trim(), ok: true, meta: { method: useRecovery ? 'recovery_key' : 'passphrase' } }))
      toast.success('Cofre desbloqueado. A chave ficará visível por 60 segundos.')
      window.setTimeout(() => setRevealed(''), 60000)
    } catch (error: any) {
      try { setVault(await apiAudit({ action: 'reveal_failed', key_id: entry.key_id, fingerprint: entry.fingerprint, reason: revealReason.trim(), ok: false, meta: { method: useRecovery ? 'recovery_key' : 'passphrase' } })) } catch {}
      toast.error(useRecovery ? 'Recovery key inválida ou blob ausente.' : 'Passphrase incorreta ou blob inválido.')
    } finally { setBusy(false) }
  }

  const doSaveCustody = async (verify: boolean) => {
    if (!selected) return
    if (!holders.trim() || !location.trim()) return toast.error('Preencha responsáveis e local de custódia.')
    setBusy(true)
    try {
      const saved = await apiCustody({ key_id: selected.key_id, verified: verify, custody: { holders: holders.split(',').map(h=>h.trim()).filter(Boolean), location: location.trim(), notes: notes.trim() || undefined } })
      setVault(saved)
      toast.success(verify ? `Custódia de ${selected.key_id} confirmada.` : `Custódia de ${selected.key_id} atualizada.`)
      setCustodyOpen(false)
    } catch (error: any) { toast.error(error?.message || 'Falha ao salvar custódia') } finally { setBusy(false) }
  }

  const exportReport = () => {
    const report = {
      generated_at: new Date().toISOString(),
      scope: 'backup_key_vault_metadata_only',
      warning: 'Relatório sem segredos. Não contém chaves, passphrases nem blobs.',
      keys: (vault?.keys || []).map(k => ({ key_id: k.key_id, fingerprint_masked: maskFingerprint(k.fingerprint), status: k.status, created_at: k.created_at, rotated_at: k.rotated_at, custody: k.custody, has_recovery_blob: Boolean(k.recovery_blob?.ciphertext) })),
      audit: (vault?.audit || []).slice(0, 100),
    }
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `cofre-backup-relatorio-${new Date().toISOString().slice(0,10)}.json`; a.click()
    URL.revokeObjectURL(url)
  }

  const copyRevealed = async () => { if (!revealed) return; await navigator.clipboard.writeText(revealed); toast.success('Chave copiada. Use com cuidado.') }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 sm:space-y-6">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-950 text-white p-3.5 sm:p-6 md:p-8 shadow-xl">
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-emerald-500/15 blur-2xl" />
        <div className="absolute right-24 -bottom-20 w-72 h-72 rounded-full bg-blue-500/15 blur-2xl" />
        <div className="relative flex flex-col xl:flex-row xl:items-end xl:justify-between gap-3 sm:gap-6">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/10 text-emerald-300 text-xs font-bold uppercase tracking-[.18em]">
              <ShieldCheck size={14} /> Segurança · LGPD · Custódia
            </div>
            <h1 className="mt-3 break-words text-[22px] leading-tight sm:mt-4 md:text-4xl font-black tracking-tight">Cofre de Segredos</h1>
            <p className="mt-2 text-sm text-slate-300 sm:mt-3 md:text-lg max-w-2xl">Guarde a chave do backup de forma segura para restore. O cofre cifra a chave no navegador antes de salvar � o banco nunca recebe a senha ou a chave em texto puro.</p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/10 text-slate-200">AES-256-GCM</span>
              <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/10 text-slate-200">PBKDF2-SHA256 600k</span>
              <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/10 text-slate-200">Recovery key obrigatória</span>
              <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/10 text-slate-200">Auditoria de revelação</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 [&_button]:flex-1 sm:[&_button]:flex-none">
            <button onClick={exportReport} className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}><Download size={16} /> Exportar relatório</button>
            {canManage && <button onClick={() => openArchive()} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}><KeyRound size={16} /> Arquivar chave</button>}
          </div>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Chave ativa</div>
          <div className="mt-2 flex items-end justify-between gap-2"><div className="ij-break min-w-0 text-[22px] sm:text-3xl font-black font-mono text-slate-900">{active?.key_id || '�'}</div><div className="h-8 w-8 shrink-0 rounded-xl sm:h-10 sm:w-10 bg-emerald-50 text-emerald-600 grid place-items-center"><ShieldCheck size={20} /></div></div>
          <div className="ij-break text-sm text-slate-500 mt-2">{active ? maskFingerprint(active.fingerprint) : 'Nenhuma chave arquivada'}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Keyring</div>
          <div className="mt-2 flex items-end justify-between"><div className="text-[22px] sm:text-3xl font-black text-slate-900">{vault?.keys.length || 0}</div><div className="h-8 w-8 shrink-0 rounded-xl sm:h-10 sm:w-10 bg-blue-50 text-blue-600 grid place-items-center"><KeyRound size={20} /></div></div>
          <div className="text-sm text-slate-500 mt-2">{retained} retida(s) para restores antigos</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Custódia</div>
          <div className="mt-2 flex items-end justify-between"><div className={`text-[22px] sm:text-3xl font-black ${pendingCustody ? 'text-amber-600' : 'text-emerald-600'}`}>{pendingCustody ? pendingCustody : 'OK'}</div><div className={`h-8 w-8 shrink-0 rounded-xl sm:h-10 sm:w-10 grid place-items-center ${pendingCustody ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}><Fingerprint size={20} /></div></div>
          <div className="text-sm text-slate-500 mt-2">{pendingCustody ? 'pendente(s) de conferência' : 'todas conferidas'}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Auditoria</div>
          <div className="mt-2 flex items-end justify-between"><div className="text-[22px] sm:text-3xl font-black text-slate-900">{vault?.audit.length || 0}</div><div className="h-8 w-8 shrink-0 rounded-xl sm:h-10 sm:w-10 bg-slate-100 text-slate-600 grid place-items-center"><FileKey2 size={20} /></div></div>
          <div className="text-sm text-slate-500 mt-2">eventos registrados</div>
        </div>
      </div>

      {/* Two layers + flow */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3"><span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold uppercase tracking-wide">Camada 1 · Runtime</span><span className="text-xs text-slate-400">Agente automático</span></div>
          <h3 className="font-bold text-slate-900 text-lg">O backup agendado usa o .env.local</h3>
          <p className="text-sm text-slate-500 mt-2">O agente lê <code className="ij-break bg-slate-100 px-1 rounded">BACKUP_ENCRYPTION_KEY</code> do <code className="ij-break bg-slate-100 px-1 rounded">.env.local</code> e criptografa os backups sozinho. Não pede senha.</p>
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-600 space-y-2">
            <div className="flex gap-2"><span className="font-mono text-slate-400">1.</span><span>Horário chega (00:00, 08:00...).</span></div>
            <div className="flex gap-2"><span className="font-mono text-slate-400">2.</span><span>Agente usa a chave do .env.local.</span></div>
            <div className="flex gap-2"><span className="font-mono text-slate-400">3.</span><span>Gera <code className="ij-break bg-white px-1 rounded border">.enc</code> com <code className="ij-break bg-white px-1 rounded border">key_id</code> no header.</span></div>
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3"><span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-wide">Camada 2 · Cofre</span><span className="text-xs text-emerald-700">Recuperação humana</span></div>
          <h3 className="font-bold text-slate-900 text-lg">A frase secreta revela a chave guardada</h3>
          <p className="text-sm text-slate-600 mt-2">Use quando precisar recuperar a chave (máquina nova, restore, perda do .env.local).</p>
          <div className="mt-4 rounded-xl bg-white/80 border border-emerald-100 p-4 text-sm text-slate-600 space-y-2">
            <div className="flex gap-2"><span className="font-mono text-emerald-500">1.</span><span>Você informa a frase secreta (ou recovery key).</span></div>
            <div className="flex gap-2"><span className="font-mono text-emerald-500">2.</span><span>Sistema valida por GCM (sem comparar senha salva).</span></div>
            <div className="flex gap-2"><span className="font-mono text-emerald-500">3.</span><span>Revela a chave real do backup para o restore.</span></div>
          </div>
        </div>
      </div>
      {/* Keyring */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-3.5 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="font-bold text-xl text-slate-900">Chaves arquivadas</h2>
            <p className="text-sm text-slate-500">O banco guarda só o cofre cifrado. O segredo real só aparece após desbloqueio autorizado.</p>
          </div>
          <div className="flex flex-wrap gap-2 [&_button]:flex-1 sm:[&_button]:flex-none">
            <button onClick={() => void load()} disabled={loading} className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}>{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Atualizar</button>
            {canManage && <button onClick={() => setRotateOpen(true)} className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}><RefreshCw size={14} /> Rotação guiada</button>}
            {canManage && <button onClick={() => openArchive()} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}><KeyRound size={14} /> Arquivar chave</button>}
          </div>
        </div>
        <div className="divide-y divide-slate-100 lg:hidden">
          {(vault?.keys || []).length === 0 && (
            <div className="px-3.5 sm:px-5 py-6 sm:py-12 text-center">
              <div className="text-slate-400 mb-2"><Lock size={28} className="mx-auto" /></div>
              <div className="font-semibold text-slate-700">Nenhuma chave arquivada</div>
              <div className="text-slate-500 text-sm mt-1">O agente continua usando o .env.local. Arquive uma cópia cifrada para recuperação.</div>
            </div>
          )}
          {(vault?.keys || []).map((entry) => (
            <article key={entry.key_id} className="space-y-3 px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="ij-break font-mono font-bold text-slate-900">{entry.key_id}</div>
                  <div className="text-xs text-slate-400">{fmtShort(entry.created_at)}</div>
                </div>
                <span className={`shrink-0 px-2.5 py-1 rounded-lg border text-xs font-bold ${statusClass(entry.status)}`}>{statusLabel(entry.status)}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div className="min-w-0">
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Fingerprint</dt>
                  <dd className="ij-break mt-0.5 font-mono text-slate-600">{maskFingerprint(entry.fingerprint)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Conferência</dt>
                  <dd className="mt-0.5">{entry.custody.last_verified_at ? <span className="font-semibold text-emerald-700">{fmtShort(entry.custody.last_verified_at)}</span> : <span className="font-semibold text-amber-700">Pendente</span>}</dd>
                </div>
                <div className="col-span-2 min-w-0">
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Custódia</dt>
                  <dd className="mt-0.5 break-words font-medium text-slate-800">{entry.custody.location || 'Não informada'}</dd>
                  <dd className="break-words text-slate-500">{entry.custody.holders.join(', ') || 'Sem responsáveis'}</dd>
                </div>
              </dl>
              <div className="grid grid-cols-3 gap-2 [&_button]:justify-center">
                <button onClick={() => openDetails(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Detalhes</button>
                {canReveal && serverCanReveal && <button onClick={() => openReveal(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Revelar</button>}
                {canManage && <button onClick={() => openCustody(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Custódia</button>}
              </div>
            </article>
          ))}
        </div>
        <div className="ij-table-wrap syn-scroll hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="text-left text-slate-400 border-b border-slate-100 bg-slate-50/60">
              <th className="py-3 px-5 font-semibold">Key ID</th><th className="py-3 px-5 font-semibold">Status</th><th className="py-3 px-5 font-semibold">Fingerprint</th><th className="py-3 px-5 font-semibold">Custódia</th><th className="py-3 px-5 font-semibold">Conferência</th><th className="py-3 px-5 font-semibold">Ações</th>
            </tr></thead>
            <tbody className="text-slate-700">
              {(vault?.keys || []).length === 0 && <tr><td colSpan={6} className="py-12 text-center"><div className="text-slate-400 mb-2"><Lock size={28} className="mx-auto" /></div><div className="font-semibold text-slate-700">Nenhuma chave arquivada</div><div className="text-slate-500 text-sm mt-1">O agente continua usando o .env.local. Arquive uma cópia cifrada para recuperação.</div></td></tr>}
              {(vault?.keys || []).map((entry) => (
                <tr key={entry.key_id} className="border-b border-slate-50 hover:bg-slate-50/50">
                  <td className="py-4 px-5"><div className="font-mono font-bold text-slate-900">{entry.key_id}</div><div className="text-xs text-slate-400">{fmtShort(entry.created_at)}</div></td>
                  <td className="py-4 px-5"><span className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${statusClass(entry.status)}`}>{statusLabel(entry.status)}</span></td>
                  <td className="py-4 px-5 font-mono text-slate-600">{maskFingerprint(entry.fingerprint)}</td>
                  <td className="py-4 px-5"><div className="font-medium text-slate-800">{entry.custody.location || 'Não informada'}</div><div className="text-xs text-slate-500">{entry.custody.holders.join(', ') || 'Sem responsáveis'}</div></td>
                  <td className="py-4 px-5">{entry.custody.last_verified_at ? <span className="text-emerald-700 font-semibold">{fmtShort(entry.custody.last_verified_at)}</span> : <span className="text-amber-700 font-semibold">Pendente</span>}</td>
                  <td className="py-4 px-5">
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => openDetails(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Detalhes</button>
                      {canReveal && serverCanReveal && <button onClick={() => openReveal(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Revelar</button>}
                      {canManage && <button onClick={() => openCustody(entry)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>Custódia</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recognition + audit */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 sm:p-5">
          <h3 className="font-bold text-lg text-slate-900 mb-3">Como o sistema reconhece a chave</h3>
          <div className="space-y-3 text-sm text-slate-600">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200"><div className="font-semibold text-slate-900 mb-1">Restore do backup (.enc)</div>Lê <code className="ij-break bg-white px-1 rounded border">key_id</code> no header, busca a chave no keyring e tenta AES-256-GCM. <span className="text-emerald-700 font-semibold">GCM OK = chave correta.</span> <span className="text-rose-700 font-semibold">GCM falhou = chave errada.</span></div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200"><div className="font-semibold text-slate-900 mb-1">Desbloqueio do cofre</div>Deriva KEK com PBKDF2-SHA256 da frase secreta e tenta abrir o blob AES-256-GCM. <span className="text-emerald-700 font-semibold">Abriu = frase correta.</span> <span className="text-rose-700 font-semibold">Falhou = frase errada.</span> A frase não é salva no banco.</div>
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900"><AlertTriangle size={14} className="inline mr-1" /> Sem frase secreta e sem recovery key, o blob do cofre não abre. Mas o restore ainda funciona se a chave estiver no <code className="ij-break bg-white/70 px-1 rounded">.env.local</code> do agente.</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 sm:p-5">
          <div className="flex items-center justify-between mb-3"><h3 className="font-bold text-lg text-slate-900">Auditoria recente</h3><span className="text-xs text-slate-400">últimos eventos</span></div>
          <div className="space-y-2 text-sm">
            {(vault?.audit || []).slice(0, 7).map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="min-w-0">
                  <div className="ij-break font-semibold text-slate-800">{a.action}{a.key_id ? ` · ${a.key_id}` : ''}</div>
                  <div className="break-words text-xs text-slate-500">{fmtDate(a.at)} · {a.actor_name || 'sistema'}{a.reason ? ` · ${a.reason}` : ''}</div>
                </div>
                <span className={`shrink-0 px-2 py-1 rounded-md text-xs font-bold ${a.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{a.ok ? 'OK' : 'Falha'}</span>
              </div>
            ))}
            {(vault?.audit || []).length === 0 && <div className="text-slate-500 py-4 sm:py-6 text-center">Nenhum evento ainda.</div>}
          </div>
        </div>
      </div>

      {/* Archive modal */}
      {archiveOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-8" onClick={() => setArchiveOpen(false)}>
          <div className="max-h-[calc(100dvh-1rem)] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl border border-slate-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-3.5 sm:p-5 md:p-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className={SETTINGS_SECTION_ICON}>
                  <FileKey2 size={16} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-xl font-black text-slate-900">Arquivar chave no cofre</h2>
                  <p className="mt-1 text-sm text-slate-500">A chave é cifrada no navegador antes de ir ao banco. O banco nunca recebe a chave ou a frase secreta.</p>
                </div>
              </div>
              <button onClick={() => setArchiveOpen(false)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'} aria-label="Fechar"><X size={16} /></button>
            </div>
            <div className="p-3.5 sm:p-5 md:p-6 space-y-4 sm:space-y-5">
              <FormSection title="Identificação da chave" icon={FileKey2}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={SETTINGS_LABEL}>Key ID</label>
                    <input value={keyId} onChange={(e) => setKeyId(e.target.value)} className={`${SETTINGS_INPUT} font-mono`} placeholder="k1" />
                  </div>
                  <div>
                    <label className={SETTINGS_LABEL}>Status</label>
                    <select value={status} onChange={(e) => setStatus(e.target.value as any)} className={SETTINGS_INPUT}><option value="active">Ativa (usar em novos backups)</option><option value="retained">Retida (restores antigos)</option><option value="retired">Aposentada</option></select>
                  </div>
                </div>
              </FormSection>

              <FormSection title="Chave de backup" icon={KeyRound}>
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <p className="text-xs text-slate-500">Cole a chave, importe de arquivo .env/.txt ou gere uma nova.</p>
                  <div className="flex flex-wrap gap-2">
                    <input ref={fileRef} type="file" accept=".env,.txt,.json,.key" className="hidden" onChange={(e) => void onImportFile(e.target.files?.[0] || null)} />
                    <button type="button" onClick={() => fileRef.current?.click()} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}><Upload size={13} /> Importar arquivo</button>
                    <button type="button" onClick={() => { setSecret(generateBackupKeyBase64()); toast.success('Nova chave gerada. Salve no .env.local do agente e no cofre.') }} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}><Sparkles size={13} /> Gerar nova chave</button>
                  </div>
                </div>
                <textarea rows={3} value={secret} onChange={(e) => setSecret(e.target.value)} className={`${SETTINGS_INPUT} font-mono`} placeholder="Cole BACKUP_ENCRYPTION_KEY (base64 32 bytes)" />
                <div className="text-xs text-slate-500 mt-2">Dica: ao gerar nova chave, atualize também o <code className="ij-break bg-white px-1 rounded border">.env.local</code> do agente e rode <code className="ij-break bg-white px-1 rounded border">node scripts/backup-key.js fingerprint</code>.</div>
              </FormSection>

              <FormSection title="Frase secreta" icon={Lock}>
                <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()}>
                  <div>
                    <label className={SETTINGS_LABEL} htmlFor="vault-passphrase">Frase secreta do cofre</label>
                    <input id="vault-passphrase" type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} className={SETTINGS_INPUT} placeholder="Mínimo 12 caracteres" />
                  </div>
                  <div>
                    <label className={SETTINGS_LABEL} htmlFor="vault-passphrase2">Confirmar frase secreta</label>
                    <input id="vault-passphrase2" type="password" autoComplete="new-password" value={passphrase2} onChange={(e) => setPassphrase2(e.target.value)} className={SETTINGS_INPUT} placeholder="Repita a frase secreta" />
                  </div>
                </form>
              </FormSection>

              <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div><div className="font-semibold text-slate-900 flex items-center gap-2"><ShieldCheck size={16} className="text-blue-600" /> Recovery key corporativa (obrigatória)</div><div className="text-xs text-slate-500 mt-0.5">�0 a chave reserva caso a frase secreta seja esquecida. Mostrada uma vez.</div></div>
                  <button type="button" onClick={() => { setRecoveryGenerated(generateRecoveryKey()); setRecoveryAck(false) }} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}>Gerar recovery key</button>
                </div>
                {recoveryGenerated ? (
                  <div className="rounded-xl bg-slate-950 text-slate-100 p-4">
                    <div className="text-xs text-slate-400 mb-2">Recovery key (salve offline agora)</div>
                    <div className="font-mono text-sm break-all select-all">{recoveryGenerated}</div>
                    <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-slate-300 md:min-h-0">
                      <input type="checkbox" checked={recoveryAck} onChange={(e) => setRecoveryAck(e.target.checked)} className="mt-0.5" />
                      <span>Salvei esta recovery key em local seguro offline (gerenciador de senhas/cofre físico). Entendo que ela não será exibida novamente.</span>
                    </label>
                  </div>
                ) : <div className="text-sm text-blue-900/80">Clique em �SGerar recovery key⬝ para continuar. Ela é obrigatória.</div>}
              </div>

              <FormSection title="Custódia" icon={Fingerprint}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={SETTINGS_LABEL}>Responsáveis (separados por vírgula)</label>
                    <input value={holders} onChange={(e) => setHolders(e.target.value)} className={SETTINGS_INPUT} placeholder="Marília, Alcântara" />
                  </div>
                  <div>
                    <label className={SETTINGS_LABEL}>Local de custódia</label>
                    <input value={location} onChange={(e) => setLocation(e.target.value)} className={SETTINGS_INPUT} placeholder="1Password / Cofre físico" />
                  </div>
                </div>
                <div>
                  <label className={SETTINGS_LABEL}>Observações (opcional)</label>
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} className={SETTINGS_INPUT} placeholder="Ex.: envelope lacrado, dupla custódia..." />
                </div>
              </FormSection>

              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900"><AlertTriangle size={14} className="inline mr-1" /> O banco salvará somente: blob cifrado, salt/KDF/iv/tag, key_id, fingerprint e metadados. <b>Não</b> salva frase secreta, recovery key nem chave em texto puro.</div>
            </div>
            <ModalFooter className="px-4 md:px-6">
              <button onClick={() => setArchiveOpen(false)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao slug="settings.update" onClick={() => void doArchive()} disabled={busy} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                Salvar
              </BtnAcao>
            </ModalFooter>
          </div>
        </div>
      )}
      {/* Reveal modal */}
      {revealOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-8" onClick={() => setRevealOpen(false)}>
          <form className="max-h-[calc(100dvh-1rem)] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl border border-slate-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void doReveal() }}>
            <div className="p-3.5 sm:p-5 md:p-6 border-b border-slate-100 flex items-start justify-between gap-4">
              <div><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Ação sensível · auditada</div><h2 className="text-xl sm:text-2xl font-black mt-1 text-slate-900">Revelar chave para restore</h2><p className="text-sm text-slate-500 mt-1">A chave será descriptografada no navegador. Nada é salvo em log.</p></div>
              <button type="button" onClick={() => setRevealOpen(false)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}><X size={16} className="mx-auto" /></button>
            </div>
            <div className="p-3.5 sm:p-5 md:p-6 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Key ID</div><div className="ij-break font-mono font-bold text-slate-900 mt-1">{selected.key_id}</div></div>
                <div className="block"><label className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1 block" htmlFor="reveal-motivo">Motivo</label><select id="reveal-motivo" value={revealReason} onChange={(e) => setRevealReason(e.target.value)} className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm md:min-h-0"><option>Restore de desastre</option><option>Configurar novo agente</option><option>Teste de DR</option><option>Auditoria de custódia</option></select></div>
              </div>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-slate-700 md:min-h-0"><input type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-600" checked={useRecovery} onChange={(e)=>setUseRecovery(e.target.checked)} /> Usar recovery key (em vez da frase secreta)</label>
              <div className="block"><label className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1 block" htmlFor="reveal-pass">{useRecovery ? 'Recovery key' : 'Frase secreta do cofre'}</label><input id="reveal-pass" type="password" autoComplete="off" value={revealPass} onChange={(e) => setRevealPass(e.target.value)} className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm md:min-h-0" placeholder={useRecovery ? 'Cole a recovery key' : 'Digite a frase secreta'} /></div>
              {revealed && (
                <div className="rounded-2xl bg-slate-950 text-slate-100 p-3.5 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between mb-3 gap-3"><div className="min-w-0"><div className="text-emerald-400 text-xs font-bold uppercase tracking-wide">Chave revelada</div><div className="text-slate-400 text-xs mt-1">Visível por 60 segundos · não registrada em log</div></div><div className="flex flex-wrap gap-2 [&_button]:flex-1 sm:[&_button]:flex-none"><button type="button" onClick={() => setShowRevealed(v=>!v)} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}>{showRevealed ? <EyeOff size={12}/> : <Eye size={12}/>} {showRevealed ? 'Ocultar' : 'Mostrar'}</button><button type="button" onClick={() => void copyRevealed()} className={BTN_SECONDARY_SM + ' min-h-[44px] md:min-h-0'}><Copy size={12}/> Copiar</button></div></div>
                  <div className="font-mono text-sm break-all bg-black/20 rounded-xl p-3">{showRevealed ? revealed : '⬢'.repeat(Math.min(56, Math.max(28, revealed.length)))}</div>
                  <div className="mt-3 text-xs text-slate-400">Use no <code className="text-slate-300">RESTAURAR.ps1</code> ou no <code className="text-slate-300">.env.local</code> do agente.</div>
                </div>
              )}
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900"><ShieldCheck size={14} className="inline mr-1" /> Validação criptográfica (GCM): frase/chave errada não revela nada. O evento será auditado.</div>
            </div>
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2">
              <button type="button" onClick={() => setRevealOpen(false)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>Fechar</button>
              <button type="submit" disabled={busy || !canReveal} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>{busy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Desbloquear</button>
            </div>
          </form>
        </div>
      )}

      {/* Custody modal */}
      {custodyOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-8" onClick={() => setCustodyOpen(false)}>
          <div className="max-h-[calc(100dvh-1rem)] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl border border-slate-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-3.5 sm:p-5 border-b border-slate-100 flex items-start justify-between gap-4"><div><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Custódia</div><h2 className="text-xl font-black mt-1">Editar custódia � {selected.key_id}</h2></div><button onClick={() => setCustodyOpen(false)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}><X size={16} className="mx-auto" /></button></div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              <FormSection title="Dados da custódia" icon={Fingerprint}>
                <div>
                  <label className={SETTINGS_LABEL}>Responsáveis</label>
                  <input value={holders} onChange={(e)=>setHolders(e.target.value)} className={SETTINGS_INPUT} placeholder="Marília, Alcântara" />
                </div>
                <div>
                  <label className={SETTINGS_LABEL}>Local de custódia</label>
                  <input value={location} onChange={(e)=>setLocation(e.target.value)} className={SETTINGS_INPUT} placeholder="1Password / Cofre físico" />
                </div>
                <div>
                  <label className={SETTINGS_LABEL}>Observações</label>
                  <input value={notes} onChange={(e)=>setNotes(e.target.value)} className={SETTINGS_INPUT} />
                </div>
              </FormSection>
            </div>
            <ModalFooter className="flex-wrap px-4 sm:px-5">
              <button onClick={() => setCustodyOpen(false)} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao slug="settings.update" onClick={() => void doSaveCustody(false)} disabled={busy} className={BTN_SECONDARY + ' min-h-[44px] md:min-h-0'}>
                Salvar sem confirmar
              </BtnAcao>
              <BtnAcao slug="settings.update" onClick={() => void doSaveCustody(true)} disabled={busy} className={BTN_PRIMARY_FOOTER + ' min-h-[44px] md:min-h-0'}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                Salvar
              </BtnAcao>
            </ModalFooter>
          </div>
        </div>
      )}

      {/* Details modal */}
      {detailsOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-8" onClick={() => setDetailsOpen(false)}>
          <div className="max-h-[calc(100dvh-1rem)] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl border border-slate-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-3.5 sm:p-5 border-b border-slate-100 flex items-start justify-between gap-4"><div><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Detalhes da chave</div><h2 className="text-xl font-black mt-1">Chave {selected.key_id}</h2></div><button onClick={() => setDetailsOpen(false)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}><X size={16} className="mx-auto" /></button></div>
            <div className="p-3.5 sm:p-5 space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Status</div><div className="mt-1"><span className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${statusClass(selected.status)}`}>{statusLabel(selected.status)}</span></div></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Fingerprint</div><div className="ij-break font-mono font-bold text-slate-900 mt-1">{maskFingerprint(selected.fingerprint)}</div></div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4"><div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Algoritmo</div><div className="font-bold text-slate-900 mt-1">AES-256-GCM</div></div>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 text-sm space-y-2">
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">Criada em</span><span className="min-w-0 break-words text-right font-medium">{fmtDate(selected.created_at)}</span></div>
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">Rotacionada em</span><span className="min-w-0 break-words text-right font-medium">{fmtDate(selected.rotated_at)}</span></div>
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">Recovery blob</span><span className="font-medium">{selected.recovery_blob?.ciphertext ? 'Presente' : 'Ausente'}</span></div>
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">Custódia</span><span className="min-w-0 break-words text-right font-medium">{selected.custody.location || '�'}</span></div>
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">Responsáveis</span><span className="min-w-0 break-words text-right font-medium">{selected.custody.holders.join(', ') || '�'}</span></div>
                <div className="flex justify-between gap-4"><span className="shrink-0 text-slate-500">�altima conferência</span><span className="min-w-0 break-words text-right font-medium">{fmtDate(selected.custody.last_verified_at)}</span></div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-600"><b>Uso:</b> backups <code className="ij-break bg-white px-1 rounded border">.enc</code> com <code className="ij-break bg-white px-1 rounded border">key_id={selected.key_id}</code> no header são descriptografados por esta chave (via keyring do agente ou cofre).</div>
            </div>
          </div>
        </div>
      )}

      {/* Rotation modal */}
      {rotateOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4 md:p-8" onClick={() => setRotateOpen(false)}>
          <div className="max-h-[calc(100dvh-1rem)] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl border border-slate-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-3.5 sm:p-5 border-b border-slate-100 flex items-start justify-between gap-4"><div><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Rotação guiada</div><h2 className="text-xl font-black mt-1">Rotacionar chave do backup</h2><p className="text-sm text-slate-500 mt-1">Cria nova chave ativa sem quebrar backups antigos.</p></div><button onClick={() => setRotateOpen(false)} className={BTN_ICON + ' grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto'}><X size={16} className="mx-auto" /></button></div>
            <div className="p-3.5 sm:p-5 space-y-4 text-sm">
              <div className="ij-break rounded-xl bg-slate-950 text-slate-100 p-4 font-mono">node scripts/backup-key.js rotate --id k2</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="text-xs font-bold uppercase tracking-wide text-slate-400">Depois da rotação</div><div className="mt-1 font-semibold text-slate-900">Novos backups usam k2</div><div className="text-slate-500 mt-1">Backups antigos continuam restauráveis com k1.</div></div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4"><div className="text-xs font-bold uppercase tracking-wide text-amber-700">Atenção</div><div className="mt-1 font-semibold text-amber-950">Não remova k1 do keyring</div><div className="text-amber-900/80 mt-1">Mantenha até sair da retenção/Drive/kits.</div></div>
              </div>
              <ol className="space-y-2 text-slate-600">
                <li className="flex gap-2"><span className="font-bold text-slate-400">1.</span><span>Rode o comando na máquina do agente (atualiza o <code className="ij-break bg-slate-100 px-1 rounded">.env.local</code>).</span></li>
                <li className="flex gap-2"><span className="font-bold text-slate-400">2.</span><span>Confirme o fingerprint: <code className="ij-break bg-slate-100 px-1 rounded">node scripts/backup-key.js fingerprint</code>.</span></li>
                <li className="flex gap-2"><span className="font-bold text-slate-400">3.</span><span>Clique em <b>Arquivar chave</b> e registre a nova chave k2 no cofre (com recovery key).</span></li>
                <li className="flex gap-2"><span className="font-bold text-slate-400">4.</span><span>Marque k1 como <b>Retida</b> (não aposentada enquanto houver backups antigos).</span></li>
              </ol>
              <div className="flex justify-end [&_button]:w-full sm:[&_button]:w-auto"><button onClick={() => { setRotateOpen(false); openArchive(); }} className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}>Arquivar nova chave</button></div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  )
}

