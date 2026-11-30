-- Diagnostico somente leitura do convite de membro (01/12/2026).
-- Rode no SQL Editor do Supabase e cole apenas oresultado das consultas 1 e 2.
-- Nenhuma credencial e nenhum dado de negocio e alterado.

-- 1) Tipo das colunas de audit_logs usadas pela RPC de convite.
select
  column_name,
  data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'audit_logs'
  and column_name in ('table_name', 'record_id', 'action', 'performed_by',
                      'environment', 'new_data', 'performed_at', 'organization_id')
order by ordinal_position;

-- 2) Assinatura/definicao da RPC de convite (confere se a verso viva bate com o FORWARD).
select
  p.proname,
  pg_get_function_arguments(p.oid) as argumentos,
  pg_get_functiondef(p.oid) as definicao
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'app_org_invite_member';

-- 3) Sessoes ativas recentes (somente ids/ambiente, sem dados sensiveis).
select
  id,
  user_id,
  organization_id,
  environment,
  login_at,
  logout_at
from public.user_sessions
where logout_at is null
order by login_at desc
limit 10;
