-- ROLLBACK — FASE 3, PARTE 3: devolve o helper de RLS ao estado anterior.
-- Restaura a definicao salva em backup_fase3_rls_20261201.
-- Nao mexe em policies, dados, flags.

begin;

do $rb$
declare v_def text;
begin
  select definicao into v_def
    from public.backup_fase3_rls_20261201
   order by id
   limit 1;

  if v_def is null or btrim(v_def) = '' then
    raise exception 'Abortado: backup da definicao do helper nao encontrado.';
  end if;

  execute v_def;
end
$rb$;

notify pgrst, 'reload schema';

commit;
