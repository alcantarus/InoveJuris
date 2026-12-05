import React from 'react';
import { LucideIcon, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePrivacyVersion } from '@/lib/usePrivacyVersion';

interface KPICardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  color?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate';
  className?: string;
  isVisible?: boolean;
  onToggleVisibility?: () => void;
}

export function KPICard({ 
  title, 
  value, 
  icon: Icon, 
  color = 'slate', 
  className,
  isVisible = true,
  onToggleVisibility
}: KPICardProps) {
  usePrivacyVersion();
  const colorClasses = {
    indigo: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    slate: 'bg-slate-50 text-slate-600',
  };

  return (
    <div className={cn("relative flex items-center gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06)] transition-all hover:shadow-lg sm:gap-4 sm:p-5", className)}>
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] sm:h-11 sm:w-11", colorClasses[color])}>
        <Icon className="h-5 w-5 sm:h-5 sm:w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 sm:text-[10.5px]">{title}</p>
          {onToggleVisibility && (
            <button 
              onClick={(e) => { e.preventDefault(); onToggleVisibility(); }}
              className="rounded p-1 text-slate-300 transition-all hover:bg-[#edf5ff] hover:text-blue-600"
              title={isVisible ? "Ocultar valor" : "Mostrar valor"}
            >
              {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
          )}
        </div>
        <p className={cn(
          "text-xl font-extrabold leading-tight tracking-tight text-slate-900 break-words transition-all duration-300 sm:text-2xl",
          !isVisible && "blur-md select-none"
        )}>
          {isVisible ? value : '••••••'}
        </p>
      </div>
    </div>
  );
}
