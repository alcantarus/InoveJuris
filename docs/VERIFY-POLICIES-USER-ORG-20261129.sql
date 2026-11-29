-- VERIFY (somente leitura) — diagnosticar policies de user_organizations
-- Item 4 / Fase 1. Nao altera nada. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- RLS ligado?
select relrowsecurity as rls_ativa,
       relforcerowsecurity as force_rls
  from pg_class
 where oid = 'public.user_organizations'::regclass;

-- Todas as policies da tabela, com definicao completa
select polname as policy,
       polcmd as comando,
       polpermissive as permissiva,
       polroles::text as roles,
       pg_get_expr(polqual, polrelid) as using_expr,
       pg_get_expr(polwithcheck, polrelid) as with_check_expr
  from pg_policy
 where polrelid = 'public.user_organizations'::regclass
 order by polname;

-- Contagem e comparacao com o esperado
select count(*) as policies_encontradas,
       4 as policies_esperadas
  from pg_policy
 where polrelid = 'public.user_organizations'::regclass;

-- Nomes esperados x encontrados
select expected.nome,
       case when found.nome is null then 'AUSENTE' else 'PRESENTE' end as situacao
  from (values
    ('members leem seus vinculos'),
    ('admins inserem vinculos'),
    ('admins alteram vinculos'),
    ('admins removem vinculos')
  ) as expected(nome)
  left join (
    select polname as nome from pg_policy
     where polrelid = 'public.user_organizations'::regclass
  ) as found on found.nome = expected.nome
 order by expected.nome;

rollback;
