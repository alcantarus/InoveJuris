'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  decryptVaultSecret,
  decryptWithRecoveryKey,
  encryptVaultSecret,
  encryptWithRecoveryKey,
  fingerprintSecret,
  generateRecoveryKey,
  maskFingerprint,
  normalizeBackupKeyVault,
  type BackupKeyVault,
  type VaultKeyEntry,
} from '@/lib/backup-vault-crypto'

type Props = {
  canManage: boolean
  canReveal: boolean
}

function fmtDate(value: string | null | undefined) {
  if (!value) return '�'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('pt-BR')
}

async function apiGet() {
  const res = await fetch('/api/backup/vault', { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao carregar cofre')
  return normalizeBackupKeyVault(data?.vault)
}

async function apiArchive(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao arquivar chave')
  return normalizeBackupKeyVault(data?.vault)
}

async function apiAudit(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao registrar auditoria')
  return normalizeBackupKeyVault(data?.vault)
}

async function apiCustody(payload: Record<string, unknown>) {
  const res = await fetch('/api/backup/vault/custody', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Falha ao atualizar custódia')
  return normalizeBackupKeyVault(data?.vault)
}

export function BackupVaultPanel({ canManage, canReveal }: Props) {
  const [vault, setVault] = useState<BackupKeyVault | null>(null)
  const [loading, setLoading] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [revealOpen, setRevealOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const [keyId, setKeyId] = useState('k1')
  const [secret, setSecret] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [passphrase2, setPassphrase2] = useState('')
  const [recoveryKey, setRecoveryKey] = useState('')
  const [recoveryGenerated, setRecoveryGenerated] = useState('')
  const [recoveryAck, setRecoveryAck] = useState(false)
  const [holders, setHolders] = useState('')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState<VaultKeyEntry['status']>('active')

  const [revealKeyId, setRevealKeyId] = useState('')
  const [revealPass, setRevealPass] = useState('')
  const [revealReason, setRevealReason] = useState('Restore de desastre')
  const [revealed, setRevealed] = useState('')
  const [showRevealed, setShowRevealed] = useState(false)
  const [useRecovery, setUseRecovery] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setVault(await apiGet())
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao carregar cofre')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const active = useMemo(() => vault?.keys.find((k) => k.status === 'active') || null, [vault])
  const retained = useMemo(() => vault?.keys.filter((k) => k.status === 'retained').length || 0, [vault])

  const resetArchive = () => {
    setSecret('')
    setPassphrase('')
    setPassphrase2('')
    setRecoveryKey('')
    setRecoveryGenerated('')
    setRecoveryAck(false)
  }

  const openArchive = (entry?: VaultKeyEntry) => {
    resetArchive()
    if (entry) {
      setKeyId(entry.key_id)
      setStatus(entry.status)
      setHolders(entry.custody.holders.join(', '))
      setLocation(entry.custody.location || '')
    } else {
      const next = active ? `k${(vault?.keys.length || 0) + 1}` : 'k1'
      setKeyId(next)
      setStatus('active')
      setHolders('')
      setLocation('')
    }
    setArchiveOpen(true)
  }

  const doArchive = async () => {
    const cleanSecret = secret.trim()
    if (!keyId.trim()) return toast.error('Informe o key_id.')
    if (!cleanSecret) return toast.error('Cole a chave BACKUP_ENCRYPTION_KEY.')
    if (passphrase.length < 12) return toast.error('Passphrase mestra deve ter pelo menos 12 caracteres.')
    if (passphrase !== passphrase2) return toast.error('Confirmação da passphrase não confere.')
    if (recoveryGenerated && !recoveryAck) return toast.error('Confirme que salvou a recovery key offline.')

    setBusy(true)
    try {
      const fingerprint = await fingerprintSecret(cleanSecret)
      const blob = await encryptVaultSecret({ secret: cleanSecret, passphrase })
      let recovery_blob = null
      const finalRecovery = recoveryGenerated || recoveryKey.trim()
      if (finalRecovery) {
        recovery_blob = await encryptWithRecoveryKey({ secret: cleanSecret, recoveryKey: finalRecovery })
      }
      const saved = await apiArchive({
        key_id: keyId.trim(),
        fingerprint,
        status,
        blob,
        recovery_blob,
        custody: {
          holders: holders.split(',').map((h) => h.trim()).filter(Boolean),
          location: location.trim(),
        },
        reason: 'Chave arquivada/atualizada no cofre',
      })
      setVault(saved)
      toast.success(`Chave ${keyId} arquivada no cofre (fingerprint ${maskFingerprint(fingerprint)}).`)
      setArchiveOpen(false)
      resetArchive()
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao arquivar chave')
    } finally {
      setBusy(false)
    }
  }

  const doReveal = async () => {
    if (!revealKeyId) return toast.error('Selecione a chave.')
    const entry = vault?.keys.find((k) => k.key_id === revealKeyId)
    if (!entry) return toast.error('Chave n�o encontrada.')
    if (useRecovery && !entry.recovery_blob?.ciphertext) return toast.error('Recovery blob n�o dispon�vel para esta chave.')
    if (!useRecovery && !entry.blob.ciphertext) return toast.error('Voc� n�o tem permiss�o para revelar esta chave.')
    if (!useRecovery && !revealPass) return toast.error('Informe a passphrase mestra.')
    if (useRecovery && !revealPass) return toast.error('Informe a recovery key.')
    if (!revealReason.trim()) return toast.error('Informe o motivo.')

    setBusy(true)
    setRevealed('')
    try {
      const plain = useRecovery
        ? await decryptWithRecoveryKey({ blob: entry.recovery_blob!, recoveryKey: revealPass })
        : await decryptVaultSecret({ blob: entry.blob, passphrase: revealPass })
      const fp = await fingerprintSecret(plain)
      if (entry.fingerprint && fp !== entry.fingerprint.toLowerCase()) {
        throw new Error('Fingerprint não confere após descriptografia.')
      }
      setRevealed(plain)
      setShowRevealed(false)
      const saved = await apiAudit({
        action: 'reveal',
        key_id: entry.key_id,
        fingerprint: entry.fingerprint,
        reason: revealReason.trim(),
        ok: true,
        meta: { method: useRecovery ? 'recovery_key' : 'passphrase' },
      })
      setVault(saved)
      toast.success('Cofre desbloqueado. A chave está visível por tempo limitado.')
      window.setTimeout(() => setRevealed(''), 60000)
    } catch (error: any) {
      try {
        const saved = await apiAudit({
          action: 'reveal_failed',
          key_id: entry.key_id,
          fingerprint: entry.fingerprint,
          reason: revealReason.trim(),
          ok: false,
          meta: { method: useRecovery ? 'recovery_key' : 'passphrase' },
        })
        setVault(saved)
      } catch {}
      toast.error(useRecovery ? 'Recovery key inválida ou blob ausente.' : 'Passphrase incorreta ou blob inválido.')
    } finally {
      setBusy(false)
    }
  }

  const verifyCustody = async (entry: VaultKeyEntry) => {
    if (!canManage) return
    setBusy(true)
    try {
      const saved = await apiCustody({
        key_id: entry.key_id,
        verified: true,
        custody: entry.custody,
      })
      setVault(saved)
      toast.success(`Custódia de ${entry.key_id} confirmada.`)
    } catch (error: any) {
      toast.error(error?.message || 'Falha ao confirmar custódia')
    } finally {
      setBusy(false)
    }
  }

  const copyRevealed = async () => {
    if (!revealed) return
    await navigator.clipboard.writeText(revealed)
    toast.success('Chave copiada. Use com cuidado e evite canais inseguros.')
  }

  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold uppercase tracking-wide">Camada 1 · Runtime</span>
          </div>
          <h3 className="font-bold text-slate-900">Agente usa .env.local</h3>
          <p className="text-sm text-slate-500 mt-1">Backups agendados continuam usando <code className="bg-slate-100 px-1 rounded">BACKUP_ENCRYPTION_KEY</code> do <code className="bg-slate-100 px-1 rounded">.env.local</code>. O cofre não substitui esse runtime.</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold uppercase tracking-wide">Camada 2 · Cofre</span>
          </div>
          <h3 className="font-bold text-emerald-950">Cópia cifrada para recuperação</h3>
          <p className="text-sm text-emerald-900/80 mt-1">O banco guarda apenas blob cifrado. Para revelar, é preciso passphrase mestra ou recovery key. Nenhuma delas é salva no InoveJuris.</p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Chave ativa</div>
          <div className="mt-2 text-2xl font-black font-mono">{active?.key_id || '�'}</div>
          <div className="text-sm text-slate-500 mt-1">{active ? maskFingerprint(active.fingerprint) : 'Sem chave arquivada'}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">No chaveiro</div>
          <div className="mt-2 text-2xl font-black">{vault?.keys.length || 0}</div>
          <div className="text-sm text-slate-500 mt-1">{retained} retida(s) para restore antigo</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Reconhecimento</div>
          <div className="mt-2 text-lg font-black text-slate-900">GCM + KDF</div>
          <div className="text-sm text-slate-500 mt-1">Sem comparação de senha em texto</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Auditoria</div>
          <div className="mt-2 text-2xl font-black">{vault?.audit.length || 0}</div>
          <div className="text-sm text-slate-500 mt-1">eventos registrados</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="font-bold text-lg text-slate-900">Chaves arquivadas</h2>
            <p className="text-sm text-slate-500">Blobs cifrados no banco. A passphrase/recovery key não são armazenadas.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => void load()} disabled={loading} className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-2">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Atualizar
            </button>
            {canManage && (
              <button onClick={() => openArchive()} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 inline-flex items-center gap-2">
                <KeyRound size={14} /> Arquivar chave
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-400 border-b border-slate-100 bg-slate-50/60">
                <th className="py-3 px-5 font-semibold">Key ID</th>
                <th className="py-3 px-5 font-semibold">Status</th>
                <th className="py-3 px-5 font-semibold">Fingerprint</th>
                <th className="py-3 px-5 font-semibold">Custódia</th>
                <th className="py-3 px-5 font-semibold">Conferência</th>
                <th className="py-3 px-5 font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="text-slate-700">
              {(vault?.keys || []).length === 0 && (
                <tr><td colSpan={6} className="py-10 text-center text-slate-500">Nenhuma chave arquivada. O agente continua usando o <code className="bg-slate-100 px-1 rounded">.env.local</code>.</td></tr>
              )}
              {(vault?.keys || []).map((entry) => (
                <tr key={entry.key_id} className="border-b border-slate-50">
                  <td className="py-4 px-5 font-mono font-bold">{entry.key_id}</td>
                  <td className="py-4 px-5">
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                      entry.status === 'active' ? 'bg-emerald-50 text-emerald-700' :
                      entry.status === 'retained' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'
                    }`}>{entry.status === 'active' ? 'Ativa' : entry.status === 'retained' ? 'Retida' : 'Aposentada'}</span>
                  </td>
                  <td className="py-4 px-5 font-mono text-slate-600">{maskFingerprint(entry.fingerprint)}</td>
                  <td className="py-4 px-5">
                    <div className="font-medium text-slate-800">{entry.custody.location || 'Não informada'}</div>
                    <div className="text-xs text-slate-500">{entry.custody.holders.join(', ') || 'Sem responsáveis'}</div>
                  </td>
                  <td className="py-4 px-5 text-sm">{entry.custody.last_verified_at ? <span className="text-emerald-700 font-semibold">{fmtDate(entry.custody.last_verified_at)}</span> : <span className="text-amber-700 font-semibold">Pendente</span>}</td>
                  <td className="py-4 px-5">
                    <div className="flex gap-2">
                      {canReveal && (
                        <button onClick={() => { setRevealKeyId(entry.key_id); setRevealPass(''); setRevealed(''); setRevealOpen(true) }} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50">Revelar</button>
                      )}
                      {canManage && (
                        <button onClick={() => void verifyCustody(entry)} disabled={busy} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50">Confirmar custódia</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <h3 className="font-bold text-slate-900 mb-3">Como o sistema reconhece</h3>
          <div className="space-y-3 text-sm text-slate-600">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><b>Restore .enc:</b> lê <code className="bg-white px-1 rounded border">key_id</code> no header, busca no keyring, deriva HKDF e valida AES-256-GCM. GCM falhou = chave errada.</div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200"><b>Cofre:</b> deriva KEK com Argon2id/PBKDF2-SHA256 da passphrase e tenta abrir o blob GCM. Abriu = correta; falhou = incorreta. Passphrase não é armazenada.</div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900"><b>Atenção:</b> sem passphrase e sem recovery key, o blob do cofre não pode ser recuperado. Mas os backups <code className="bg-white/70 px-1 rounded">.enc</code> continuam restauráveis se a chave estiver no <code className="bg-white/70 px-1 rounded">.env.local</code>.</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <h3 className="font-bold text-slate-900 mb-3">Auditoria recente</h3>
          <div className="space-y-2 text-sm">
            {(vault?.audit || []).slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="font-semibold text-slate-800">{a.action} {a.key_id ? `· ${a.key_id}` : ''}</div>
                  <div className="text-xs text-slate-500">{fmtDate(a.at)} · {a.actor_name || 'sistema'} {a.reason ? `· ${a.reason}` : ''}</div>
                </div>
                <span className={`px-2 py-1 rounded-md text-xs font-bold ${a.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{a.ok ? 'OK' : 'Falha'}</span>
              </div>
            ))}
            {(vault?.audit || []).length === 0 && <div className="text-slate-500">Sem eventos ainda.</div>}
          </div>
        </div>
      </div>

      {/* Archive modal */}
      {archiveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm p-4 md:p-8 overflow-y-auto" onClick={() => setArchiveOpen(false)}>
          <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-2xl border border-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Custódia cifrada</div>
                <h2 className="text-xl font-black mt-1">Arquivar chave no cofre</h2>
                <p className="text-sm text-slate-500 mt-1">A chave será cifrada no navegador antes de ir ao banco. Passphrase e segredo não são salvos.</p>
              </div>
              <button onClick={() => setArchiveOpen(false)} className="w-9 h-9 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"><X size={16} className="mx-auto" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Key ID</div><input value={keyId} onChange={(e) => setKeyId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono" /></label>
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Status</div><select value={status} onChange={(e) => setStatus(e.target.value as any)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"><option value="active">Ativa</option><option value="retained">Retida</option><option value="retired">Aposentada</option></select></label>
              </div>
              <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">BACKUP_ENCRYPTION_KEY (será cifrada)</div><textarea rows={3} value={secret} onChange={(e) => setSecret(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono" placeholder="Cole a chave base64 (32 bytes)" /></label>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Passphrase mestra do cofre</div><input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" /></label>
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Confirmar passphrase</div><input type="password" value={passphrase2} onChange={(e) => setPassphrase2(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" /></label>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">Recovery key corporativa</div>
                    <div className="text-xs text-slate-500">Permite recuperar se a passphrase for perdida. Guarde offline; não é salva em texto.</div>
                  </div>
                  <button type="button" onClick={() => { setRecoveryGenerated(generateRecoveryKey()); setRecoveryAck(false) }} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-50">Gerar</button>
                </div>
                {recoveryGenerated && (
                  <div className="rounded-lg bg-slate-950 text-slate-100 p-3 font-mono text-xs break-all">
                    {recoveryGenerated}
                    <label className="mt-3 flex items-start gap-2 text-slate-300 font-sans text-xs">
                      <input type="checkbox" checked={recoveryAck} onChange={(e) => setRecoveryAck(e.target.checked)} className="mt-0.5" />
                      <span>Salvei esta recovery key em local seguro offline. Entendo que ela não será exibida novamente.</span>
                    </label>
                  </div>
                )}
                {!recoveryGenerated && (
                  <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Ou cole recovery key existente (opcional)</div><input value={recoveryKey} onChange={(e) => setRecoveryKey(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono" placeholder="Cole recovery key existente" /></label>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Responsáveis (vírgula)</div><input value={holders} onChange={(e) => setHolders(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Marília, Alcântara" /></label>
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Local de custódia</div><input value={location} onChange={(e) => setLocation(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="1Password / Cofre físico" /></label>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900"><AlertTriangle size={14} className="inline mr-1" /> O banco salvará somente blob cifrado + metadados. Passphrase e chave em texto puro não são enviados.</div>
            </div>
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2">
              <button onClick={() => setArchiveOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold">Cancelar</button>
              <button onClick={() => void doArchive()} disabled={busy} className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center gap-2">{busy ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Cifrar e arquivar</button>
            </div>
          </div>
        </div>
      )}

      {/* Reveal modal */}
      {revealOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm p-4 md:p-8 overflow-y-auto" onClick={() => setRevealOpen(false)}>
          <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-2xl border border-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-400">Ação sensível</div>
                <h2 className="text-xl font-black mt-1">Revelar chave para restore</h2>
                <p className="text-sm text-slate-500 mt-1">Descriptografia local no navegador. Ação auditada.</p>
              </div>
              <button onClick={() => setRevealOpen(false)} className="w-9 h-9 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"><X size={16} className="mx-auto" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Key ID</div><select value={revealKeyId} onChange={(e) => setRevealKeyId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm">{(vault?.keys||[]).map(k=><option key={k.key_id} value={k.key_id}>{k.key_id} � {k.status}</option>)}</select></label>
                <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Motivo</div><select value={revealReason} onChange={(e) => setRevealReason(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"><option>Restore de desastre</option><option>Configurar novo agente</option><option>Teste de DR</option><option>Auditoria de custódia</option></select></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useRecovery} onChange={(e)=>setUseRecovery(e.target.checked)} /> Usar recovery key em vez da passphrase</label>
              <label className="block"><div className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">{useRecovery ? 'Recovery key' : 'Passphrase mestra do cofre'}</div><input type="password" value={revealPass} onChange={(e) => setRevealPass(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" /></label>
              {revealed && (
                <div className="rounded-xl bg-slate-950 text-slate-100 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-xs text-slate-400">Chave revelada (some em 60s)</div>
                    <div className="flex gap-2">
                      <button onClick={() => setShowRevealed(v=>!v)} className="text-xs px-2 py-1 rounded bg-white/10 hover:bg-white/20 inline-flex items-center gap-1">{showRevealed ? <EyeOff size={12}/> : <Eye size={12}/>} {showRevealed ? 'Ocultar' : 'Mostrar'}</button>
                      <button onClick={() => void copyRevealed()} className="text-xs px-2 py-1 rounded bg-white/10 hover:bg-white/20 inline-flex items-center gap-1"><Copy size={12}/> Copiar</button>
                    </div>
                  </div>
                  <div className="font-mono text-sm break-all">{showRevealed ? revealed : '⬢'.repeat(Math.min(48, Math.max(24, revealed.length)))}</div>
                </div>
              )}
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900"><ShieldCheck size={14} className="inline mr-1" /> Se a passphrase/recovery estiver errada, a descriptografia GCM falha e nada é revelado. O evento é auditado.</div>
            </div>
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2">
              <button onClick={() => setRevealOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold">Fechar</button>
              <button onClick={() => void doReveal()} disabled={busy || !canReveal} className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center gap-2">{busy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} Desbloquear</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

