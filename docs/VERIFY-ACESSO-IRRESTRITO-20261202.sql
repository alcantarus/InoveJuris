-- VERIFY — ACESSO IRRESTRITO: Administrador e Anderson (somente leitura) — 02/12/2026
-- Rode ANTES (PENDENTE) e DEPOIS (OK) do FORWARD-ACESSO-IRRESTRITO.
-- Uma linha, duas chaves: usuarios (detalhe) e medicao (gate).
-- "empresas" mostra os vinculos ativos: se producao vier vazia, falta vinculo
-- (a flag sozinha nao cria membership).

select jsonb_build_object(
  'usuarios', coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'email', u.email,
               'nome', u.name,
               'superadmin', coalesce(u.is_superadmin, false),
               'producao', coalesce(u."canAccessProdEnv", false),
               'homologacao', coalesce(u."canAccessTestEnv", false),
               'empresas', coalesce((
                 select jsonb_agg(o.name order by o.name)
                   from public.user_organizations uo
                   join public.organizations o on o.id = uo.organization_id
                  where uo.user_id = u.id and uo.is_active
               ), '[]'::jsonb)
             ) order by u.name
           )
      from public.users u
     where lower(btrim(u.email)) in ('admin@admin.com', 'alcantarus@gmail.com')
  ), '[]'::jsonb),
  'medicao', case
    when (
      select count(*)
        from public.users
       where lower(btrim(email)) in ('admin@admin.com', 'alcantarus@gmail.com')
         and coalesce(is_superadmin, false)
         and coalesce("canAccessProdEnv", false)
         and coalesce("canAccessTestEnv", false)
    ) = 2
    then 'OK'
    else 'PENDENTE'
  end
) as medicao;
