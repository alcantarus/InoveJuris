-- DIAGNOSTICO: policies nas tabelas do portal indicador
select tablename, policyname, permissive, cmd, roles,
       left(coalesce(qual,''), 180) as qual,
       left(coalesce(with_check,''), 180) as with_check
from pg_policies
where schemaname='public'
  and tablename in ('contracts','clients','commission_payments','indicator_tokens','indicators','vw_portal_commission_details')
order by tablename, permissive, cmd, policyname;
