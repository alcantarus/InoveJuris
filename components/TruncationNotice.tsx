'use client'

import { AlertTriangle } from 'lucide-react'

export function TruncationNotice({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 shadow-sm"
    >
      <AlertTriangle className="shrink-0 text-amber-600" size={20} />
      <p className="text-sm font-medium">{message}</p>
    </div>
  )
}
