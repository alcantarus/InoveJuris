-- ============================================================================
-- CORREÇÃO MÍNIMA SALVAR CONTRATO — PARCELA DUPLICADA (23505) — FORWARD
-- ----------------------------------------------------------------------------
-- Para rodar JÁ, depois da correção do id nulo e antes do SQL de
-- segurança Contratos/GPS pendente (que já traz a mesma correção).
--
-- Erro provado: duplicate key (contract_id, "installmentNumber")=(118,1)
-- em uq_installments_contract_number; a parcela existente estava
-- 'Prorrogada'. A primeira versão deste FORWARD abortou com
-- "reescrita da função não conferiu" e nada foi alterado: ela casava
-- trechos de várias linhas com replace() exato, e a definição viva
-- (pg_get_functiondef) pode vir com CRLF/espaçamento/casts diferentes
-- do arquivo. Esta versão normaliza CRLF e aplica cada trecho por
-- regexp_replace tolerante a espaço/quebra/cast, conferindo âncora por
-- âncora: se alguma não casar, aborta NOMEANDO a âncora, sem alterar
-- nada — nesse caso rode o VERIFY e envie a última linha (âncoras +
-- definição completa) para fechar sem chute.
--
-- Status de parcela que o sistema já trata (conferidos no código:
-- lib/utils.ts formatInstallmentStatus, lib/cashflow-home.ts
-- FORECAST_STATUSES e as RPCs da Fase 2/Contratos):
--   abertos substituíveis na edição, só honorário sem pagamento e
--   fora do pacote: Aberto, Atrasada, Prorrogada/Prorrogado,
--   Estornado/Estornada, Parcial, Antecipado/Antecipada;
--   preservados sempre (número reservado, nunca apagados aqui):
--   Quitado/Quitada, Cancelada/Cancelado, Reabsorvida, Paga/Pago,
--   qualquer parcela com pagamento, GPS (gps_reembolso) e excedente.
-- Causas fechadas:
--   1. Edição substituía só honorário status='Aberto': um honorário
--      Atrasada/Prorrogada nº 1 ficava e o novo nº 1 colidia.
--   2. Número é único entre TODOS os tipos: GPS/excedente/paga mantida
--      reserva o número; honorário novo no mesmo número colidia.
--   3. Hash de idempotência incluía created_at do navegador: retry com
--      a mesma chave virava "dados diferentes" em vez de devolver o
--      mesmo contrato.
-- Correção: honorário aberto substituído em qualquer status aberto sem
-- pagamento; números ocupados por linhas que ficam são reservados e
-- parcela nova/aberta renumerável cai no próximo livre (troca via -id,
-- sem colisão transitória); paga/GPS/excedente/quitada/cancelada
-- preserva id e número; created_at fora do hash. Nenhum dado é apagado
-- além do honorário aberto já substituído pelo desenho da edição.
-- Escopo environment + organization_id, permissão e grants intactos
-- (CREATE OR REPLACE sobre a mesma assinatura preserva a ACL).
-- Idempotente; no-op se a correção já estiver aplicada; aborta sem
-- alterar nada em versão desconhecida ou sem a correção do id.
--
-- Regressão 55000 (record "v_existing_inst" is not assigned yet): a
-- versão já aplicada lia a parcela existente num record; em parcela
-- nova o record nunca era atribuído e acessar campo na condição
-- derrubava a função, mesmo com v_has_existing tratado. Esta versão
-- também corrige a função JÁ aplicada (âncoras 8-11), trocando o
-- record por escalares inicializados a cada parcela; o mesmo vale
-- para v_existing_contract da versão de segurança. Sem record
-- indeterminado, parcela nova segue o caminho de número livre.
-- ============================================================================
begin;

do $$
declare
  v_sig constant text :=
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)';
  v_oid oid;
  v_def text;
  v_patched text;
  v_before text;
  v_missing text := '';
