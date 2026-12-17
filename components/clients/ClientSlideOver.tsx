import React, { useState } from 'react';
import { Modal } from '@/components/Modal';
import { BtnAcao } from '@/components/BtnAcao';
import { LegalGuardianLinkModal } from '@/components/clients/LegalGuardianLinkModal';
import { ClientAreaSections } from '@/components/clients/ClientAreaSections';
import type { GuardianLink } from '@/lib/client-guardians';
import { X, Mail, Phone, MapPin, User, FileText, AlertTriangle, Pencil, Printer, Trash2, Link2 } from 'lucide-react';
import { BTN_DANGER, BTN_DANGER_SOFT, BTN_OUTLINE, BTN_PRIMARY } from '@/lib/button-styles';

interface Client {
  id: number
  name: string
  email: string
  phone: string
  address: string
  addressNumber: string
  addressComplement: string
  neighborhood: string
  city: string
  uf: string
  cep: string
  status: string
  type: string
  document: string | null
  inssPassword?: string
  civilStatus?: string
  profession?: string
  birthDate?: string | null
  pisNisNit?: string | null
  contractSigned: boolean
  proxySigned: boolean
  isMinor: boolean
  legalRepresentative?: string
  guardians?: GuardianLink[]
}

interface ClientSlideOverProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client | null;
  onEdit?: (client: Client) => void;
  onDelete?: (client: Client) => void;
  onGuardianLinked?: (clientId: number, guardians: GuardianLink[]) => void;
}

const Info = ({ label, value }: { label: string; value?: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">{label}</dt>
    <dd className="ij-break mt-1 text-[13px] text-slate-800">{value || '-'}</dd>
  </div>
)

export const ClientSlideOver: React.FC<ClientSlideOverProps> = ({ isOpen, onClose, client, onEdit, onDelete, onGuardianLinked }) => {
  const [showLinkGuardian, setShowLinkGuardian] = useState(false)
  const [showAreas, setShowAreas] = useState(false)

  if (!client) return null;

  const statusTone =
    client.status === 'Ativo'
      ? 'bg-emerald-50 text-emerald-600'
      : client.status === 'Inativo'
        ? 'bg-slate-100 text-slate-500'
        : 'bg-amber-50 text-amber-600'

  return (
    <>
    <Modal isOpen={isOpen} onClose={() => { setShowLinkGuardian(false); onClose() }} title="Detalhe do cliente" className="max-w-2xl">
      <div className="space-y-4 sm:space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4 sm:pb-5">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-lg font-extrabold text-white">
              {client.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="ij-break text-[20px] font-extrabold leading-tight sm:text-xl tracking-tight text-slate-900">{client.name}</h2>
              <p className="ij-break text-xs text-slate-500">{client.type} {client.document ? `· ${client.document}` : ''}</p>
            </div>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusTone}`}>{client.status || 'Ativo'}</span>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-8 sm:gap-y-4">
          <Info label="Nome" value={client.name} />
          <Info label="Documento" value={client.document} />
          <Info label="Tipo" value={client.type} />
          <Info label="E-mail" value={client.email} />
          <Info label="Telefone" value={client.phone} />
          <Info label="Cidade/UF" value={`${client.city || '-'}${client.uf ? `/${client.uf}` : ''}`} />
          <Info label="Endereço" value={[client.address, client.addressNumber, client.neighborhood].filter(Boolean).join(', ') || '-'} />
          <Info label="Status" value={client.status} />
        </dl>

        {client.isMinor && (client.guardians?.length ?? 0) > 0 && (
          <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
            <p className="mb-2 flex items-center gap-2 font-semibold text-blue-900">
              <User size={18} /> Representação legal
            </p>
            <div className="space-y-2">
              {client.guardians!.map((guardian, index) => (
                <div key={`${guardian.related_client_id}-${index}`} className="text-sm text-blue-800">
                  <span className="font-semibold">
                    {guardian.relationship_label}
                    {guardian.is_primary ? ' (principal)' : ''}:
                  </span>{' '}
                  {guardian.guardian_name || `Cliente #${guardian.related_client_id}`}
                  {guardian.guardian_document ? ` · ${guardian.guardian_document}` : ''}
                  {guardian.guardianship_type ? ` · ${guardian.guardianship_type}` : ''}
                </div>
              ))}
            </div>
          </div>
        )}

        {client.isMinor && (client.guardians?.length ?? 0) === 0 && client.legalRepresentative && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50 p-4">
            <AlertTriangle size={20} className="mt-0.5 text-amber-600" />
            <div>
              <p className="font-semibold text-amber-900">Representante legado não vinculado</p>
              <p className="text-sm text-amber-800">{client.legalRepresentative}</p>
              <p className="mt-1 text-xs text-amber-700">Vincule a um cliente cadastrado para converter em responsável legal.</p>
              <BtnAcao
                slug="clients.update"
                onClick={() => setShowLinkGuardian(true)}
                className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0 mt-3`}
              >
                <Link2 size={13} /> Vincular responsável
              </BtnAcao>
            </div>
          </div>
        )}

        <div className="border-t border-slate-100 pt-4">
          <div className="mb-3 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Histórico / timeline</div>
          <div className="space-y-3">
            <div className="flex gap-3">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600 ring-4 ring-blue-50" />
              <div>
                <p className="text-xs font-bold text-slate-800">Registro consultado</p>
                <p className="mt-0.5 text-[11px] text-slate-500">Visualização do cadastro · acesso registrado em auditoria.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300 ring-4 ring-slate-100" />
              <div>
                <p className="text-xs font-bold text-slate-800">Registro criado</p>
                <p className="mt-0.5 text-[11px] text-slate-500">Cadastro inicial concluído com validação de campos obrigatórios.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => setShowAreas(v => !v)}
            aria-expanded={showAreas}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left md:min-h-0"
          >
            <span className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Dados por Área</span>
            <span className="text-xs font-bold text-blue-700">{showAreas ? 'Recolher' : 'Abrir'}</span>
          </button>
          {showAreas && (
            <div className="mt-3">
              <ClientAreaSections clientId={client.id} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 max-sm:[&>button]:flex-1">
          {onEdit && (
            <BtnAcao slug="clients.update"
              type="button"
              onClick={() => onEdit(client)}
              className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`}
            >
              <Pencil size={13} /> Alterar
            </BtnAcao>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`}
          >
            <Printer size={13} /> Imprimir
          </button>
          {onDelete && (
            <BtnAcao slug="clients.delete"
              type="button"
              onClick={() => onDelete(client)}
              className={`${BTN_DANGER_SOFT} min-h-[44px] md:min-h-0`}
            >
              <Trash2 size={13} /> Excluir
            </BtnAcao>
          )}
        </div>
      </div>
    </Modal>
    <LegalGuardianLinkModal
      isOpen={showLinkGuardian}
      onClose={() => setShowLinkGuardian(false)}
      minor={{ id: client.id, name: client.name }}
      existingGuardians={client.guardians || []}
      onSaved={guardians => onGuardianLinked?.(client.id, guardians)}
    />
    </>
  );
};
