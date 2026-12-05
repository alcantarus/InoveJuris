-- Rodar no Supabase SQL Editor
-- Permite receber valor acima do saldo (quitar parcela registrando o valor pago informado)
CREATE OR REPLACE FUNCTION public.rpc_receber_parcela_com_metodo(
  p_installment_id BIGINT,
  p_amount_paid DECIMAL(12,2),
  p_date DATE,
  p_description TEXT,
  p_account_id BIGINT,
  p_category_id BIGINT,
  p_payment_method TEXT,
  p_user_id BIGINT,
  p_interest DECIMAL(12,2) DEFAULT 0,
  p_fine DECIMAL(12,2) DEFAULT 0
) RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_installment RECORD;
  v_saldo DECIMAL(12,2);
  v_amount DECIMAL(12,2);
  v_is_partial BOOLEAN;
  v_result JSONB;
  v_tx_id BIGINT;
BEGIN
  SELECT * INTO v_installment
  FROM public.installments
  WHERE id = p_installment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parcela % nao encontrada.', p_installment_id;
  END IF;

  IF p_amount_paid IS NULL OR p_amount_paid <= 0 THEN
    RAISE EXCEPTION 'Informe um valor maior que zero.';
  END IF;

  IF p_payment_method IS NULL OR btrim(p_payment_method) = '' THEN
    RAISE EXCEPTION 'Informe a forma de pagamento.';
  END IF;

  IF p_payment_method NOT IN (
    'Dinheiro', 'PIX', 'Cartao de Credito', 'Cartao de Debito',
    'Transferencia', 'Boleto', 'Cheque', 'Outro'
  ) THEN
    RAISE EXCEPTION 'Forma de pagamento invalida: %', p_payment_method;
  END IF;

  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'Informe a conta de destino.';
  END IF;

  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Informe a categoria.';
  END IF;

  IF p_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
    p_user_id := NULL;
  END IF;

  v_saldo := (v_installment.amount - COALESCE(v_installment."amountPaid", 0));

  -- Ajuste: permite pagamento >= saldo (quitação). Pagamento menor que saldo = parcial.
  v_is_partial := p_amount_paid < (v_saldo - 0.01);

  v_amount := CASE
    WHEN v_is_partial
      THEN p_amount_paid + COALESCE(p_interest, 0) + COALESCE(p_fine, 0)
    ELSE p_amount_paid
  END;

  IF v_is_partial THEN
    v_result := public.rpc_recebimento_com_desdobramento(
      p_installment_id => p_installment_id,
      p_valor_principal_pago => p_amount_paid,
      p_valor_juros => p_interest,
      p_valor_multa => p_fine,
      p_account_id => p_account_id,
      p_category_id => p_category_id,
      p_date => p_date,
      p_description => p_description,
      p_user_id => p_user_id
    );
  ELSE
    v_result := public.process_installment_payment(
      p_installment_id => p_installment_id,
      p_amount_paid => p_amount_paid,
      p_account_id => p_account_id,
      p_category_id => p_category_id,
      p_date => p_date,
      p_description => p_description,
      p_user_id => p_user_id,
      p_interest => p_interest,
      p_fine => p_fine
    );
  END IF;

  SELECT id INTO v_tx_id
  FROM public.financial_transactions
  WHERE account_id = p_account_id
    AND category_id = p_category_id
    AND date = p_date
    AND amount = v_amount
    AND type = 'income'
    AND environment = v_installment.environment
  ORDER BY id DESC
  LIMIT 1;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payments
    WHERE installment_id = p_installment_id
      AND type = 'payment'
      AND payment_date = p_date
      AND amount = v_amount
  ) THEN
    INSERT INTO public.payments (
      installment_id,
      amount,
      type,
      payment_date,
      account_id,
      category_id,
      description,
      environment,
      created_by,
      payment_method
    ) VALUES (
      p_installment_id,
      v_amount,
      'payment',
      p_date,
      p_account_id,
      p_category_id,
      p_description,
      v_installment.environment,
      p_user_id,
      p_payment_method
    );
  END IF;

  UPDATE public.payments
     SET payment_method = p_payment_method
   WHERE id = (
     SELECT id
     FROM public.payments
     WHERE installment_id = p_installment_id
       AND type = 'payment'
       AND payment_date = p_date
       AND amount = v_amount
     ORDER BY id DESC
     LIMIT 1
   );

  IF v_tx_id IS NOT NULL THEN
    UPDATE public.financial_transactions
       SET payment_method = p_payment_method
     WHERE id = v_tx_id;
  END IF;

  RETURN COALESCE(v_result, '{}'::jsonb) || jsonb_build_object(
    'payment_method', p_payment_method,
    'financial_transaction_id', v_tx_id
  );
END;
$$;