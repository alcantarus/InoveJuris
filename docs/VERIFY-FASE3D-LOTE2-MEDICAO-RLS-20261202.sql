-- VERIFY / MEDIÇÃO — Fase 3D Lote 2 (RLS restritiva) — 02/12/2026
-- SOMENTE LEITURA. Não altera dados, policies, grants nem schema.
--
-- Objetivo: medir o estado atual de RLS/policies antes do piloto restritivo
-- (clients/contracts/processes). Responder:
--   - quais tabelas têm RLS, FORCE RLS, e colunas organization_id/environment;
--   - quais policies existem (permissive/restrictive, cmd, roles, qual, with_check);
--   - quantas tabelas são "só-permissivas" (sem policy RESTRICTIVE);
--   - detalhe completo das tabelas piloto: clients, contracts, processes.
--
-- Como usar:
--   1) Execute o arquivo INTEIRO no SQL Editor do Supabase.
--   2) Copie o JSON devolvido e cole na conversa.
--   3) A transação termina em ROLLBACK.

begin;

select jsonb_pretty(jsonb_build_object(
  'medido_em', now(),
  'escopo', 'Fase 3D Lote 2 — medição RLS restritiva',

  'resumo', (
    select jsonb_build_object(
      'tabelas_public_total', count(*),
      'tabelas_rls_enabled', count(*) filter (where c.relrowsecurity),
      'tabelas_force_rls', count(*) filter (where c.relforcerowsecurity),
      'tabelas_rls_sem_policies', count(*) filter (
        where c.relrowsecurity and not exists (
          select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
        )
      ),
      'tabelas_so_permissivas', count(*) filter (
        where c.relrowsecurity and exists (
          select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
        ) and not exists (
          select 1 from pg_policies p
           where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'RESTRICTIVE'
        )
      ),
      'tabelas_com_restrictive', count(*) filter (
        where exists (
          select 1 from pg_policies p
           where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'RESTRICTIVE'
        )
      )
    )
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
  ),

  'tabelas', (
    select coalesce(jsonb_agg(t order by t->>'tabela'), '[]'::jsonb)
    from (
      select jsonb_build_object(
        'tabela', c.relname,
        'rls_enabled', c.relrowsecurity,
        'force_rls', c.relforcerowsecurity,
        'tem_organization_id', exists (
          select 1 from information_schema.columns ic
           where ic.table_schema = 'public' and ic.table_name = c.relname and ic.column_name = 'organization_id'
        ),
        'tem_environment', exists (
          select 1 from information_schema.columns ic
           where ic.table_schema = 'public' and ic.table_name = c.relname and ic.column_name = 'environment'
        ),
        'policies_total', (
          select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
        ),
        'permissivas', (
          select count(*) from pg_policies p
           where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'PERMISSIVE'
        ),
        'restrictivas', (
          select count(*) from pg_policies p
           where p.schemaname = 'public' and p.tablename = c.relname and p.permissive = 'RESTRICTIVE'
        ),
        'cmds', (
          select coalesce(jsonb_agg(distinct p.cmd order by p.cmd), '[]'::jsonb)
          from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
        )
      ) as t
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    ) s
  ),

  'piloto_detalhe', (
    select coalesce(jsonb_agg(x order by x->>'tabela'), '[]'::jsonb)
    from (
      select jsonb_build_object(
        'tabela', c.relname,
        'rls_enabled', c.relrowsecurity,
        'force_rls', c.relforcerowsecurity,
        'colunas', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'coluna', ic.column_name,
            'tipo', ic.data_type,
            'is_nullable', ic.is_nullable
          ) order by ic.ordinal_position), '[]'::jsonb)
          from information_schema.columns ic
          where ic.table_schema = 'public' and ic.table_name = c.relname
        ),
        'policies', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'policyname', p.policyname,
            'permissive', p.permissive,
            'cmd', p.cmd,
            'roles', p.roles,
            'qual', p.qual,
            'with_check', p.with_check
          ) order by p.cmd, p.policyname), '[]'::jsonb)
          from pg_policies p
          where p.schemaname = 'public' and p.tablename = c.relname
        )
      ) as x
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname in ('clients', 'contracts', 'processes')
    ) s
  ),

  'piloto_relacionadas', (
    -- Tabelas que costumam ser tocadas junto com clients/contracts/processes
    select coalesce(jsonb_agg(x order by x->>'tabela'), '[]'::jsonb)
    from (
      select jsonb_build_object(
        'tabela', c.relname,
        'rls_enabled', c.relrowsecurity,
        'force_rls', c.relforcerowsecurity,
        'tem_organization_id', exists (
          select 1 from information_schema.columns ic
           where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='organization_id'
        ),
        'tem_environment', exists (
          select 1 from information_schema.columns ic
           where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='environment'
        ),
        'policies', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'policyname', p.policyname,
            'permissive', p.permissive,
            'cmd', p.cmd,
            'roles', p.roles,
            'qual', p.qual,
            'with_check', p.with_check
          ) order by p.cmd, p.policyname), '[]'::jsonb)
          from pg_policies p where p.schemaname='public' and p.tablename=c.relname
        )
      ) as x
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname in (
          'client_contacts','client_documents','client_onboarding_tokens',
          'contract_beneficiaries','contract_payments','contract_installments',
          'process_movements','process_publications','process_deadlines',
          'process_documents','process_parties','process_lawyers','process_audiences'
        )
    ) s
  )
)) as medicao;

rollback;