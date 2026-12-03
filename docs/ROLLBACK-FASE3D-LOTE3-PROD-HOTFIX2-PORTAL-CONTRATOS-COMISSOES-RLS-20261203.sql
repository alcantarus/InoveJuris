-- ROLLBACK — Hotfix2 Fase 3D Lote 3: portal indicador contracts/commission_payments — 03/12/2026
-- Restaura as definições capturadas no backup antes do FORWARD hotfix2.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $rb$
declare
  r record;
  v_roles text;
begin
  for r in
    select distinct on (tabela, policyname, cmd)
      tabela, policyname, cmd, definicao
    from public.backup_fase3d_lote3_prod_hotfix2_portal_ctr_cp_20261203
    order by tabela, policyname, cmd, capturado_em desc, id desc
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tabela);

    select string_agg(quote_ident(x), ', ')
      into v_roles
    from jsonb_array_elements_text((r.definicao::jsonb)->'roles') as x;
    v_roles := coalesce(v_roles, 'public');

    execute format(
      'create policy %I on public.%I as %s for %s to %s using (%s)%s',
      r.policyname,
      r.tabela,
      case when coalesce((r.definicao::jsonb)->>'permissive','PERMISSIVE') = 'RESTRICTIVE' then 'restrictive' else 'permissive' end,
      lower(coalesce((r.definicao::jsonb)->>'cmd','select')),
      v_roles,
      coalesce(nullif((r.definicao::jsonb)->>'qual',''), 'true'),
      case when (r.definicao::jsonb)->>'with_check' is not null and (r.definicao::jsonb)->>'with_check' <> ''
        then format(' with check (%s)', (r.definicao::jsonb)->>'with_check')
        else ''
      end
    );
  end loop;
end
$rb$;

notify pgrst, 'reload schema';

commit;
