-- ROLLBACK — Passo 9.4 LGPD. 01/12/2026
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- ATENCAO: remove tabela lgpd_consents e seus dados. Use apenas se confirmado.

begin;

drop function if exists public.app_lgpd_register_consent(uuid, text, text);
drop function if exists public.app_export_my_data(uuid);
drop function if exists public.app_my_access_report(uuid);
drop function if exists public.app_delete_my_data(uuid, text);
drop table if exists public.lgpd_consents cascade;

notify pgrst, 'reload schema';

commit;