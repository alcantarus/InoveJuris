import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreVertical, Gift, User, Edit2, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN_ICON } from '@/lib/button-styles';

export function ClientActions({ client, onEdit, onDelete, onBirthday }: { client: any, onEdit: () => void, onDelete: () => void, onBirthday: () => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}>
          <MoreVertical size={18} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="z-50 max-w-[calc(100vw-2rem)] min-w-[200px] rounded-xl border border-slate-100 bg-white p-2 shadow-lg md:min-w-[160px]">
          <DropdownMenu.Item onClick={onBirthday} className="flex min-h-[44px] items-center gap-2 px-2 py-2 text-sm md:min-h-0 text-slate-600 hover:bg-slate-50 rounded-lg cursor-pointer">
            <Gift size={16} /> Card Aniversário
          </DropdownMenu.Item>
          <DropdownMenu.Item onClick={() => window.location.href = `/clientes/${client.id}`} className="flex min-h-[44px] items-center gap-2 px-2 py-2 text-sm md:min-h-0 text-slate-600 hover:bg-slate-50 rounded-lg cursor-pointer">
            <User size={16} /> Ver Perfil
          </DropdownMenu.Item>
          <DropdownMenu.Item onClick={onEdit} className="flex min-h-[44px] items-center gap-2 px-2 py-2 text-sm md:min-h-0 text-slate-600 hover:bg-slate-50 rounded-lg cursor-pointer">
            <Edit2 size={16} /> Editar
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="h-[1px] bg-slate-100 my-1" />
          <DropdownMenu.Item onClick={onDelete} className="flex min-h-[44px] items-center gap-2 px-2 py-2 text-sm md:min-h-0 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer">
            <Trash2 size={16} /> Excluir
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
