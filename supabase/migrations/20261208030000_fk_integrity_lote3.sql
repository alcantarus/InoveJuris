-- ============================================================================
-- Fechamento das FKs restantes - opcao 1 (08/12/2026)
-- 1) exclui overrides de permissao de usuarios inexistentes;
-- 2) exclui as linhas de historico de prazos penduradas em prazos/processos
--    ja excluidos (as colunas sao NOT NULL, nao podem ser anuladas);
-- 3) cria as FKs com ON DELETE CASCADE (o filho nao sobrevive ao pai).
-- Transacao unica: qualquer erro reverte tudo.
-- ============================================================================

begin;

delete from public.user_permission_overrides u
 where u.user_id is not null
   and not exists (select 1 from public.users us where us.id = u.user_id);

delete from public.process_deadline_history h
 where (h.deadline_id is not null
        and not exists (select 1 from public.process_deadlines p where p.id = h.deadline_id))
    or (h.process_id is not null
        and not exists (select 1 from public.processes p where p.id = h.process_id));

alter table public.process_deadline_history
  add constraint process_deadline_history_deadline_id_fkey
    foreign key (deadline_id) references public.process_deadlines(id) on delete cascade,
  add constraint process_deadline_history_process_id_fkey
    foreign key (process_id) references public.processes(id) on delete cascade;

alter table public.user_permission_overrides
  add constraint user_permission_overrides_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade;

commit;
