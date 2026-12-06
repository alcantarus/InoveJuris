'use client'

import React from 'react'
import { useAuth } from '@/lib/auth'
import { BTN_VARIANTS, type BtnVariant } from '@/lib/button-styles'

type BtnAcaoProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Chave CRUD exigida (ex.: "clients.create"). */
  slug?: string | null
  /** Se informado, basta ter uma das chaves. */
  anyOf?: Array<string | null | undefined>
  /** Exige superadministrador (independente da chave). */
  requireSuperadmin?: boolean
  /** "disable" desabilita e mostra title; "hide" remove do DOM. */
  mode?: 'disable' | 'hide'
  /** Mensagem quando sem permissão. */
  deniedTitle?: string
  /** Variante visual canônica (lib/button-styles). Ignorada se `className` vier. */
  variant?: BtnVariant
}

/**
 * Botão de ação guardado por permissão.
 * Fail-closed: sem permissão, desabilita ou oculta.
 */
export function BtnAcao({
  slug,
  anyOf,
  requireSuperadmin = false,
  mode = 'disable',
  deniedTitle = requireSuperadmin
    ? 'Apenas superadministradores podem executar esta ação'
    : 'Sem permissão para esta ação',
  variant,
  children,
  disabled,
  title,
  className,
  type = 'button',
  ...rest
}: BtnAcaoProps) {
  const { can, user } = useAuth()
  const allowed = requireSuperadmin
    ? user?.is_superadmin === true
    : anyOf && anyOf.length > 0
      ? anyOf.some((s) => can(s))
      : can(slug)

  if (!allowed && mode === 'hide') return null

  const isDenied = !allowed
  return (
    <button
      {...rest}
      type={type}
      className={className ?? (variant ? BTN_VARIANTS[variant] : undefined)}
      disabled={disabled || isDenied}
      title={isDenied ? deniedTitle : title}
      aria-disabled={disabled || isDenied || undefined}
    >
      {children}
    </button>
  )
}