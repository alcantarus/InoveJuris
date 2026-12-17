'use client'

import React from 'react'
import { X } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { BTN_ICON } from '@/lib/button-styles'

interface DrawerProps {
  isOpen: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  /** Rodapé fixo de ações (fica fora da área rolável). */
  footer?: React.ReactNode
}

export function Drawer({ isOpen, onClose, title, children, footer }: DrawerProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm"
          />
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 right-0 z-[101] flex w-full flex-col bg-white shadow-xl sm:max-w-md"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 p-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] sm:p-5 sm:pt-[max(1.25rem,env(safe-area-inset-top))]">
              <h3 className="flex min-w-0 items-center gap-2.5 text-[17px] font-extrabold sm:text-lg leading-tight tracking-tight text-slate-900">
                <span className="h-5 w-1 shrink-0 rounded-full bg-gradient-to-b from-blue-600 to-cyan-500" />
                <span className="truncate">{title}</span>
              </h3>
              <button
                onClick={onClose}
                className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center`}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">
              {children}
            </div>
            {footer && (
              <div className="shrink-0 border-t border-[#e3e8f2] bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
                {footer}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
