-- VERIFY (somente leitura) — medir vínculos legados antes de qualquer backfill
-- Item 4 / Fase 0. Nao executar UPDATE/DELETE. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as medido_em;

-- Organizacoes catalogo (sem environment, por desenho)
select id, name, is_demo
  from public.organizations
 order by is_demo desc, name;

-- Vinculos atuais com usuarios e organizacoes
select uo.id,
       uo.user_id,
       u.email,
       uo.organization_id,
       o.name as organizacao,
       o.is_demo,
       uo.role_id,
       uo.created_at
  from public.user_organizations uo
  left join public.users u on u.id = uo.user_id
  left join public.organizations o on o.id = uo.organization_id
 order by uo.user_id, uo.created_at;

-- Distribuicao de role_id legado
select role_id, count(*) as quantidade
  from public.user_organizations
 group by role_id
 order by role_id;

-- Colunas ja existentes (para decidir o que o FORWARD precisa adicionar)
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'user_organizations'
 order by ordinal_position;

select column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public' and table_name = 'user_sessions'
   and column_name = 'organization_id';

rollback;
