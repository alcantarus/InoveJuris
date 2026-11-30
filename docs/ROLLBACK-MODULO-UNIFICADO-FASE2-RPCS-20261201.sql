-- ROLLBACK — RPCs da Fase 2. Remove somente as 7 RPCs novas.
-- Preserva o backup e todo o resto do banco.

begin;

drop function if exists public.app_unified_preview(uuid,bigint,uuid);
drop function if exists public.app_unified_set_access(uuid,bigint,uuid,text[],text[]);
drop function if exists public.app_unified_access(uuid,uuid);
drop function if exists public.app_unified_save_profile(uuid,bigint,text,text,text,text[]);
drop function if exists public.app_unified_profiles(uuid);
drop function if exists public.app_unified_save_company(uuid,uuid,text,boolean);
drop function if exists public.app_unified_companies(uuid);

commit;
