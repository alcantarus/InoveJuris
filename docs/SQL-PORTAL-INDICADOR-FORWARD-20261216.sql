-- ============================================================================
-- PORTAL DO INDICADOR — FORWARD: token gravado como hash SHA-256 (16/12/2026)
-- Fase 0 (contenção de segurança). Banco único; production/test são valores
-- de environment, e organization_id separa as organizações.
--
-- ORDEM DE EXECUÇÃO (Al):
--   1. Deploy do código novo (rota pública + ficha de Parceiros). O código
--      funciona antes e depois deste SQL: aceita link legado em claro e
--      migra a linha para hash no primeiro uso.
--   2. VERIFY (bloco A) — retrato antes.
--   3. Este FORWARD.
--   4. VERIFY (blocos A e B) — cobertura de hash = 100% das linhas com token.
--   5. Homologar: abrir um link antigo do portal (tem de funcionar igual) e
--      gerar link novo na ficha (copiar na hora; a lista não mostra mais o
--      token em claro).
--   6. Só depois da homologação: SQL-PORTAL-INDICADOR-LIMPEZA-20261216.sql
--      (apaga o token em claro das linhas antigas) + VERIFY de novo.
--
-- O que este FORWARD faz, sem quebrar link existente:
--   - cria indicator_tokens.token_hash e preenche com SHA-256 do token atual
--     (o link que o indicador já tem continua abrindo: a rota busca pelo hash);
--   - trigger: qualquer insert/update que ainda traga token em claro grava
--     só o hash e limpa o claro (tela antiga que esperava o token de volta
--     no insert passa a receber null — proposital);
--   - token vira anulável (linha nova só tem hash);
--   - link temporário passa a exigir expires_at (constraint NOT VALID:
--     vale para escrita nova; linha antiga fora da regra aparece no VERIFY).
-- O token em claro das linhas antigas NÃO é apagado aqui — isso é a LIMPEZA,
-- etapa separada e irreversível, depois da homologação. Até lá o ROLLBACK
-- restaura o estado anterior (links antigos intactos).
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.indicator_tokens') is null then
    raise exception 'Abortado: tabela public.indicator_tokens não existe.';
  end if;
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'indicator_tokens' and column_name = 'token'
  ) then
    raise exception 'Abortado: coluna indicator_tokens.token não existe (schema inesperado).';
  end if;
end $$;

alter table public.indicator_tokens
  add column if not exists token_hash text;

-- Backfill: hash do token atual, linha a linha, sem tocar environment/
-- organization. Idempotente: só preenche onde falta.
update public.indicator_tokens
   set token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
 where token is not null
   and btrim(token) <> ''
   and token_hash is null;

do $$
begin
  if exists (
    select 1 from public.indicator_tokens
     where token_hash is not null
     group by token_hash
    having count(*) > 1
  ) then
    raise exception 'Abortado: há token_hash duplicado (mesmo token em mais de uma linha). Resolva a duplicidade e rode de novo.';
  end if;
end $$;

create unique index if not exists indicator_tokens_token_hash_uidx
  on public.indicator_tokens (token_hash)
  where token_hash is not null;

-- Linha nova nasce só com hash: token em claro deixa de ser obrigatório.
alter table public.indicator_tokens
  alter column token drop not null;

create or replace function public.indicator_tokens_hash_token()
returns trigger
language plpgsql
as $$
begin
  if new.token is not null and btrim(new.token) <> '' then
    new.token_hash := encode(sha256(convert_to(new.token, 'UTF8')), 'hex');
    new.token := null;
  end if;
  return new;
end;
$$;

drop trigger if exists indicator_tokens_hash_token_trg on public.indicator_tokens;
create trigger indicator_tokens_hash_token_trg
  before insert or update on public.indicator_tokens
  for each row execute function public.indicator_tokens_hash_token();

-- Link temporário sem validade não nasce mais. NOT VALID para não travar
-- em linha antiga; o VERIFY conta as antigas fora da regra.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'indicator_tokens_temporary_requires_expiry'
       and conrelid = 'public.indicator_tokens'::regclass
  ) then
    alter table public.indicator_tokens
      add constraint indicator_tokens_temporary_requires_expiry
      check (type <> 'temporary' or expires_at is not null) not valid;
  end if;
end $$;

commit;
