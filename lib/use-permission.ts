'use client'

import { useAuth } from './auth'

/** Retorna true se o usuário atual pode executar a chave CRUD informada. */
export function useCan(slug?: string | null): boolean {
  const { can } = useAuth()
  return can(slug)
}

/** Retorna true se o usuário pode executar ao menos uma das chaves. */
export function useCanAny(slugs?: Array<string | null | undefined>): boolean {
  const { can } = useAuth()
  if (!slugs || slugs.length === 0) return true
  return slugs.some((s) => can(s))
}