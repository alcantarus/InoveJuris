'use client'
// Parceiros mora na rota histórica /clientes: preserva links, favoritos e a
// permissão clients.read. /parceiros e /indicadores redirecionam para cá.
import { Suspense } from 'react'
import ParceirosPage from '@/components/parceiros/ParceirosPage'
export default function ClientesPage() {
  return <Suspense fallback={null}><ParceirosPage /></Suspense>
}
