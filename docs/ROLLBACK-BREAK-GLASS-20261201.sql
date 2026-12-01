-- ROLLBACK — Passo 9.3 Break-glass. 01/12/2026
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- ATENCAO: remove tabela break_glass_audits e seus dados. Use apenas se confirmado.

begin;

drop function if exists public.app_break_glass_open(uuid, uuid, text, integer);
drop function if exists public.app_break_glass_close(uuid, uuid);
drop table if exists public.break_glass_audits cascade;

notify pgrst, 'reload schema';

commit;