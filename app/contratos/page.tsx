'use client'

// Contratos Synapse (mockup aprovado por Al em 16/12/2026, ipis literis):
// hero/KPIs/alertas/abas, drawer de 6 abas, wizard de 3 passos e carteira
// de GPS Plus. A implementação vive em components/contratos/*; a lógica
// pura em lib/contratos-synapse.ts e lib/gps-plus.ts.

import DashboardLayout from '../dashboard-layout'
import { ContratosSynapse } from '@/components/contratos/ContratosSynapse'

export default function ContratosPage() {
  return (
    <DashboardLayout>
      <ContratosSynapse />
    </DashboardLayout>
  )
}