begin
  v_oid := to_regprocedure('public.' || v_sig);
  if v_oid is null then
    raise exception 'Abortado: % ausente. Nada foi alterado.', v_sig;
  end if;
  v_def := pg_get_functiondef(v_oid);

  if v_def like '%correcao-parcela-duplicada-record-20261216%' then
    raise notice 'Correção da parcela duplicada (55000) já aplicada em %. Nada a fazer.', v_sig;
    return;
  end if;
  -- Normaliza a definição viva antes de casar âncoras: CRLF/CR do
  -- arquivo colado no Supabase vira LF. Só o texto da função muda de
  -- quebra de linha; nenhuma regra é alterada por esta normalização.
  v_patched := replace(replace(v_def, E'\r\n', E'\n'), E'\r', E'\n');

  if v_patched like '%correcao-parcela-duplicada-20261216%' then
    -- Função já corrigida do 23505, mas com o 55000 do record.
    -- Âncoras 8-11 nomeadas; 11 só existe na versão de segurança.
    if v_patched !~ 'v_existing_inst\s+record\s*;' then
      v_missing := v_missing || ' [8-declaracao-v_existing_inst-record]';
    end if;
    if v_patched !~ 'select\s+\*\s+into\s+v_existing_inst\s+from\s+public\.installments' then
      v_missing := v_missing || ' [9-select-v_existing_inst]';
    end if;
    if v_patched !~ 'v_existing_inst\.' then
      v_missing := v_missing || ' [10-campos-v_existing_inst]';
    end if;
    if v_patched not ilike '%jsonb_populate_record%'
       and (v_patched !~ 'v_existing_contract\s+record\s*;'
            or v_patched !~ 'select\s+\*\s+into\s+v_existing_contract\s+from\s+public\.contracts'
            or v_patched !~ 'v_existing_contract\.status') then
      v_missing := v_missing || ' [11-v_existing_contract-record]';
    end if;
    if v_missing <> '' then
      raise exception 'Abortado: % está numa versão desconhecida; âncoras ausentes:%. Nada foi alterado; rode o VERIFY e envie a última linha (âncoras + definição).', v_sig, v_missing;
    end if;

    execute $backup$
      create table if not exists public._correcao_parcela_duplicada_backup_20261216 (
        objeto text primary key,
        definicao text not null,
        criado_em timestamptz not null default now()
      );
      revoke all on table public._correcao_parcela_duplicada_backup_20261216
        from public, anon, authenticated;
    $backup$;
    -- Backup da versão com 55000 em chave própria: o backup original
    -- (antes do 23505) continua intacto para o rollback mínimo.
    execute $backup$
      insert into public._correcao_parcela_duplicada_backup_20261216
        (objeto, definicao)
      values ($1, $2)
      on conflict (objeto) do update
        set definicao = excluded.definicao, criado_em = now()
    $backup$ using v_sig || '#record-55000', v_def;

    -- 8) Declaração: record vira escalares inicializados (null).
    v_before := v_patched;
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\s+record\s*;',
      'v_existing_kind text; v_existing_amount_paid numeric;'
      || E'\n  v_existing_is_excess boolean; v_existing_status text;'
      || E'\n  v_existing_number int; v_existing_amount numeric;'
      || E'\n  v_existing_due_date timestamp with time zone;'
      || E'\n  v_existing_guide_id bigint; v_existing_awaiting_benefit boolean;'
      || E'\n  -- correcao-parcela-duplicada-record-20261216' || E'\n  ');
    if v_patched = v_before then
      raise exception 'Abortado: âncora 8-declaracao-v_existing_inst-record não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;

    -- 9) Leitura: select * into record vira select de colunas into
    --    escalares (sem linha, escalares ficam null, nunca 55000).
    v_before := v_patched;
    v_patched := regexp_replace(v_patched,
      'select\s+\*\s+into\s+v_existing_inst\s+from\s+public\.installments',
      'select kind, "amountPaid", is_excess, status, "installmentNumber",'
      || E'\n             amount, "dueDate", gps_guide_id, awaiting_benefit'
      || E'\n        into v_existing_kind, v_existing_amount_paid, v_existing_is_excess,'
      || E'\n             v_existing_status, v_existing_number, v_existing_amount,'
      || E'\n             v_existing_due_date, v_existing_guide_id,'
      || E'\n             v_existing_awaiting_benefit'
      || E'\n        from public.installments', 'g');
    if v_patched = v_before then
      raise exception 'Abortado: âncora 9-select-v_existing_inst não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;

    -- 10) Campos do record viram os escalares.
    v_before := v_patched;
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\."amountPaid"', 'v_existing_amount_paid', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\."installmentNumber"', 'v_existing_number', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\."dueDate"', 'v_existing_due_date', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.kind', 'v_existing_kind', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.is_excess', 'v_existing_is_excess', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.status', 'v_existing_status', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.amount', 'v_existing_amount', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.gps_guide_id', 'v_existing_guide_id', 'g');
    v_patched := regexp_replace(v_patched,
      'v_existing_inst\.awaiting_benefit', 'v_existing_awaiting_benefit', 'g');
    if v_patched = v_before or v_patched like '%v_existing_inst%' then
      raise exception 'Abortado: âncora 10-campos-v_existing_inst não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;

    -- 11) Versão de segurança: v_existing_contract idem (contrato
    --     novo nunca atribuía o record e a condição acessava status).
    if v_patched not ilike '%jsonb_populate_record%' then
      v_before := v_patched;
      v_patched := regexp_replace(v_patched,
        'v_existing_contract\s+record\s*;',
        'v_existing_contract_status text;');
      v_patched := regexp_replace(v_patched,
        'select\s+\*\s+into\s+v_existing_contract\s+from\s+public\.contracts',
        'select status into v_existing_contract_status from public.contracts');
      v_patched := regexp_replace(v_patched,
        'v_existing_contract\.status', 'v_existing_contract_status', 'g');
      if v_patched = v_before
         or v_patched like '%v_existing_contract record%'
         or v_patched like '%into v_existing_contract %' then
        raise exception 'Abortado: âncora 11-v_existing_contract-record não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
      end if;
    end if;

    if v_patched not like '%correcao-parcela-duplicada-record-20261216%'
       or v_patched like '%v_existing_inst%' then
      raise exception 'Abortado: reescrita da função não conferiu. Nada foi alterado; rode o VERIFY e envie a última linha (âncoras + definição).';
    end if;
    execute v_patched;
    v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
    if v_def not like '%correcao-parcela-duplicada-record-20261216%'
       or v_def like '%v_existing_inst%' then
      raise exception 'Verify falhou: % sem a correção do record (55000).', v_sig;
    end if;
    if has_table_privilege('anon',
         'public._correcao_parcela_duplicada_backup_20261216', 'select')
       or has_table_privilege('authenticated',
         'public._correcao_parcela_duplicada_backup_20261216', 'select') then
      raise exception 'Verify falhou: backup da correção acessível por anon/authenticated.';
    end if;
    return;
  end if;
  if v_patched not ilike '%jsonb_populate_record%' then
    raise exception 'Abortado: SQL de segurança em versão sem a correção da parcela duplicada. Aplique o SQL de segurança atualizado. Nada foi alterado.';
  end if;
  -- A função vigente já passou pela correção do id nulo (23502); sem ela
  -- esta correção não basta e o erro antigo voltaria.
  if v_def not like '%correcao-salvar-contrato-id-20261216%'
     and (v_def like '%values (v_contract.*)%'
          or v_def like '%values (v_row.*)%') then
    raise exception 'Abortado: correção do id nulo ainda não aplicada em %. Rode antes SQL-CORRECAO-SALVAR-CONTRATO-ID-FORWARD-20261216.sql. Nada foi alterado.', v_sig;
  end if;

  -- Guardas da versão conhecida, por regex tolerante a espaço/cast.
  -- Cada âncora que faltar é nomeada no aborto.
  if v_patched !~ 'v_payload_ids\s+bigint\[\]\s*:=\s*''\{\}''(?:::bigint\[\])?\s*;' then
    v_missing := v_missing || ' [1-declaracao-v_payload_ids]';
  end if;
  if v_patched !~ 'v_hash\s*:=\s*md5\(\s*p_contract::text' then
    v_missing := v_missing || ' [3-hash-idempotencia]';
  end if;
  if v_patched !~ 'status\s*=\s*''Aberto''(?:::text)?' then
    v_missing := v_missing || ' [4-delete-so-aberto]';
  end if;
  if v_patched !~ 'v_row\.kind\s*:=\s*coalesce\(\s*nullif\(\s*v_row\.kind\s*,\s*''''\s*\)\s*,\s*''honorarios''\s*\);' then
    v_missing := v_missing || ' [6-kind-honorarios]';
  end if;
  if v_missing <> '' then
    raise exception 'Abortado: % está numa versão desconhecida; âncoras ausentes:%. Nada foi alterado; rode o VERIFY e envie a última linha (âncoras + definição).', v_sig, v_missing;
  end if;

  execute $backup$
    create table if not exists public._correcao_parcela_duplicada_backup_20261216 (
      objeto text primary key,
      definicao text not null,
      criado_em timestamptz not null default now()
    );
    revoke all on table public._correcao_parcela_duplicada_backup_20261216
      from public, anon, authenticated;
  $backup$;
  execute $backup$
    insert into public._correcao_parcela_duplicada_backup_20261216
      (objeto, definicao)
    values ($1, $2)
    on conflict (objeto) do update
      set definicao = excluded.definicao, criado_em = now()
  $backup$ using v_sig, v_def;

  -- 1) Variáveis da resolução de números.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'v_payload_ids\s+bigint\[\]\s*:=\s*''\{\}''(?:::bigint\[\])?\s*;',
    'v_payload_ids bigint[] := ''{}'';'
    || E'\n  v_used_numbers int[] := ''{}''; v_next_number int := 1;'
    || E'\n  v_final_number int; v_has_existing boolean;'
    || E'\n  v_existing_kind text; v_existing_amount_paid numeric;'
    || E'\n  v_existing_is_excess boolean; v_existing_status text;'
    || E'\n  v_existing_number int; v_existing_amount numeric;'
    || E'\n  v_existing_due_date timestamp with time zone;'
    || E'\n  v_existing_guide_id bigint; v_existing_awaiting_benefit boolean;'
    || E'\n  -- correcao-parcela-duplicada-20261216'
    || E'\n  -- correcao-parcela-duplicada-record-20261216');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 1-declaracao-v_payload_ids não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 2) Parcela repetida no pacote: erro legível, nada gravado.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'if\s+v_inst->>''id''\s+is\s+not\s+null\s+then\s+'
    || 'v_payload_ids\s*:=\s*v_payload_ids\s*\|\|\s*\(v_inst->>''id''\)::bigint;\s+end\s+if;',
    'if v_inst->>''id'' is not null then' || E'\n'
    || '      if (v_inst->>''id'')::bigint = any(v_payload_ids) then' || E'\n'
    || '        return jsonb_build_object(''success'', false,' || E'\n'
    || '          ''error'', ''Parcela repetida no salvamento. Nada foi gravado.'');' || E'\n'
    || '      end if;' || E'\n'
    || '      v_payload_ids := v_payload_ids || (v_inst->>''id'')::bigint;' || E'\n'
    || '    end if;');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 2-parcela-repetida-pacote não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 3) Hash sem created_at: retry mesma chave devolve o mesmo contrato.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'v_hash\s*:=\s*md5\(\s*p_contract::text\s*\|\|\s*''\|''\s*\|\|\s*'
    || 'p_installments::text\s*\|\|\s*''\|''\s*\|\|\s*'
    || 'coalesce\(\s*p_disease_ids::text\s*,\s*''''\s*\)\s*\);',
    'v_hash := md5((p_contract - ''created_at'')::text || ''|''' || E'\n'
    || '                || coalesce((select jsonb_agg(x - ''created_at'' order by ord)' || E'\n'
    || '                               from jsonb_array_elements(p_installments)' || E'\n'
    || '                                    with ordinality as t(x, ord)), ''[]''::jsonb)::text' || E'\n'
    || '                || ''|'' || coalesce(p_disease_ids::text, ''''));');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 3-hash-idempotencia não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 4) Honorário aberto substituído em qualquer status aberto sem
  --    pagamento. Quitado/Quitada, Cancelada/Cancelado, Reabsorvida,
  --    Paga/Pago, GPS e excedente nunca entram neste delete.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'and\s+coalesce\(\s*"amountPaid"\s*,\s*0\s*\)\s*<=\s*0\.005\s+and\s+'
    || 'status\s*=\s*''Aberto''(?:::text)?\s+and\s+not\s*\(\s*id\s*=\s*any\(\s*v_payload_ids\s*\)\s*\);',
    'and coalesce(is_excess,false) = false' || E'\n'
    || '       and coalesce("amountPaid",0) <= 0.005' || E'\n'
    || '       and status in (''Aberto'',''Atrasada'',''Prorrogada'',''Prorrogado'','
    || '''Estornado'',''Estornada'',''Parcial'',''Antecipado'',''Antecipada'')' || E'\n'
    || '       and not (id = any(v_payload_ids));');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 4-delete-so-aberto não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 5) Reserva de números + renumeração temporária antes do loop
  --    principal. Reserva o número de tudo que fica: paga, GPS,
  --    excedente, Quitado/Quitada, Cancelada/Cancelado, Reabsorvida e
  --    honorário aberto do pacote com pagamento. Honorário aberto do
  --    pacote sem pagamento troca para -id e pode reusar o número.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'for\s+v_inst\s+in\s+select\s+\*\s+from\s+jsonb_array_elements\(\s*p_installments\s*\)\s+loop\s+'
    || 'v_row\s*:=\s*jsonb_populate_record\(\s*null::public\.installments\s*,\s*v_inst\s*\);',
    'select coalesce(array_agg(distinct "installmentNumber"), ''{}''),' || E'\n'
    || '         coalesce(max("installmentNumber"), 0) + 1' || E'\n'
    || '    into v_used_numbers, v_next_number' || E'\n'
    || '    from public.installments' || E'\n'
    || '   where contract_id = v_contract_id and environment = p_environment' || E'\n'
    || '     and organization_id = p_organization_id' || E'\n'
    || '     and "installmentNumber" is not null' || E'\n'
    || '     and not (id = any(v_payload_ids)' || E'\n'
    || '              and coalesce(kind,''honorarios'') = ''honorarios''' || E'\n'
    || '              and coalesce(is_excess,false) = false' || E'\n'
    || '              and coalesce("amountPaid",0) <= 0.005' || E'\n'
    || '              and status in (''Aberto'',''Atrasada'',''Prorrogada'',''Prorrogado'','
    || '''Estornado'',''Estornada'',''Parcial'',''Antecipado'',''Antecipada''));' || E'\n'
    || '  update public.installments' || E'\n'
    || '     set "installmentNumber" = -id' || E'\n'
    || '   where contract_id = v_contract_id and environment = p_environment' || E'\n'
    || '     and organization_id = p_organization_id' || E'\n'
    || '     and id = any(v_payload_ids)' || E'\n'
    || '     and coalesce(kind,''honorarios'') = ''honorarios''' || E'\n'
    || '     and coalesce(is_excess,false) = false' || E'\n'
    || '     and coalesce("amountPaid",0) <= 0.005' || E'\n'
    || '     and status in (''Aberto'',''Atrasada'',''Prorrogada'',''Prorrogado'','
    || '''Estornado'',''Estornada'',''Parcial'',''Antecipado'',''Antecipada'');' || E'\n'
    || E'\n'
    || '  begin' || E'\n'
    || '  for v_inst in select * from jsonb_array_elements(p_installments) loop' || E'\n'
    || '    v_row := jsonb_populate_record(null::public.installments, v_inst);');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 5-loop-principal-parcelas não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 6) Resolução do número de cada parcela antes de update/insert.
  --    Linha que fica (GPS/excedente/paga/Quitado/Quitada/Cancelada/
  --    Cancelado/Reabsorvida/Paga/Pago) mantém o número que já tem;
  --    honorário aberto renumerável e parcela nova caem no próximo
  --    número livre se o pedido estiver reservado.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'v_row\.kind\s*:=\s*coalesce\(\s*nullif\(\s*v_row\.kind\s*,\s*''''\s*\)\s*,\s*''honorarios''\s*\);\s+'
    || 'if\s+v_row\.id\s+is\s+not\s+null\s+and\s+p_contract_id\s+is\s+not\s+null\s+then',
    'v_row.kind := coalesce(nullif(v_row.kind,''''), ''honorarios'');' || E'\n'
    || '    v_has_existing := false;' || E'\n'
    || '    v_existing_kind := null; v_existing_amount_paid := null;' || E'\n'
    || '    v_existing_is_excess := null; v_existing_status := null;' || E'\n'
    || '    v_existing_number := null; v_existing_amount := null;' || E'\n'
    || '    v_existing_due_date := null; v_existing_guide_id := null;' || E'\n'
    || '    v_existing_awaiting_benefit := null;' || E'\n'
    || '    if v_row.id is not null and p_contract_id is not null then' || E'\n'
    || '      select kind, "amountPaid", is_excess, status, "installmentNumber",' || E'\n'
    || '             amount, "dueDate", gps_guide_id, awaiting_benefit' || E'\n'
    || '        into v_existing_kind, v_existing_amount_paid, v_existing_is_excess,' || E'\n'
    || '             v_existing_status, v_existing_number, v_existing_amount,' || E'\n'
    || '             v_existing_due_date, v_existing_guide_id,' || E'\n'
    || '             v_existing_awaiting_benefit' || E'\n'
    || '        from public.installments' || E'\n'
    || '       where id = v_row.id and contract_id = v_contract_id' || E'\n'
    || '         and environment = p_environment' || E'\n'
    || '         and organization_id = p_organization_id;' || E'\n'
    || '      if not found then' || E'\n'
    || '        raise exception ''Parcela % fora deste contrato/escopo.'', v_row.id;' || E'\n'
    || '      end if;' || E'\n'
    || '      v_has_existing := true;' || E'\n'
    || '    end if;' || E'\n'
    || '    if v_has_existing' || E'\n'
    || '       and (coalesce(v_existing_kind,''honorarios'') <> ''honorarios''' || E'\n'
    || '            or coalesce(v_existing_amount_paid,0) > 0.005' || E'\n'
    || '            or coalesce(v_existing_is_excess,false)' || E'\n'
    || '            or coalesce(v_existing_status,'''') in' || E'\n'
    || '               (''Quitado'',''Quitada'',''Cancelada'',''Cancelado'','
    || '''Reabsorvida'',''Paga'',''Pago'')) then' || E'\n'
    || '      v_row."installmentNumber" := v_existing_number;' || E'\n'
    || '      v_used_numbers := v_used_numbers || v_row."installmentNumber";' || E'\n'
    || '    else' || E'\n'
    || '      v_final_number := coalesce(v_row."installmentNumber", v_next_number);' || E'\n'
    || '      if v_final_number <= 0 or v_final_number = any(v_used_numbers) then' || E'\n'
    || '        while v_next_number = any(v_used_numbers) loop' || E'\n'
    || '          v_next_number := v_next_number + 1;' || E'\n'
    || '        end loop;' || E'\n'
    || '        v_final_number := v_next_number;' || E'\n'
    || '      end if;' || E'\n'
    || '      v_row."installmentNumber" := v_final_number;' || E'\n'
    || '      v_used_numbers := v_used_numbers || v_final_number;' || E'\n'
    || '      v_next_number := greatest(v_next_number, v_final_number + 1);' || E'\n'
    || '    end if;' || E'\n'
    || '    if v_row.id is not null and p_contract_id is not null then');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 6-kind-honorarios não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- 7) Unicidade residual vira erro legível com rollback da transação.
  v_before := v_patched;
  v_patched := regexp_replace(v_patched,
    'end\s+loop;\s+if\s+to_regclass\(\s*''public\.contract_diseases''\s*\)\s+is\s+not\s+null\s+then',
    'end loop;' || E'\n'
    || '  exception when unique_violation then' || E'\n'
    || '    raise exception ''Uma parcela deste contrato já existe com esse número. Nada foi gravado nesta tentativa — reabra o contrato, confira as parcelas e salve de novo.'';' || E'\n'
    || '  end;' || E'\n' || E'\n'
    || '  if to_regclass(''public.contract_diseases'') is not null then');
  if v_patched = v_before then
    raise exception 'Abortado: âncora 7-fim-loop-doencas não casou. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  if v_patched not like '%correcao-parcela-duplicada-20261216%'
     or v_patched not like '%correcao-parcela-duplicada-record-20261216%'
     or v_patched like '%v_existing_inst%'
     or v_patched not like '%v_used_numbers%'
     or v_patched not like '%v_final_number%'
     or v_patched not like '%''Prorrogada''%'
     or v_patched not like '%''Quitado''%'
     or v_patched not like '%''Cancelada''%'
     or v_patched not like '%exception when unique_violation%' then
    raise exception 'Abortado: reescrita da função não conferiu. Nada foi alterado; rode o VERIFY e envie a última linha (âncoras + definição).';
  end if;

  execute v_patched;

  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def not like '%correcao-parcela-duplicada-20261216%'
     or v_def not like '%correcao-parcela-duplicada-record-20261216%'
     or v_def like '%v_existing_inst%'
     or v_def not like '%v_final_number%'
     or v_def not like '%''Prorrogada''%' then
    raise exception 'Verify falhou: % sem a correção da parcela duplicada.', v_sig;
  end if;
  if has_table_privilege('anon',
       'public._correcao_parcela_duplicada_backup_20261216', 'select')
     or has_table_privilege('authenticated',
       'public._correcao_parcela_duplicada_backup_20261216', 'select') then
    raise exception 'Verify falhou: backup da correção acessível por anon/authenticated.';
  end if;
end $$;

commit;
-- Depois: VERIFY de novo (correcao_duplicada_aplicada = true e
-- correcao_record_55000_aplicada = true), reabrir o contrato 118 e
-- salvar a edição; retry com a mesma chave devolve o mesmo contrato.
-- Não apague o contrato 118 sem conferir: a tentativa que falhou fez
-- rollback, o contrato existente é o salvamento anterior.
