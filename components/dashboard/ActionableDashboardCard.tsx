import React from 'react';
import { cn } from '@/lib/utils';
import { BTN_OUTLINE } from '@/lib/button-styles';

interface ActionableItem {
  id: string | number;
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction: () => void;
}

interface ActionableDashboardCardProps {
  title: string;
  items: ActionableItem[];
  emptyMessage: string;
  icon: React.ElementType;
  className?: string;
}

export const ActionableDashboardCard: React.FC<ActionableDashboardCardProps> = ({
  title,
  items,
  emptyMessage,
  icon: Icon,
  className
}) => {
  return (
    <div className={cn("bg-white p-3.5 rounded-3xl border border-slate-200 shadow-sm sm:p-6", className)}>
      <div className="flex items-center gap-2.5 mb-4 sm:gap-3 sm:mb-6">
        <div className="p-2 bg-slate-100 rounded-xl text-slate-600">
          <Icon size={20} />
        </div>
        <h3 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">{title}</h3>
      </div>
      
      {items.length === 0 ? (
        <p className="text-sm text-slate-500 italic">{emptyMessage}</p>
      ) : (
        <div className="space-y-3 sm:space-y-4">
          {items.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-100 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-slate-900">{item.title}</p>
                <p className="break-words text-xs text-slate-500">{item.subtitle}</p>
              </div>
              <button 
                onClick={item.onAction}
                className={`${BTN_OUTLINE} min-h-[44px] shrink-0 sm:min-h-0`}
              >
                {item.actionLabel}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
