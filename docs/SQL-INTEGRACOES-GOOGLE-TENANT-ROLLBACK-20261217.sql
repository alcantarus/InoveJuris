-- ============================================================================
-- INTEGRAÇÕES GOOGLE TENANT — ROLLBACK (17/12/2026).
--
-- Desfaz só a fundação dormente: remove tenant_google_connections (com o
-- trigger/função de updated_at) e os slugs integrations.google.*.
-- Não toca em Backup/Acervo nem no legado, que nunca usaram esta tabela.
--
-- Guardas (divergiu, aborta tudo, nada é removido):
-- - Se houver conexão com token guardado (ciphertext presente), ABORTA:
--   desconecte as contas pela tela/servidor antes (revoga no Google e
--   apaga o cifrado) ou faça backup consciente. Rollback não destrói
--   autorização viva em silêncio.
-- - Se os slugs estiverem concedidos a algum papel, ABORTA: retire as
--   concessões pela tela de Acessos antes.
-- - Se algum slug estiver fora do catálogo global (origem não nula),
--   ABORTA: o FORWARD deixa os dois globais; origem diferente é estado
--   que este rollback não reconhece.
-- A tabela de backup _integrations_google_tenant_backup_20261217 fica
-- como registro do que existia; apague-a depois, em passo próprio, se
-- quiser. Idempotente: rodar de novo, já removido, não quebra.
-- ============================================================================
begin;

do $$
declare
  v_com_token bigint := 0;
  v_concessoes bigint := 0;
  v_fora_global bigint := 0;
begin
  if to_regclass('public.tenant_google_connections') is not null then
    execute 'select count(*) from public.tenant_google_connections
              where refresh_token_ciphertext is not null'
      into v_com_token;
    if v_com_token > 0 then
      raise exception 'Abortado: % conexão(ões) com token guardado. Desconecte pela integração antes do rollback; nada foi removido.', v_com_token;
    end if;
  end if;

  if to_regclass('public.role_permissions') is not null
     and to_regclass('public.permissions') is not null then
    select count(*) into v_concessoes
      from public.role_permissions rp
      join public.permissions p on p.id = rp.permission_id
     where p.slug in ('integrations.google.read',
                      'integrations.google.connect');
    if v_concessoes > 0 then
      raise exception 'Abortado: slugs da integração concedidos a % papel(is). Retire as concessões pela tela de Acessos antes; nada foi removido.', v_concessoes;
    end if;
  end if;
  if to_regclass('public.permissions') is not null then
    select count(*) into v_fora_global
      from public.permissions
     where slug in ('integrations.google.read',
                    'integrations.google.connect')
       and (environment is not null or organization_id is not null);
    if v_fora_global > 0 then
      raise exception 'Abortado: % slug(s) da integração fora do catálogo global. Rode o VERIFY e mande a saída; nada foi removido.', v_fora_global;
    end if;
  end if;
end $$;

do $$
begin
  if to_regclass('public.tenant_google_connections') is not null then
    execute 'drop trigger if exists tenant_google_connections_touch
               on public.tenant_google_connections';
  end if;
end $$;
drop table if exists public.tenant_google_connections;
drop function if exists public._tenant_google_connections_touch();

delete from public.permissions
 where slug in ('integrations.google.read', 'integrations.google.connect')
   and environment is null
   and organization_id is null;

notify pgrst, 'reload schema';
commit;

-- Depois: rode o VERIFY — última linha tem de voltar a PRONTO_PARA_FORWARD.
select
  to_regclass('public.tenant_google_connections') is null as tabela_removida,
  (select count(*) from public.permissions
    where slug in ('integrations.google.read',
                   'integrations.google.connect')) as slugs_restantes;
