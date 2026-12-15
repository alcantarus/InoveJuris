'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Bell, CheckCheck, CheckCircle2, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { BTN_ICON, BTN_ICON_DANGER, BTN_SECONDARY_SM } from '@/lib/button-styles'

/**
 * Central de notificações da topbar (dropdown do sino).
 *
 * Agrega apenas fontes reais já existentes no sistema:
 * - `notifications` do usuário logado (mesmo filtro por ambiente da página /notificacoes);
 * - próximos prazos de `process_deadlines` (via lib/deadlines.ts, que já aplica o ambiente);
 * - aniversariantes do dia (via lib/birthdays.ts, busca compartilhada e memoizada).
 */
interface AppNotification {
  id: number | string
  title: string | null
  message: string | null
  type: string | null
  is_read: boolean | null
  created_at: string | null
}

type FeedTone = 'amber' | 'blue' | 'violet' | 'red'

interface FeedItem {
  key: string
  tone: FeedTone
  title: string
  description: string
  date: string
  href: string
  unread?: boolean
  notificationId?: number | string
}

const TONE_DOT: Record<FeedTone, string> = {
  amber: 'bg-amber-500',
  blue: 'bg-blue-500',
  violet: 'bg-violet-500',
  red: 'bg-rose-500',
}

const MAX_NOTIFICATIONS = 12

