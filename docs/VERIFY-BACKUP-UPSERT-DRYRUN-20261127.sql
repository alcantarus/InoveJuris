-- VERIFY - dry run do upsert de backup_status (NAO persiste nada)
-- 27/11/2026
--
-- Ambiente declarado: production (banco unico).
-- Reproduz exatamente o upsert da rota /api/backup/generate, devolve a linha
-- resultante e desfaz tudo com ROLLBACK. Se der erro, o erro revela a causa
-- da falha silenciosa da rota.
-- Nao imprime tokens nem valores sensiveis.

begin;

insert into public.system_settings (key, value, environment, organization_id)
values (
  'backup_status',
  '{"last_backup_date":"2026-11-27T00:00:00Z","status":"SUCCESS","error_message":null}'::jsonb,
  'production',
  'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid
)
on conflict (key, environment, organization_id) do update
set value = excluded.value, updated_at = now()
returning
  key,
  environment,
  jsonb_typeof(value) as tipo_valor,
  value ->> 'status' as status_extraido,
  updated_at;

rollback;
