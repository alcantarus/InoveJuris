import React from 'react';
import { LucideIcon } from 'lucide-react';

interface ModuleHeaderProps {
  title: string;
  description: string;
  icon: LucideIcon;
}

export const ModuleHeader = ({ title, description, icon: Icon }: ModuleHeaderProps) => {
  return (
    <div className="mb-4 sm:mb-8">
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
        InoveJuris <span className="text-slate-300">/</span>{' '}
        <span className="text-slate-500">{title}</span>
      </div>
      <div className="mb-1.5 flex items-start gap-3 sm:items-center">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
          <Icon size={21} />
        </div>
        <h1 className="min-w-0 break-words text-[20px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-3xl">
          {title}
        </h1>
      </div>
      <p className="break-words text-[13px] text-slate-500 sm:text-base">{description}</p>
    </div>
  );
};
