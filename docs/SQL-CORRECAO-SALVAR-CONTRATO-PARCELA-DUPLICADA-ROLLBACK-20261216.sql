-- ============================================================================
-- CORREÇÃO SALVAR CONTRATO — PARCELA DUPLICADA (23505) — ROLLBACK
-- Restaura app_salvar_contrato_v2 como estava antes do FORWARD mínimo.
-- Aviso: o rollback traz de volta o 23505 em edição com parcela mantida
-- e o 55000 do record v_existing_inst em parcela nova.
-- Nunca rebaixa o SQL de segurança já aplicado.
-- ============================================================================
begin;

do $$
declare
  v_sig constant text :=
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)';
  v_def text;
  v_backup text;
begin
  if to_regprocedure('public.' || v_sig) is null then
    raise exception 'Abortado: % ausente. Nada foi alterado.', v_sig;
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def not ilike '%jsonb_populate_record%' then
    raise exception 'Abortado: SQL de segurança já aplicado; rollback mínimo rebaixaria a função. Nada foi alterado.';
  end if;
  if v_def not like '%correcao-parcela-duplicada-20261216%' then
    raise exception 'Abortado: função atual não é a corrigida pelo FORWARD mínimo. Nada foi alterado.';
  end if;
  if to_regclass('public._correcao_parcela_duplicada_backup_20261216') is null then
    raise exception 'Abortado: backup da correção ausente. Nada foi alterado.';
  end if;
  select definicao into v_backup
    from public._correcao_parcela_duplicada_backup_20261216
   where objeto = v_sig;
  if v_backup is null then
    raise exception 'Abortado: backup da correção ausente. Nada foi alterado.';
  end if;
  execute v_backup;
  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def like '%correcao-parcela-duplicada-20261216%' then
    raise exception 'Verify falhou: correção ainda presente após rollback.';
  end if;
end $$;

commit;
