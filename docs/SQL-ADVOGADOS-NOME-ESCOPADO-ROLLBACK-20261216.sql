-- ADVOGADOS — NOME ESCOPADO: ROLLBACK (16/12/2026).
-- Desfaz só o backfill: volta lawyers.name ao valor anterior (nulo) nos
-- registros que o FORWARD preencheu e que ainda têm o nome do backfill.
-- Nome editado depois do FORWARD não é tocado. public.users intocado.
begin;

update public.lawyers l
   set name = b.nome_anterior
  from public._advogados_nome_backup_20261216 b
 where b.lawyer_id = l.id
   and l.name = b.nome_backfill;

commit;
