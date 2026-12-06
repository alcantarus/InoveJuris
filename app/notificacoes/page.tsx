'use client'

import React, { useEffect, useState } from 'react'
import DashboardLayout from '@/app/dashboard-layout'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { useAuth } from '@/lib/auth'
import { Bell, CheckCircle2, Trash2, AlertTriangle, Info, CheckCircle, Cake, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const { user } = useAuth()

  const fetchNotifications = React.useCallback(async () => {
    if (!user?.id) return

    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .eq('environment', getAppEnv())
      .order('created_at', { ascending: false })
    
    if (error) console.error('Error fetching notifications:', error)
    else {
      console.log('Full notification data:', data)
      // Filtra notificações lidas em memória, similar à lógica de aniversariantes
      setNotifications((data || []).filter((n: any) => !n.is_read))
    }
    setLoading(false)
  }, [user])

  useEffect(() => {
    if (user?.id) {
      const initialize = async () => {
        await fetchNotifications()
      }
      initialize()
      
      // Subscribe to real-time updates
      const channel = supabase
        .channel('notifications-page')
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'notifications',
          filter: `user_id=eq.${user.id}`
        }, () => {
          fetchNotifications()
        })
        .subscribe()

      return () => {
        supabase.removeChannel(channel)
      }
    }
  }, [user, fetchNotifications])

  const markAsRead = async (id: number) => {
    if (!user?.id) return;
    
    console.log('[Notifications] Marking as read:', id);
    
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id)
        .eq('user_id', user.id)
        .eq('environment', getAppEnv());

      if (error) {
        console.error('[Notifications] Error marking as read:', error);
      } else {
        setNotifications(prev => prev.filter(n => n.id !== id));
      }
    } catch (err) {
      console.error('[Notifications] Unexpected error marking as read:', err);
    }
  }

  const deleteNotification = async (id: number) => {
    if (!user?.id) return;
    
    console.log('[Notifications] Deleting notification:', id);
    
    try {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id)
        .eq('environment', getAppEnv());

      if (error) {
        console.error('[Notifications] Error deleting notification:', error);
        alert('Erro ao excluir notificação.');
      } else {
        setNotifications(prev => prev.filter(n => n.id !== id));
      }
    } catch (err) {
      console.error('[Notifications] Unexpected error deleting notification:', err);
    }
  }

  const markAllAsRead = async () => {
    if (!user?.id) return
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('is_read', false)
      .eq('user_id', user.id)
      .eq('environment', getAppEnv())
    
    if (error) console.error('Error marking all as read:', error)
    else {
      // Remove todas as notificações da lista local, pois todas foram marcadas como lidas
      setNotifications([])
    }
  }

  const sendTestNotification = async () => {
    if (!user?.id) {
      console.error('[Notifications] No user ID found for test notification');
      return
    }
    
    console.log('[Notifications] Sending test notification for user:', user.id);
    
    try {
      const { error } = await supabase
        .from('notifications')
        .insert({
          title: 'Notificação de Teste',
          message: 'Esta é uma notificação de teste para verificar se o sistema está funcionando.',
          type: 'success',
          user_id: user.id,
          is_read: false,
          environment: getAppEnv()
        });
      
      if (error) {
        console.error('[Notifications] Supabase error:', error);
        alert('Erro ao enviar notificação de teste: ' + error.message);
      } else {
        console.log('[Notifications] Test notification sent successfully');
        fetchNotifications();
        alert('Notificação de teste enviada com sucesso!');
      }
    } catch (err) {
      console.error('[Notifications] Unexpected error:', err);
      alert('Erro inesperado ao enviar notificação.');
    }
  }

  const getIcon = (type: string) => {
    switch (type) {
      case 'warning': return <AlertTriangle size={20} />
      case 'error': return <AlertTriangle size={20} />
      case 'success': return <CheckCircle size={20} />
      case 'birthday': return <Cake size={20} />
      default: return <Info size={20} />
    }
  }

  const getBgColor = (type: string) => {
    switch (type) {
      case 'birthday': return 'bg-gradient-to-br from-pink-50 to-violet-100 text-violet-600'
      case 'warning':
      case 'error': return 'bg-amber-50 text-amber-600'
      case 'success': return 'bg-emerald-50 text-emerald-600'
      default: return 'bg-blue-50 text-blue-600'
    }
  }

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'birthday': return 'Aniversário'
      case 'warning': return 'Aviso'
      case 'error': return 'Segurança'
      case 'success': return 'Sucesso'
      default: return 'Info'
    }
  }

  const getTypePill = (type: string) => {
    switch (type) {
      case 'birthday': return 'bg-pink-50 text-violet-600'
      case 'warning':
      case 'error': return 'bg-amber-50 text-amber-700'
      case 'success': return 'bg-emerald-50 text-emerald-700'
      default: return 'bg-blue-50 text-blue-700'
    }
  }

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Cabeçalho SYNAPSE: breadcrumb + ícone em gradiente + h1 + subtítulo */}
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <span>InoveJuris</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-500">Notificações</span>
            </div>
            <div className="mb-1.5 flex items-start gap-3 sm:items-center">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                <Bell size={21} />
              </div>
              <h1 className="break-words text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-3xl">
                Notificações
              </h1>
            </div>
            <p className="text-sm text-slate-500 sm:text-base">
              Acompanhe avisos, alertas e comunicados importantes do sistema.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            <button 
              onClick={sendTestNotification}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
            >
              <Bell size={16} />
              Enviar Teste
            </button>
            {notifications.some(n => !n.is_read) && (
              <button 
                onClick={markAllAsRead}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-2 text-xs font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110"
              >
                <CheckCircle2 size={16} />
                Marcar todas como lidas
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-[#e3e8f2] bg-white p-12 text-center shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
            <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <p className="text-sm text-slate-500">Carregando notificações...</p>
          </div>
        ) : notifications.length === 0 ? (
          <div className="rounded-2xl border border-[#e3e8f2] bg-white p-12 text-center shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
              <Bell size={26} />
            </div>
            <p className="font-bold text-slate-800">Nenhuma notificação encontrada.</p>
            <p className="mt-1 text-sm text-slate-500">Quando houver novidades, elas aparecem aqui.</p>
          </div>
        ) : (
          <div>
            <div className="mb-3 flex items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-800">Não lidas</h2>
                <span className="syn-pill bg-blue-50 text-blue-600">{notifications.length}</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Mais recentes primeiro
              </span>
            </div>

            <ul className="space-y-3">
              {notifications.map((n) => (
                <li 
                  key={n.id} 
                  className={cn(
                    "group relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)] transition-all hover:border-blue-200 hover:shadow-[0_14px_34px_rgba(20,35,70,0.10)] sm:p-5",
                    n.is_read && "opacity-70"
                  )}
                >
                  {!n.is_read && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-blue-600 to-cyan-500"
                    />
                  )}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", getBgColor(n.type))}>
                        {getIcon(n.type)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-words text-[15px] font-bold leading-snug text-slate-900">
                            {n.title}
                          </h3>
                          <span className={cn("syn-pill gap-1.5", !n.is_read ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-500")}>
                            <span
                              aria-hidden="true"
                              className={cn("h-1.5 w-1.5 rounded-full", !n.is_read ? "bg-blue-600" : "bg-slate-400")}
                            />
                            {!n.is_read ? 'Nova' : 'Lida'}
                          </span>
                          <span className={cn("syn-pill", getTypePill(n.type))}>
                            {getTypeLabel(n.type)}
                          </span>
                        </div>

                        <p className="mt-1.5 break-words text-sm leading-relaxed text-slate-600">
                          {n.message}
                        </p>

                        <p className="mt-2 inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                          <Clock size={12} />
                          {new Date(n.created_at).toLocaleString('pt-BR')}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2 sm:pt-0.5">
                      {!n.is_read && (
                        <button 
                          onClick={() => markAsRead(n.id)}
                          className="grid h-10 w-10 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-600"
                          title="Marcar como lida"
                          aria-label="Marcar como lida"
                        >
                          <CheckCircle2 size={18} />
                        </button>
                      )}
                      <button 
                        onClick={() => deleteNotification(n.id)}
                        className="grid h-10 w-10 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        title="Excluir"
                        aria-label="Excluir notificação"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
