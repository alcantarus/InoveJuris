'use client';

import React from 'react';
import { Users, UserMinus, UserCheck, ShieldAlert, Eye, EyeOff } from 'lucide-react';
import { usePrivacy } from '@/components/providers/PrivacyProvider';
import { cn } from '@/lib/utils';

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
  // Sem inssPassword de propósito: senha do Meu INSS nunca vem ao navegador.
  civilStatus?: string
  profession?: string
  birthDate?: string | null
  pisNisNit?: string | null
  contractSigned: boolean
  proxySigned: boolean
  isMinor: boolean
  legalRepresentative?: string
  guardians?: unknown[]
}

export function ClientStatsWidget({ 
  clients, 
  onFilterChange, 
  selectedFilter,
  totalCount
}: { 
  clients: Client[], 
  onFilterChange: (filter: string | null) => void,
  selectedFilter: string | null,
  totalCount: number
}) {
  const { isVisible, toggleVisibility } = usePrivacy();
  
  // Parceiros F1: contagens só de papel cliente quando anotado na lista.
  const onlyClients = clients.filter((c: any) => !c.rolesKnown || !c.roles || c.roles.includes('cliente'));
  const total = totalCount;
  const minors = onlyClients.filter(c => c.isMinor).length;
  const assisted = onlyClients.filter(c => (c.guardians?.length ?? 0) > 0 || !!c.legalRepresentative).length;
  
  // Health score: % of clients with name, email, and document
  const healthScore = total > 0 ? Math.round((onlyClients.filter(c => c.name && c.email && c.document).length / total) * 100) : 0;

  const stats = [
    { id: 'total', label: 'Total Clientes', value: total, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
    { id: 'minors', label: 'Menores de Idade', value: minors, icon: UserMinus, color: 'text-amber-600', bg: 'bg-amber-50' },
    { id: 'assisted', label: 'Assistidos', value: assisted, icon: UserCheck, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { id: 'health', label: 'Saúde do Cadastro', value: `${healthScore}%`, icon: ShieldAlert, color: 'text-rose-600', bg: 'bg-rose-50' },
  ];

  return (
    <div className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {stats.map((stat) => (
        <div 
          key={stat.id} 
          className={cn(
            "relative cursor-pointer overflow-hidden rounded-2xl border bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] transition-all hover:shadow-lg sm:p-5",
            selectedFilter === stat.id ? "border-blue-500 ring-2 ring-blue-500/15" : "border-[#e3e8f2]"
          )}
          onClick={() => onFilterChange(selectedFilter === stat.id ? null : stat.id)}
        >
          <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="flex items-start justify-between">
            <div className={cn("grid h-10 w-10 place-items-center rounded-[10px]", stat.bg, stat.color)}>
              <stat.icon size={19} />
            </div>
            <button 
              onClick={(e) => { e.stopPropagation(); toggleVisibility(stat.label); }}
              className="text-slate-400 transition-colors hover:text-slate-600"
              title="Mostrar/ocultar valor"
            >
              {isVisible(stat.label) ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
          </div>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{stat.label}</p>
          <p className="mt-1 truncate text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
            {isVisible(stat.label) ? stat.value : '••••••'}
          </p>
        </div>
      ))}
    </div>
  );
}
