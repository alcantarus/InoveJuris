'use client'

import React from 'react'
import { X } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { cn } from '@/lib/utils'
import { BTN_ICON } from '@/lib/button-styles'

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  className?: string
}

/**
 * Modal padrão Synapse, responsivo de verdade:
 * - celular: bottom sheet largura total, cantos superiores arredondados,
 *   safe-area embaixo, alça visual e toque >= 40px;
 * - tablet: centralizado com margem, largura máxima do chamador;
 * - desktop: centralizado, largura máxima confortável (nunca a tela toda).
 *
 * A centralização é por flex no contêiner, NUNCA por translate: a animação
 * (motion) escreve transform inline e apagava a translação de
 * centralização do Tailwind, jogando o modal para a largura inteira no desktop.
 */
export function Modal({ isOpen, onClose, title, children, className }: ModalProps) {
  const tokens = (className ?? '').split(/\s+/).filter(Boolean)

  const zIndexClass = tokens.find(c => /^z-(?:\[\d+\]|\d+)$/.test(c)) ?? 'z-50'

  // Largura máxima do chamador (max-w-lg, max-w-2xl...) só vale do tablet
  // para cima; no celular o bottom sheet é sempre largura total.
  const extraClasses = tokens
    .filter(c => !/^z-(?:\[\d+\]|\d+)$/.test(c))
    .map(c => (c.startsWith('max-w-') ? `sm:${c}` : c))
    .join(' ')

  const hasExplicitMaxWidth = tokens.some(c => c.startsWith('max-w-'))
  const defaultMaxWidth = hasExplicitMaxWidth ? '' : 'sm:max-w-3xl'

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            'fixed inset-0 flex items-end justify-center sm:items-center sm:p-6',
            zIndexClass,
          )}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.18 }}
            className={cn(
              'relative flex max-h-[92dvh] w-full flex-col overflow-hidden border border-slate-200 bg-white shadow-[0_30px_80px_-20px_rgba(20,35,50,.28)]',
              'rounded-t-3xl pb-[env(safe-area-inset-bottom)]',
              'sm:max-h-[85dvh] sm:rounded-[18px] sm:pb-0',
              defaultMaxWidth,
              extraClasses,
            )}
          >
            <div
              aria-hidden="true"
              className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-slate-200 sm:hidden"
            />
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 p-4 pr-3 sm:p-5">
              <h3 className="flex min-w-0 items-center gap-2.5 pr-2 text-lg font-extrabold leading-tight tracking-tight text-slate-900 break-words sm:text-xl">
                <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" />
                <span className="min-w-0 break-words">{title}</span>
              </h3>
              <button
                onClick={onClose}
                className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center`}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 sm:pb-6">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
