'use client'

import React, { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { BarChart3, Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { Modal } from '@/components/Modal'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { selectViewScoped } from '@/lib/rpc-scope'

export function AreaEfficiencyCard() {
  usePrivacyVersion()
  const [efficiency, setEfficiency] = useState<any[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const fetchEfficiency = async () => {
    setLoading(true)
    const { data, error } = await selectViewScoped((withOrg) => {
      let q = supabase.from('vw_area_efficiency').select('law_area, average_ticket').eq('environment', getAppEnv())
      if (withOrg) q = q.eq('organization_id', getSessionOrganizationId())
      return q
    }, getSessionOrganizationId())

    if (error) {
      console.warn('Erro ao buscar eficiência por área (vw_area_efficiency):', {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
      })
      setLoadError(error.message || 'Erro ao buscar eficiência por área.')
      setEfficiency([])
    } else {
      setLoadError(null)
      setEfficiency(data || [])
    }
    setLoading(false)
  }

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      // Simulate fetch to avoid synchronous setState warning
      await new Promise(r => setTimeout(r, 0));
      if (mounted) fetchEfficiency();
    };
    load();
    return () => { mounted = false; };
  }, [])

  const handleOpenModal = () => {
    setIsModalOpen(true);
    if (efficiency.length === 0) {
      fetchEfficiency();
    }
  };

  return (
    <>
      <div 
        className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm cursor-pointer hover:shadow-md transition-all sm:p-6"
        onClick={handleOpenModal}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
            <BarChart3 size={24} />
          </div>
          <h3 className="text-lg font-bold text-slate-900">Eficiência por Área</h3>
        </div>
        <div className="space-y-2">
          {efficiency.slice(0, 3).map((area, index) => (
            <div key={index} className="flex justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-slate-600">{area.law_area}</span>
              <span className="shrink-0 whitespace-nowrap font-bold text-slate-900">{formatCurrency(Number(area.average_ticket) || 0)}</span>
            </div>
          ))}
          {loadError && !loading && (
            <div className="text-sm text-red-600">Não foi possível carregar: {loadError}</div>
          )}
          {efficiency.length === 0 && !loading && !loadError && (
            <div className="text-sm text-slate-500">Sem dados disponíveis.</div>
          )}
        </div>
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Eficiência por Área - Detalhes"
      >
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-purple-600" size={32} /></div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">Ticket médio por área de atuação:</p>
            <div className="max-h-[300px] overflow-y-auto space-y-2">
              {efficiency.map((area, index) => (
                <div key={index} className="flex justify-between items-center gap-3 p-3 bg-slate-50 rounded-lg text-sm">
                  <span className="min-w-0 truncate font-medium text-slate-900">{area.law_area}</span>
                  <span className="shrink-0 whitespace-nowrap font-bold text-purple-600">{formatCurrency(Number(area.average_ticket) || 0)}</span>
                </div>
              ))}
              {efficiency.length === 0 && (
                <div className="text-sm text-slate-500 text-center py-4">Nenhum dado disponível.</div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