function formatShortDate(value?: string | null): string {
  if (!value) return ''

  const raw = String(value)
  // Datas "YYYY-MM-DD" puras são interpretadas ao meio-dia para não deslocar
  // o dia por causa do fuso do navegador.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00` : raw
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return ''

  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  if (sameDay) return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

function notificationTone(type?: string | null): FeedTone {
  const value = (type || '').toLowerCase()
  if (value.includes('birthday') || value.includes('anivers')) return 'violet'
  if (['security', 'login', 'auth', 'error', 'danger', 'alert'].some((key) => value.includes(key))) {
    return 'red'
  }
  return 'blue'
}

export function NotificationBell() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const containerRef = useRef<HTMLDivElement>(null)

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.is_read).length,
    [notifications]
  )

  const fetchNotifications = useCallback(async () => {
    if (!user?.id) return

    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .eq('environment', getAppEnv())
      .eq('is_read', false)
      .order('created_at', { ascending: false })
      .limit(MAX_NOTIFICATIONS)

    if (error) {
      console.error('[NotificationBell] Erro ao carregar notificações:', error)
      return
    }
    setNotifications((data || []) as AppNotification[])
  }, [user])

  useEffect(() => {
    if (!user?.id) return

    const initialize = async () => {
      await fetchNotifications()
    }
    initialize()

    // Mesmo canal/padrão da Sidebar: revalida a contagem quando o banco muda.
    const channel = supabase
      .channel('notifications-bell')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          fetchNotifications()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, fetchNotifications])

  // Fecha ao clicar fora (mousedown) e com Escape.
  useEffect(() => {
    if (!open) return

    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const markOneAsRead = useCallback(async (id: number | string) => {
    // A lista mostra só não lidas: ao marcar, o item sai na hora. Se o update
    // falhar, a recarga traz o item de volta com o estado real do banco.
    setNotifications((current) => current.filter((item) => item.id !== id))
    const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', id)
    if (error) {
      console.error('[NotificationBell] Erro ao marcar notificação como lida:', error)
      fetchNotifications()
    }
  }, [fetchNotifications])

  const deleteOne = useCallback(async (id: number | string) => {
    if (!window.confirm('Excluir esta notificação?')) return
    setNotifications((current) => current.filter((item) => item.id !== id))
    const { error } = await supabase.from('notifications').delete().eq('id', id)
    if (error) {
      console.error('[NotificationBell] Erro ao excluir notificação:', error)
      fetchNotifications()
    }
  }, [fetchNotifications])

  const markAllAsRead = useCallback(async () => {
    if (!user?.id) return

    const previous = notifications
    setNotifications((current) => current.map((item) => ({ ...item, is_read: true })))

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('is_read', false)
      .eq('user_id', user.id)
      .eq('environment', getAppEnv())

    if (error) {
      console.error('[NotificationBell] Erro ao marcar notificações como lidas:', error)
      setNotifications(previous)
    } else {
      setNotifications([])
      void fetchNotifications()
    }
  }, [notifications, user, fetchNotifications])

  const feed = useMemo<FeedItem[]>(() => {
    const notificationItems: FeedItem[] = [...notifications]
      .sort((a, b) => Number(Boolean(a.is_read)) - Number(Boolean(b.is_read)))
      .map((item) => ({
        key: `notification-${item.id}`,
        tone: notificationTone(item.type),
        title: item.title || 'Notificação',
        description: item.message || 'Sem detalhes.',
        date: formatShortDate(item.created_at),
        href: '/notificacoes',
        unread: !item.is_read,
        notificationId: item.id,
      }))

    return notificationItems
  }, [notifications])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Notificações"
        aria-label={unreadCount > 0 ? `Notificações (${unreadCount} não lidas)` : 'Notificações'}
        aria-expanded={open}
        className={cn(
          BTN_ICON,
          open && 'bg-[#edf5ff] text-[#2563eb]'
        )}
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 grid min-h-[16px] min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[380px] max-w-[calc(100vw-2rem)]">
          <span className="absolute -top-1.5 right-4 h-3 w-3 rotate-45 rounded-[2px] border-l border-t border-[#e3e8f2] bg-white" />

          <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900">Notificações</p>
                <p className="text-[11px] text-slate-500">Atualizações recentes</p>
              </div>
              <button
                type="button"
                onClick={markAllAsRead}
                disabled={unreadCount === 0}
                className={cn(BTN_SECONDARY_SM, 'shrink-0')}
              >
                <CheckCheck size={13} />
                Marcar lidas
              </button>
            </div>

            <div className="max-h-[420px] overflow-y-auto">
              {feed.length === 0 ? (
                <div className="px-4 py-10 text-center text-slate-500">
                  <Bell size={28} className="mx-auto mb-2 opacity-20" />
                  <p className="text-xs">Nenhuma notificação por aqui.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {feed.map((item) => (
                    <li
                      key={item.key}
                      className={cn(
                        'flex items-start gap-2 px-4 py-3 transition-colors hover:bg-slate-50',
                        item.unread && 'bg-[#f8fbff]'
                      )}
                    >
                      <Link
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className="flex min-w-0 flex-1 items-start gap-3"
                      >
                        <span
                          className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', TONE_DOT[item.tone])}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              'block truncate text-xs text-slate-800',
                              item.unread ? 'font-extrabold' : 'font-bold'
                            )}
                          >
                            {item.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                            {item.description}
                          </span>
                        </span>
                        {item.date && (
                          <span className="mt-0.5 shrink-0 text-[10px] font-semibold text-slate-400">
                            {item.date}
                          </span>
                        )}
                      </Link>
                      {item.notificationId !== undefined && (
                        <span className="mt-0.5 flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (item.unread) void markOneAsRead(item.notificationId!)
                            }}
                            disabled={!item.unread}
                            title={item.unread ? 'Marcar como lida' : 'Notificação já lida'}
                            aria-label={item.unread ? 'Marcar como lida' : 'Notificação já lida'}
                            className={BTN_ICON}
                          >
                            <CheckCircle2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteOne(item.notificationId!)}
                            title="Excluir notificação"
                            aria-label="Excluir notificação"
                            className={BTN_ICON_DANGER}
                          >
                            <Trash2 size={14} />
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-center">
              <Link
                href="/notificacoes"
                onClick={() => setOpen(false)}
                className="text-[11px] font-bold text-[#2563eb] transition-colors hover:text-[#1d4ed8]"
              >
                Ver todas
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
