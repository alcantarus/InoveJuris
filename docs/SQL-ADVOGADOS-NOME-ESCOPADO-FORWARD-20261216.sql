-- ADVOGADOS — NOME ESCOPADO: FORWARD (16/12/2026).
-- Preenche lawyers.name (escopo organization+environment) a partir do
-- nome atual em users.name, só onde o registro ainda não tem nome
-- próprio. NÃO altera public.users: o nome de login continua global e
-- intocado; a partir daqui, editar advogado grava só em lawyers.name,
-- então homologação e produção divergem sem vazar um para o outro.
-- Backup dos registros tocados para o ROLLBACK. Transação única.
begin;

create table if not exists public._advogados_nome_backup_20261216 (
  lawyer_id bigint primary key,
  environment text,
  organization_id uuid,
  nome_anterior text,
  nome_backfill text not null,
  backed_up_at timestamptz not null default now()
);

insert into public._advogados_nome_backup_20261216
  (lawyer_id, environment, organization_id, nome_anterior, nome_backfill)
select l.id, l.environment, l.organization_id, l.name, btrim(u.name)
  from public.lawyers l
  join public.users u on u.id = l.user_id
 where (l.name is null or btrim(l.name) = '')
   and u.name is not null and btrim(u.name) <> ''
on conflict (lawyer_id) do nothing;

update public.lawyers l
   set name = b.nome_backfill
  from public._advogados_nome_backup_20261216 b
 where b.lawyer_id = l.id
   and (l.name is null or btrim(l.name) = '');

commit;
