'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/lib/auth'
import { Gift, PartyPopper, MessageCircle, AlertTriangle, RefreshCw } from 'lucide-react'
import { BirthdayCardGenerator } from '../BirthdayCardGenerator'
import { getBirthdays, type BirthdayPerson } from '@/lib/birthdays'
import { motion, AnimatePresence } from 'motion/react'
import confetti from 'canvas-confetti'
import { cn } from '@/lib/utils'
import { BTN_ICON, BTN_ICON_SUCCESS } from '@/lib/button-styles'

export default function BirthdayWidget() {
  const { user } = useAuth()
  const [birthdays, setBirthdays] = useState<BirthdayPerson[]>([])
  const [sentCards, setSentCards] = useState<string[]>([])
  const [generatedCards, setGeneratedCards] = useState<string[]>([])
  const [selectedClient, setSelectedClient] = useState<BirthdayPerson | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  const checkBirthdays = useCallback(async () => {
    if (!user) return

    try {
      setLoading(true)
      setLoadError(null)
      const allBirthdays = await getBirthdays()
      setBirthdays(allBirthdays)
      
      const today = new Date()
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      const localSentStr = localStorage.getItem(`sent_birthdays_${todayStr}`)
      const localSent: string[] = localSentStr ? JSON.parse(localSentStr) : []
      setSentCards(localSent)

      const localGeneratedStr = localStorage.getItem(`generated_birthdays_${todayStr}`)
      if (localGeneratedStr) {
        setGeneratedCards(JSON.parse(localGeneratedStr))
      }
    } catch (error) {
      console.error('Erro ao verificar aniversariantes:', error)
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar os aniversariantes.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    checkBirthdays()
  }, [checkBirthdays])

  // Celebração: confete contido no card enquanto ele estiver visível.
  // Dispara um estouro inicial e mantém um gotejo suave para deixar claro
  // que hoje há aniversariante. Respeita "reduzir movimento".
  useEffect(() => {
    if (birthdays.length === 0) return

    const canvas = confettiCanvasRef.current
    const card = cardRef.current
    if (!canvas || !card) return

    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    // Sem worker: mais compatível entre navegadores e suficiente para o card.
    const celebrate = confetti.create(canvas, { resize: true })
    const colors = ['#2563eb', '#06b6d4', '#f59e0b', '#ec4899', '#10b981']
    let interval: number | undefined

    const burst = (strong: boolean) => {
      celebrate({
        particleCount: strong ? 70 : 16,
        spread: strong ? 70 : 55,
        startVelocity: strong ? 28 : 20,
        gravity: 0.85,
        scalar: strong ? 0.9 : 0.75,
        ticks: strong ? 150 : 110,
        origin: { x: 0.5, y: 0.3 },
        colors,
      })
      if (!strong) return
      // Estouros laterais dão volume ao primeiro impacto.
      celebrate({
        particleCount: 24,
        angle: 60,
        spread: 55,
        startVelocity: 30,
        origin: { x: 0, y: 0.6 },
        colors,
      })
      celebrate({
        particleCount: 24,
        angle: 120,
        spread: 55,
        startVelocity: 30,
        origin: { x: 1, y: 0.6 },
        colors,
      })
    }

    const start = () => {
      if (interval !== undefined) return
      burst(true)
      interval = window.setInterval(() => burst(false), 3000)
    }

    const stop = () => {
      if (interval === undefined) return
      window.clearInterval(interval)
      interval = undefined
    }

    if (typeof IntersectionObserver === 'undefined') {
      start()
      return () => {
        stop()
        celebrate.reset()
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) start()
        else stop()
      },
      { threshold: 0.15 }
    )

    observer.observe(card)

    // Pausa quando a aba perde o foco e retoma se o card continua visível.
    const handleVisibility = () => {
      if (document.hidden) {
        stop()
        return
      }
      const rect = card.getBoundingClientRect()
      if (rect.bottom > 0 && rect.top < window.innerHeight) start()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', handleVisibility)
      stop()
      celebrate.reset()
    }
  }, [birthdays.length])

  const pendingBirthdays = birthdays.filter(b => !sentCards.includes(b.id))

  const handleCardGenerated = async (clientId: string) => {
    const today = new Date()
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    
    const newGenerated = [...new Set([...generatedCards, clientId])]
    setGeneratedCards(newGenerated)
    localStorage.setItem(`generated_birthdays_${todayStr}`, JSON.stringify(newGenerated))
    
    const newSent = [...new Set([...sentCards, clientId])]
    setSentCards(newSent)
    localStorage.setItem(`sent_birthdays_${todayStr}`, JSON.stringify(newSent))
    
    // O log de marketing é gravado pelo BirthdayCardGenerator (fonte única).
    setSelectedClient(null)
    confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } })
  }


  return (
    <div ref={cardRef} className="relative overflow-hidden bg-gradient-to-br from-white via-white to-blue-50/70 p-3.5 rounded-3xl border border-blue-100 sm:p-6 shadow-sm ring-1 ring-blue-100/60">
      {/* Confete contido no card (disparo único ao abrir). */}
      <canvas
        ref={confettiCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      />

      <div className="relative z-10 mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
        <h2 className="text-lg font-bold leading-tight text-slate-900 sm:text-xl flex items-center gap-2">
          <PartyPopper className="text-blue-600" />
          Aniversariantes de Hoje
        </h2>
        {birthdays.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
              <PartyPopper className="h-3.5 w-3.5" />
              Hoje!
            </span>
            <span className="bg-blue-100 text-blue-700 text-xs font-bold px-2 py-1 rounded-full">
              {birthdays.length}
            </span>
          </div>
        )}
      </div>
      
      <div className="relative z-10 space-y-3 sm:space-y-4">
        {loading ? (
          <p className="rounded-[18px] border border-[#e3e8f2] bg-white p-4 text-sm text-[#6f83a0]">Carregando aniversariantes de hoje…</p>
        ) : loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-800" role="alert">
            <p className="flex items-center gap-2 text-sm"><AlertTriangle size={16} /> {loadError}</p>
            <button type="button" onClick={checkBirthdays} className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-white px-3 py-2 text-sm font-bold text-blue-700 ring-1 ring-[#e3e8f2]">
              <RefreshCw size={15} /> Tentar de novo
            </button>
          </div>
        ) : birthdays.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[#cbd8ea] bg-white/80 p-4 text-center sm:p-5">
            <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#edf5ff] text-blue-700"><Gift size={20} /></span>
            <p className="text-sm font-extrabold text-[#16263f]">Nenhum aniversariante hoje</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6f83a0]">Quando houver cliente, indicador ou bebê de salário-maternidade fazendo aniversário, o nome aparece aqui com o botão Gerar Card.</p>
          </div>
        ) : null}
        {birthdays.map((client) => (
          <div
            key={client.id}
            className="flex flex-col gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:p-4"
          >
            <div className="flex items-center gap-3 min-w-0 flex-grow">
              <div className="w-9 h-9 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-sm flex-shrink-0">
                {client.name.charAt(0)}
              </div>
              <div className="min-w-0 flex-grow">
                <h4 className="font-semibold text-slate-900 text-sm leading-tight truncate">{client.name}</h4>
                <p className="text-xs text-slate-500 truncate">
                    {client.type === 'maternity'
                      ? `${client.age} ${client.age === 1 ? 'ano' : 'anos'}${client.childSex ? ` · ${client.childSex}` : ''}`
                      : `${client.age} anos`}
                  </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => setSelectedClient(client)}
                className={cn(
                  'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 py-2 text-xs font-extrabold text-white shadow-sm transition',
                  client.type === 'maternity' && client.childSex === 'Feminino'
                    ? 'bg-pink-500 hover:bg-pink-600'
                    : 'bg-blue-600 hover:bg-blue-700',
                )}
              >
                <Gift className="h-4 w-4" />
                Gerar Card
              </button>
              <a
                href={client.phone ? `https://wa.me/55${client.phone.replace(/\D/g, '')}?text=Parabéns, ${client.name}! A InoveJuris deseja um feliz aniversário!` : '#'}
                target="_blank"
                rel="noopener noreferrer"
                title={client.phone ? "Enviar WhatsApp" : "Telefone não disponível"}
                className={cn(
                  client.phone ? BTN_ICON_SUCCESS : 'rounded-lg bg-slate-100 p-2 text-slate-400 cursor-not-allowed',
                  'grid h-11 w-11 shrink-0 place-items-center'
                )}
                onClick={(e) => !client.phone && e.preventDefault()}
              >
                <MessageCircle className="w-4 h-4" />
              </a>
            </div>
          </div>
        ))}
      </div>

      <AnimatePresence>
        {selectedClient && (
          <BirthdayCardGenerator
            clientName={selectedClient.name}
            clientId={selectedClient.id}
            childSex={selectedClient.type === 'maternity' ? selectedClient.childSex : undefined}
            onClose={() => setSelectedClient(null)}
            onSuccess={handleCardGenerated}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
