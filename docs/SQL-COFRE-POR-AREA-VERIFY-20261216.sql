-- ============================================================================
-- COFRE POR ÁREA — VERIFY (somente leitura). Rode depois do FORWARD e
-- confira cada bloco. Nunca seleciona valor de senha/segredo, só contagens,
-- sempre separadas por environment + organization_id.
-- ============================================================================

-- 1) Tabelas criadas (esperado: 3 linhas)
select table_name
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('partner_area_field_defs','partner_area_values','partner_vault_audit')
 order by table_name;

-- 2) Slugs do cofre por escopo (esperado: pares read/update por área,
--    nos mesmos escopos de clients.read)
select environment, organization_id, count(*) as slugs_cofre
  from public.permissions
 where slug like 'vault.%'
 group by environment, organization_id
 order by environment, organization_id;

-- 3) Concessões automáticas (esperado: 0 — ninguém ganhou o cofre sozinho).
--    Se a tabela de vínculo papel/permissão tiver outro nome no seu banco,
--    este bloco acusa erro de relação: confira manualmente que nenhum papel
--    tem slug vault.* antes de conceder nos cadeados.
select count(*) as concessoes_cofre_em_papeis
  from public.role_permissions rp
  join public.permissions p on p.id = rp.permission_id
 where p.slug like 'vault.%';

-- 4) Senha do Meu INSS antiga ainda em texto, por escopo (só contagem).
--    É o tamanho da migração a fazer pela tela, cliente a cliente.
select environment, organization_id, count(*) as senhas_antigas_em_texto
  from public.clients
 where "inssPassword" is not null and "inssPassword" <> ''
 group by environment, organization_id
 order by environment, organization_id;

-- 5) Já migradas para o cofre x texto antigo restante, por escopo.
--    Depois de migrar e apagar o texto antigo de todos, a segunda coluna
--    deve chegar a 0 em production e em test.
select v.environment, v.organization_id,
       count(*) filter (where v.ciphertext is not null) as no_cofre,
       count(*) filter (where c."inssPassword" is not null and c."inssPassword" <> '')
         as texto_antigo_restante
  from public.partner_area_values v
  join public.clients c on c.id = v.client_id
   and c.organization_id = v.organization_id and c.environment = v.environment
 where v.system_key = 'inss_password'
 group by v.environment, v.organization_id
 order by v.environment, v.organization_id;

-- 6) Integridade: nenhum valor de cofre com texto puro junto (esperado: 0)
select count(*) as linhas_integras_violadas
  from public.partner_area_values
 where ciphertext is not null and value_text is not null;

-- 7) Campos de cofre/sensível marcados como variável (esperado: 0)
select count(*) as variaveis_proibidas
  from public.partner_area_field_defs
 where is_document_variable and nivel <> 'normal';
