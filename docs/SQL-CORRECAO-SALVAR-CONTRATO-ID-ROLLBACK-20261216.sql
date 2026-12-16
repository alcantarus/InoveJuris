-- ============================================================================
-- CORREÇÃO MÍNIMA SALVAR CONTRATO — ID NULO (23502) — ROLLBACK
-- ----------------------------------------------------------------------------
-- Restaura app_salvar_contrato_v2 exatamente como estava antes do FORWARD
-- mínimo, a partir de
-- public._correcao_salvar_contrato_id_backup_20261216.
--
-- AVISO: o rollback traz de volta o erro 23502 ao salvar contrato com
-- parcela nova. É saída de emergência, não estado desejado: reaplique o
-- FORWARD mínimo ou, melhor, o SQL de segurança Contratos/GPS.
--
-- Guardas: aborta sem alterar nada se o backup não existir, se a função
-- atual não for a corrigida pelo FORWARD mínimo ou se o SQL de segurança
-- já tiver sido aplicado (nesse caso o rollback certo é o do pacote de
-- segurança, nunca este — este arquivo não rebaixa a allowlist).
-- Nenhum dado de negócio é apagado ou alterado; a tabela de backup fica.
-- ============================================================================
begin;

do $$
declare
  v_sig constant text :=
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)';
  v_def text;
  v_backup text;
begin
  if to_regclass('public._correcao_salvar_contrato_id_backup_20261216') is null then
    raise exception 'Rollback abortado: backup da correção ausente. Nada foi alterado.';
  end if;
  select definicao into v_backup
    from public._correcao_salvar_contrato_id_backup_20261216
   where objeto = v_sig;
  if v_backup is null then
    raise exception 'Rollback abortado: backup de % ausente. Nada foi alterado.', v_sig;
  end if;
  if to_regprocedure('public.' || v_sig) is null then
    raise exception 'Rollback abortado: % ausente. Nada foi alterado.', v_sig;
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));

  if v_def not ilike '%jsonb_populate_record%'
     and v_def ~ 'insert into public\.contracts \(\s*client_id'
     and v_def ~ 'insert into public\.installments \(\s*contract_id' then
    raise exception 'Rollback abortado: SQL de segurança já aplicado. Use o rollback do pacote de segurança; nada foi alterado.';
  end if;
  if v_def not like '%correcao-salvar-contrato-id-20261216%' then
    raise exception 'Rollback abortado: função atual não é a corrigida pelo FORWARD mínimo. Nada foi alterado.';
  end if;

  execute v_backup;

  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def like '%correcao-salvar-contrato-id-20261216%'
     or v_def not like '%insert into public.installments values (v_row.*);%' then
    raise exception 'Verify do rollback falhou: definição anterior não restaurada.';
  end if;
end $$;

commit;
-- Depois do rollback: o VERIFY volta a mostrar insere_linha_inteira =
-- true. Reaplique o FORWARD mínimo ou o SQL de segurança quanto antes.
