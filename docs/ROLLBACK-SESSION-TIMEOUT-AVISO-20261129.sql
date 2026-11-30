-- ROLLBACK — Item 4 / aviso de inatividade em producao
-- Volta o aviso de 5 para 1 minuto, mantendo o logout em 10 minutos.
-- Nao altera o ambiente de teste nem dados de negocio.
-- O backup em public.backup_session_timeout_20261129 e preservado.
-- REPLICA IDENTITY FULL, aplicada pelo FORWARD, NAO e revertida: sem ela
-- qualquer UPDATE futuro em system_settings volta a falhar com 55000.

begin;

update public.system_settings
   set value = jsonb_set(
                 jsonb_set(value, '{warning_seconds}', '60'::jsonb),
                 '{warning_minutes}', '1'::jsonb
               )
 where key = 'session_timeout'
   and environment = 'production'
   and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid;

commit;
