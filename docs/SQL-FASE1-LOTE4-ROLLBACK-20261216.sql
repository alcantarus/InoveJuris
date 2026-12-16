-- FASE 1 LOTE 4 — ROLLBACK. Financeiro e saude (doencas).
-- Restaura policies e grants do backup _fase1_backup_20261216 e remove os
-- triggers fase1. Colunas organization_id/environment e backfill FICAM
-- (apaga-los perderia o preenchimento; sao inofensivos para o codigo antigo).
-- ATENCAO: voltar reabre a RLS legada/permissiva; use so para desfazer
-- quebra de leitura legitima e reaplique o FORWARD corrigido em seguida.
begin;

do $$
begin
  if not exists (select 1 from public._fase1_backup_20261216 where fase='LOTE4') then
    raise exception 'Abortado: backup do LOTE4 nao encontrado (nada a desfazer).'; end if;
end $$;

-- ===== installments =====
drop trigger if exists _fase1_fill_org_env_trg on public.installments;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='installments'
  loop execute format('drop policy %I on public.installments', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:installments:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.installments for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.installments from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:installments'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.installments to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== payments =====
drop trigger if exists _fase1_fill_org_env_trg on public.payments;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='payments'
  loop execute format('drop policy %I on public.payments', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:payments:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.payments for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.payments from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:payments'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.payments to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== commission_payments =====
drop trigger if exists _fase1_fill_org_env_trg on public.commission_payments;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='commission_payments'
  loop execute format('drop policy %I on public.commission_payments', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:commission_payments:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.commission_payments for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.commission_payments from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:commission_payments'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.commission_payments to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== financial_transactions =====
drop trigger if exists _fase1_fill_org_env_trg on public.financial_transactions;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='financial_transactions'
  loop execute format('drop policy %I on public.financial_transactions', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:financial_transactions:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.financial_transactions for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.financial_transactions from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:financial_transactions'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.financial_transactions to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== financial_categories =====
drop trigger if exists _fase1_fill_org_env_trg on public.financial_categories;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='financial_categories'
  loop execute format('drop policy %I on public.financial_categories', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:financial_categories:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.financial_categories for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.financial_categories from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:financial_categories'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.financial_categories to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== bank_accounts =====
drop trigger if exists _fase1_fill_org_env_trg on public.bank_accounts;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='bank_accounts'
  loop execute format('drop policy %I on public.bank_accounts', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:bank_accounts:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.bank_accounts for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.bank_accounts from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:bank_accounts'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.bank_accounts to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== products =====
drop trigger if exists _fase1_fill_org_env_trg on public.products;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='products'
  loop execute format('drop policy %I on public.products', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:products:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.products for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.products from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:products'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.products to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== diseases =====
drop trigger if exists _fase1_fill_org_env_trg on public.diseases;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='diseases'
  loop execute format('drop policy %I on public.diseases', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:diseases:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.diseases for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.diseases from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:diseases'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.diseases to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== product_diseases =====
drop trigger if exists _fase1_fill_org_env_trg on public.product_diseases;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='product_diseases'
  loop execute format('drop policy %I on public.product_diseases', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:product_diseases:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.product_diseases for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.product_diseases from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:product_diseases'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.product_diseases to %I', r.privilege, r.grantee);
  end loop;
end $$;

-- ===== contract_diseases =====
-- Tabela opcional/legado: se nao existir neste banco, a secao e pulada
-- com NOTICE (guardians migraram para Parceiros; confirmado no Lote 1).
-- Se existir, aplica exatamente o mesmo isolamento das demais.
do $fase1guard$
begin
  if to_regclass('public.contract_diseases') is null then
    raise notice 'contract_diseases: tabela ausente; secao pulada.';
    return;
  end if;
  execute $fase1ddl$
drop trigger if exists _fase1_fill_org_env_trg on public.contract_diseases;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='contract_diseases'
  loop execute format('drop policy %I on public.contract_diseases', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:contract_diseases:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.contract_diseases for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.contract_diseases from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:contract_diseases'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.contract_diseases to %I', r.privilege, r.grantee);
  end loop;
end $$;
$fase1ddl$;
end
$fase1guard$;

-- ===== installment_history =====
drop trigger if exists _fase1_fill_org_env_trg on public.installment_history;
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='installment_history'
  loop execute format('drop policy %I on public.installment_history', r.policyname); end loop;
end $$;
-- Recria policies originais exatamente como salvas.
do $$
declare r record; v_cmd text; v_roles text;
begin
  for r in select definicao::jsonb as d from public._fase1_backup_20261216
           where fase='LOTE4' and objeto like 'policy:installment_history:%'
  loop
    v_cmd := case r.d->>'cmd' when 'ALL' then 'all' else lower(r.d->>'cmd') end;
    select string_agg(quote_ident(x), ', ') into v_roles
      from jsonb_array_elements_text(r.d->'roles') x;
    execute format('create policy %I on public.installment_history for %s to %s %s %s',
      r.d->>'name', v_cmd, coalesce(v_roles,'public'),
      case when r.d->>'qual' is not null then 'using ('||(r.d->>'qual')||')' else '' end,
      case when r.d->>'with_check' is not null then 'with check ('||(r.d->>'with_check')||')' else '' end);
  end loop;
end $$;
-- Restaura grants originais.
revoke all on table public.installment_history from anon, authenticated;
do $$
declare r record;
begin
  for r in select x->>'grantee' as grantee, x->>'privilege' as privilege
           from public._fase1_backup_20261216 b,
                jsonb_array_elements(b.definicao::jsonb) x
           where b.fase='LOTE4' and b.objeto='grants:installment_history'
             and x->>'grantee' in ('anon','authenticated')
  loop
    execute format('grant %s on table public.installment_history to %I', r.privilege, r.grantee);
  end loop;
end $$;

delete from public._fase1_backup_20261216 where fase='LOTE4';
notify pgrst, 'reload schema';
commit;
