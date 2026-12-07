-- ============================================================================
-- Fechamento das FKs restantes (08/12/2026)
-- 1) exclui overrides de permissão de usuários inexistentes (sem valor sem o pai)
-- 2) no histórico de prazos, anula apenas a referência pendente (mantém o JSON)
-- 3) cria as FKs
-- Executar dentro de transação; qualquer erro reverte tudo.
-- ============================================================================

begin;

delete from public.user_permission_overrides u
 where u.user_id is not null
   and not exists (select 1 from public.users us where us.id = u.user_id);

update public.process_deadline_history h
   set deadline_id = null
 where h.deadline_id is not null
   and not exists (select 1 from public.process_deadlines p where p.id = h.deadline_id);

update public.process_deadline_history h
   set process_id = null
 where h.process_id is not null
   and not exists (select 1 from public.processes p where p.id = h.process_id);

alter table public.process_deadline_history
  add constraint process_deadline_history_deadline_id_fkey
    foreign key (deadline_id) references public.process_deadlines(id) on delete set null,
  add constraint process_deadline_history_process_id_fkey
    foreign key (process_id) references public.processes(id) on delete set null;

alter table public.user_permission_overrides
  add constraint user_permission_overrides_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade;

commit;
