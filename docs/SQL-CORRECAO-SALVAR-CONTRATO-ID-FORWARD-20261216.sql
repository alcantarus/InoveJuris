-- ============================================================================
-- CORREÇÃO MÍNIMA SALVAR CONTRATO — ID NULO (23502) — FORWARD
-- ----------------------------------------------------------------------------
-- Para rodar JÁ, antes do SQL de segurança Contratos/GPS pendente.
--
-- Problema: a função vigente faz jsonb_populate_record, força
-- v_contract.id := null / v_row.id := null e insere a linha inteira com
-- values (v_contract.*) / values (v_row.*). NULL explícito anula
-- sequence/identity/default: installments.id viola NOT NULL (23502).
-- Omitir id do payload NÃO resolve, porque a própria função o anula.
--
-- Correção mínima e segura: reescreve SÓ os dois INSERTs da função
-- vigente para lista explícita de colunas gerada do catálogo:
--   * id e colunas geradas ficam FORA do INSERT (banco gera o id);
--   * toda outra coluna com DEFAULT entra como
--     coalesce(valor_da_linha, default_do_banco), para NULL explícito
--     nunca anular o padrão (created_at, status, amountPaid etc.);
--   * nenhuma regra de negócio, permissão, escopo environment +
--     organization_id, idempotência ou grant é alterada.
-- A definição anterior fica em
-- public._correcao_salvar_contrato_id_backup_20261216 (sem acesso de
-- public/anon/authenticated) para o ROLLBACK mínimo.
--
-- Idempotente e sem rebaixar segurança: se a correção já estiver aplicada
-- ou se o SQL de segurança (allowlist, INSERT explícito sem id) já tiver
-- sido aplicado, este arquivo é no-op. Se a função estiver numa versão
-- desconhecida, aborta sem alterar nada — nesse caso aplique direto o
-- SQL de segurança Contratos/GPS.
--
-- Depois deste FORWARD: rode o VERIFY de novo, teste salvar contrato
-- novo e editar contrato com parcela nova, e siga a ordem combinada:
-- SQL segurança Contratos/GPS (VERIFY -> FORWARD -> VERIFY), depois
-- SQL Banco. O SQL de segurança substitui esta função pela allowlist e
-- mantém INSERT explícito sem id/created_at.
-- ============================================================================
begin;

do $$
declare
  v_sig constant text :=
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)';
  v_oid oid;
  v_def text;
  v_patched text;
  v_contract_cols text;
  v_contract_vals text;
  v_installment_cols text;
  v_installment_vals text;
