'use client'

import Link from 'next/link'
import { Users, ArrowRight } from 'lucide-react'
import { DashboardLayout } from '@/components/DashboardLayout'
import { ModuleHeader } from '@/components/ModuleHeader'

export default function UsersPage() {
  return (
    <DashboardLayout>
      <div className="space-y-4 pb-24 lg:pb-6">
        <ModuleHeader
          title="Usuários (legado)"
          description="Cadastro e vínculo de usuários foram centralizados no módulo Usuários & Organizações."
          icon={Users}
        />

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">Este módulo ficou em modo de compatibilidade.</p>
          <p className="mt-1 text-amber-800">
            Para criar, editar, vincular usuário a organização e definir perfil/permissões,
            use o fluxo canônico em <b>Usuários &amp; Organizações</b>. Isso evita
            inconsistências de ambiente/organização.
          </p>
          <Link
            href="/organizacao"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
          >
            Ir para Usuários &amp; Organizações
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </DashboardLayout>
  )
}