begin
  v_oid := to_regprocedure('public.' || v_sig);
  if v_oid is null then
    raise exception 'Abortado: % ausente. Nada foi alterado.', v_sig;
  end if;
  v_def := pg_get_functiondef(v_oid);

  -- Já corrigido (este FORWARD) ou já endurecido (SQL de segurança):
  -- no-op, nunca rebaixa a função.
  if v_def like '%correcao-salvar-contrato-id-20261216%' then
    raise notice 'Correção do id já aplicada em %. Nada a fazer.', v_sig;
    return;
  end if;
  if v_def not ilike '%jsonb_populate_record%'
     and v_def ~ 'insert into public\.contracts \(\s*client_id'
     and v_def ~ 'insert into public\.installments \(\s*contract_id' then
    raise notice 'SQL de segurança já aplicado em % (INSERT explícito sem id). Nada a fazer.', v_sig;
    return;
  end if;

  -- Só corrige a versão conhecida e provada pelo erro 23502.
  if v_def not like '%v_contract.id := null%'
     or v_def not like '%insert into public.contracts values (v_contract.*) returning id into v_contract_id;%'
     or v_def not like '%v_row.id := null%'
     or v_def not like '%insert into public.installments values (v_row.*);%' then
    raise exception 'Abortado: % está numa versão desconhecida. Nada foi alterado; aplique o SQL de segurança Contratos/GPS.', v_sig;
  end if;

  -- Sem sequence/default no id, omitir a coluna não geraria valor:
  -- aborta em vez de trocar um erro por outro.
  if pg_get_serial_sequence('public.contracts', 'id') is null
     and not exists (select 1 from information_schema.columns
                      where table_schema = 'public'
                        and table_name = 'contracts'
                        and column_name = 'id'
                        and (is_identity = 'YES'
                             or column_default is not null)) then
    raise exception 'Abortado: contracts.id sem sequence/identity/default. Nada foi alterado.';
  end if;
  if pg_get_serial_sequence('public.installments', 'id') is null
     and not exists (select 1 from information_schema.columns
                      where table_schema = 'public'
                        and table_name = 'installments'
                        and column_name = 'id'
                        and (is_identity = 'YES'
                             or column_default is not null)) then
    raise exception 'Abortado: installments.id sem sequence/identity/default. Nada foi alterado.';
  end if;

  -- Backup da definição imediatamente anterior (para o ROLLBACK mínimo).
  -- Criado só depois das guardas: no-op não cria nem altera nada.
  execute $backup$
    create table if not exists public._correcao_salvar_contrato_id_backup_20261216 (
      objeto text primary key,
      definicao text not null,
      criado_em timestamptz not null default now()
    );
    revoke all on table public._correcao_salvar_contrato_id_backup_20261216
      from public, anon, authenticated;
  $backup$;
  execute $backup$
    insert into public._correcao_salvar_contrato_id_backup_20261216
      (objeto, definicao)
    values ($1, $2)
    on conflict (objeto) do update
      set definicao = excluded.definicao, criado_em = now()
  $backup$ using v_sig, v_def;

  -- Lista explícita do catálogo: fora id e coluna gerada; coluna com
  -- DEFAULT usa coalesce(linha, default) para NULL não anular o padrão.
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
         string_agg(
           case when d.adbin is not null then
             format('coalesce((v_contract).%I, (%s)::%s)',
                    a.attname,
                    pg_get_expr(d.adbin, d.adrelid),
                    format_type(a.atttypid, a.atttypmod))
           else format('(v_contract).%I', a.attname) end,
           ', ' order by a.attnum)
    into v_contract_cols, v_contract_vals
    from pg_attribute a
    left join pg_attrdef d
      on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = 'public.contracts'::regclass
     and a.attnum > 0 and not a.attisdropped
     and a.attname <> 'id' and a.attgenerated = '';

  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
         string_agg(
           case when d.adbin is not null then
             format('coalesce((v_row).%I, (%s)::%s)',
                    a.attname,
                    pg_get_expr(d.adbin, d.adrelid),
                    format_type(a.atttypid, a.atttypmod))
           else format('(v_row).%I', a.attname) end,
           ', ' order by a.attnum)
    into v_installment_cols, v_installment_vals
    from pg_attribute a
    left join pg_attrdef d
      on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = 'public.installments'::regclass
     and a.attnum > 0 and not a.attisdropped
     and a.attname <> 'id' and a.attgenerated = '';

  if v_contract_cols is null or v_installment_cols is null then
    raise exception 'Abortado: catálogo de contracts/installments vazio. Nada foi alterado.';
  end if;

  v_patched := replace(v_def, 'v_contract.id := null;',
    '-- correcao-salvar-contrato-id-20261216: id fora do INSERT, banco gera.');
  v_patched := replace(v_patched,
    'insert into public.contracts values (v_contract.*) returning id into v_contract_id;',
    format('insert into public.contracts (%s) values (%s) returning id into v_contract_id;',
           v_contract_cols, v_contract_vals));
  v_patched := replace(v_patched, 'v_row.id := null;',
    '-- correcao-salvar-contrato-id-20261216: id fora do INSERT, banco gera.');
  v_patched := replace(v_patched,
    'insert into public.installments values (v_row.*);',
    format('insert into public.installments (%s) values (%s);',
           v_installment_cols, v_installment_vals));

  if v_patched like '%values (v_contract.*)%'
     or v_patched like '%values (v_row.*)%'
     or v_patched like '%v_contract.id := null%'
     or v_patched like '%v_row.id := null%'
     or v_patched not like '%correcao-salvar-contrato-id-20261216%' then
    raise exception 'Abortado: reescrita dos INSERTs não conferiu. Nada foi alterado.';
  end if;

  execute v_patched;

  -- Verify embutido da definição gravada.
  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def like '%values (v_contract.*)%'
     or v_def like '%values (v_row.*)%'
     or v_def not like '%correcao-salvar-contrato-id-20261216%' then
    raise exception 'Verify falhou: % ainda insere id nulo/linha inteira.', v_sig;
  end if;
  if has_table_privilege('anon',
       'public._correcao_salvar_contrato_id_backup_20261216', 'select')
     or has_table_privilege('authenticated',
       'public._correcao_salvar_contrato_id_backup_20261216', 'select') then
    raise exception 'Verify falhou: backup da correção acessível por anon/authenticated.';
  end if;
end $$;

commit;
-- Depois: VERIFY de novo (correcao_id_aplicada = true), salvar contrato
-- novo em homologação e depois produção, e seguir para o SQL de
-- segurança Contratos/GPS na ordem combinada.
