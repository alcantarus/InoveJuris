# Fase 1 — Isolamento real no banco (organization + environment + slug)

**Data:** 16/12/2026 · **Frente:** A (inventário + SQL em lotes) · **Código:** nenhum alterado nesta frente.
**Fontes:** diagnóstico completo (§2 Proxy, §4 RLS), `lib/supabase.ts` (lista de 44 tabelas com `organization_id`, medida em 26/11), `lib/backup-tables.ts`, `lib/permissions.ts`, migrations lidas no PC (`STATUS_SEGURANCA.md`, draft `20261204193000_fase1_rls_grants_hardening_draft.sql`, `20261118120000_create_publications.sql`, `20261215120000_files_drive_storage.sql`, `20261215130000_documents_versioning_organization.sql`, `20261215150000_generated_documents.sql`) e SQLs Parceiros/Cofre em `docs/`.
**Não acessado:** banco, dados reais, segredos. Nenhum SQL foi executado. Quem executa é o Al, lote a lote, com VERIFY antes/depois.

> **Regra de ouro desta fase:** onde o inventário (código/migration) divergir do banco real, **o banco vence**. Por isso o primeiro passo é o `SQL-FASE1-VERIFY-INICIAL-20261216.sql` (somente leitura): ele fotografa RLS, policies, grants `anon`/`authenticated`, colunas `organization_id`/`environment`, contagens por `environment`+`organization`, linhas sem organização, FKs reais, slugs existentes e a **definição viva dos helpers** — sem exibir dado pessoal.

---

## 1. O problema, em uma frase

Hoje a garantia de isolamento entre organizações nas tabelas legadas é o **Proxy no navegador** (`lib/supabase.ts` injeta `environment` e, nas 44 tabelas da lista, `organization_id`). A RLS legada (`_rls_can_access(environment)`) confere só sessão válida + ambiente: **sem organização, sem slug**. Quem chamar o PostgREST direto com um JWT válido de outra organização lê/escreve cruzado; e se o Proxy ficar sem org na sessão (bootstrap, token expirado), a query sai só com `environment` — leitura cross-org silenciosa (fail-open, diagnóstico §2). As tabelas novas (Parceiros F0–F6, Cofre) já têm o modelo certo: `organization_id = claim AND environment = claim AND user_can(slug)`, `to authenticated`, sem `anon`. A Fase 1 estende esse modelo ao legado, em lotes por risco.

### Claims do JWT (o que a RLS nova pode confiar)

O JWT de sessão (curto, ES256) já carrega `role`, `session_id`, `environment`, `is_superadmin`, `organization_id`, `sub`, assinados no servidor; a org nunca vem de input do cliente. Os helpers `_tenant_claim_organization_id()` e `_rls_environment()` (FORWARD tenant 26/11/2026) leem essas claims no banco e já sustentam Parceiros/Cofre. Consequências para a transição:

- **Tela antiga logada não quebra por falta de claim**: o código em produção já manda o JWT em toda query direta (fetch customizado troca o Bearer). Policy nova `to authenticated` + org/env da claim é compatível com o cliente atual.
- **Quebra se** `SUPABASE_JWT_ROLE` não for `authenticated` no deploy (role nasce `anon` por padrão — diagnóstico §3, P1): aí o acesso direto cai para `anon` e as policies novas negam tudo (fail-closed: tela vazia, não vazamento). **Confirmar a env em Production/Preview antes do Lote 1.** Parceiros/Cofre já dependem disso hoje, então provavelmente está setada — confirmar mesmo assim.
- **Quebra se** `user_can(slug)` não der bypass a superadmin e o Al não tiver os slugs: ele perderia acesso direto às tabelas do lote. O VERIFY inicial despeja a definição viva de `user_can` — conferir antes do Lote 3 (primeiro lote com slug em tabela que o Al usa todo dia). Os FORWARD também abortam se algum slug usado não existir em `permissions`.
- **Usuário multi-org** passa a enxergar, em query direta, só a org da claim (a selecionada). É o comportamento desejado; trocar de org reemite o token.
- **`service_role` continua bypassando RLS** (rotas API novas). Nada muda para elas; a disciplina de escopar org+env no servidor segue necessária.
- **Link público (`anon`)** só é preservado onde é desenho: `clients` (onboarding, select/update por token) e as tabelas de token/portal, que **não são tocadas** nesta fase (ver Lote 6).

### Lacuna de reprodutibilidade (resolver no VERIFY inicial)

`_tenant_claim_organization_id()` existe no banco, mas a definição não foi localizada versionada no repo (o "FORWARD tenant 26/11/2026" citado como pré-requisito dos SQLs de Parceiros não está em `supabase/migrations/` nem em `docs/`). O VERIFY inicial (item 4) despeja `pg_get_functiondef` de `_tenant_claim_organization_id`, `_rls_environment`, `_rls_can_access`, `user_can`, `user_can_for` e dos helpers P0 se existirem. **Guardar a saída e versionar** numa migration nova; conferir em especial: de onde leem a claim, se falham fechado sem claim, e se `user_can` trata superadmin.

---

## 2. Inventário (por estado, ordem de risco)

Legenda: **org** = tem `organization_id` segundo código/migration · **RLS legada** = `_rls_can_access(environment)` sem org/slug (presumida; VERIFY confirma) · **slug** = permissão CRUD que a policy nova usa.

### 2.1 Risco máximo — policy permissiva `USING (true)` / grant amplo a `anon`

| Tabela | Evidência | org/env | Destino |
|---|---|---|---|
| `publications` | migration cria policy `Allow all access to publications FOR ALL USING(true)` + `GRANT ALL TO anon, authenticated` | env sim, **org não** | Lote 1 |
| `publication_sync_log` | idem | env sim, org não | Lote 1 (server-only) |
| `process_sync_log` | draft fase1 lista policy `Allow all access...` | ? | Lote 1 (server-only) |
| `process_deadline_history` | draft: policy `Enable read access for all users`; sem env (backup-tables) | org não, env não | Lote 1 |
| `client_legal_guardians` | draft: policy ALL `true` | ? | Lote 1 (confirmar se ainda é usada pós-Parceiros) |
| `tasks` / `task_history` | draft: policies por `auth.uid()` — modelo desalinhado da auth customizada (uid nulo) | tasks org sim; history sem org/env | Lote 2 |

### 2.2 Sem `organization_id` no Proxy (só `environment`) — isolamento de org inexistente

| Tabela | Uso | Observação | Destino |
|---|---|---|---|
| **`leads`** ⚠️ | tela direta, `select('*')` sem limite | PII de prospect (nome, WhatsApp, assunto); fora da lista org do Proxy e sem org na RLS legada = cross-org para qualquer logado | **Lote 2** |
| `files` | API server + leitura direta | migration já cria `organization_id NOT NULL` + policy por membro via `auth.uid()` (uid é nulo na auth customizada → policy provavelmente morta); Proxy não filtra org | Lote 5 |
| `generated_documents` | Documentos | migration já cria org `NOT NULL`, RLS via helper P0 se existir, senão nega tudo | Lote 5 |
| `document_template_versions`, `template_variable_bindings` | Documentos (21+9 usos) | migration 15/12 adiciona org + backfill do template/versão | Lote 5 |
| `audit_logs` | auditoria | sem org no Proxy; quem lê auditoria hoje lê de todas as orgs | Lote 6 |
| `legal_area_catalog` | multiarea | catálogo presumido global | Lote 5 (decisão) |
| `member_invites`, `user_organizations`, `organization_member_area_access/grants` | Organização/Acessos via API | org é o próprio vínculo/alvo | Lote 6 |
| `partner_area_field_defs`, `partner_area_values`, `partner_vault_audit` | Cofre server-only | **já no padrão novo**; fora de escopo | — |
| views `v_client_guardians` | Parceiros | já `security_invoker` + org | — |
| views `vw_indicator_commission_status`, `vw_portal_commission_details` | portal/indicadores | sem RLS própria; dependem de `security_invoker` + grants (VERIFY inicial item 9) | decisão (§5) |

### 2.3 Com `organization_id`, mas RLS legada sem org/slug (44 da lista do Proxy)

A coluna existe e o Proxy filtra, mas a RLS não: query direta com JWT de outra org atravessa. Agrupadas por lote:

- **Lote 3 (núcleo jurídico/PII):** `clients` (anon do onboarding preservado), `contracts`, `processes`, `process_deadlines`, `indicators`, `client_documents`, `client_interactions`, `client_tags`, `lawyers`, `law_areas`.
- **Lote 4 (financeiro/saúde):** `installments`, `payments`, `commission_payments` (anon select do portal hoje — ver decisão), `financial_transactions`, `financial_categories`, `bank_accounts`, `products`; mais as de saúde sem org no Proxy: `diseases`, `product_diseases`, `contract_diseases` (esta também sem env e sem escopo no Proxy) e `installment_history`.
- **Lote 5 (documentos/comunicação):** `document_templates`, `template_variables`, `notifications`, `birthday_templates`, `birthday_messages`, `marketing_logs`, `legal_contracts`, `legal_contract_workflow` (+ as de 2.2).
- **Lote 6 (identidade/sistema):** `system_settings` (contém segredo de integração), `roles`, `user_roles`, `login_attempts`, `trusted_devices`; mais `backup_logs`, `role_permissions`, `organizations`, `permissions`, `permission_aliases`, `geo_cache` e as de vínculo de 2.2.
- **Já no padrão novo (não tocar):** `client_roles`, `client_relationships`, `partner_alerts`, `partner_payables`, `partner_supplier_profiles`, `shared_custody_waivers`, tabelas do Cofre.
- **Não tocar nesta fase (decisão separada):** `users`, `user_sessions` (identidade/sessão global — policy org quebraria login e troca de org), `client_onboarding_tokens`, `indicator_tokens` (link público por token; Fase 0 já tratou hash/rate-limit do portal).

### 2.4 Divergência conhecida código × migration

A lista do Proxy (26/11) está defasada: `files`, `generated_documents`, `document_template_versions` e `template_variable_bindings` ganharam `organization_id` em migrations de 15/12 e continuam fora da lista — o Proxy não filtra org nelas (só env). Não quebra hoje porque a RLS legada também não filtra; depois do Lote 5, a RLS filtra e o Proxy deveria acompanhar (mudança de código pequena, fora desta frente — ver §4).

---

## 3. Lotes propostos (ordem de risco) e arquivos

Para cada lote: `docs/SQL-FASE1-LOTE{n}-VERIFY-20261216.sql` (antes/depois), `-FORWARD-` e `-ROLLBACK-`. Mais o `SQL-FASE1-VERIFY-INICIAL-20261216.sql` geral.

| Lote | Tabelas | O que o FORWARD faz |
|---|---|---|
| **1** Permissivas | `publications`, `publication_sync_log`, `process_sync_log`, `process_deadline_history`, `client_legal_guardians` | Mata `USING(true)` e grant a `anon`; adiciona org (+env onde falta) com backfill do pai (`processes`/`lawyers`, `process_deadlines`, `clients`); RLS org+env+slug (`publicacoes.*`, `prazos.*`, `clients.*`); logs de sync viram server-only |
| **2** Leads/tarefas | `leads`, `tasks`, `task_history`, `kanban_boards`, `kanban_columns` | `leads` ganha org com backfill via `indicator_id → indicators`; órfão sem indicador fica nulo/relatado/invisível; RLS `leads.*`/`tasks.*`; some a policy `auth.uid()` |
| **3** Núcleo jurídico | `clients`, `contracts`, `processes`, `process_deadlines`, `indicators`, `client_documents`, `client_interactions`, `client_tags`, `lawyers`, `law_areas` | Só RLS/grants (org já existe): org+env+slug CRUD; em `clients`, a parte `anon` do onboarding é recriada intacta a partir do backup |
| **4** Financeiro/saúde | `installments`, `payments`, `commission_payments`, `financial_transactions`, `financial_categories`, `bank_accounts`, `products`, `diseases`, `product_diseases`, `contract_diseases`, `installment_history` | RLS org+env+slug (`receivables.*`, `cashflow.*`, `indicators.*`, `products.*`, `diseases.*`, `contracts.*`); org/env novas nas filhas com backfill do pai |
| **5** Documentos/comunicação | `document_templates`, `template_variables`, `document_template_versions`, `template_variable_bindings`, `generated_documents`, `files`, `notifications`, `birthday_templates`, `birthday_messages`, `marketing_logs`, `legal_contracts`, `legal_contract_workflow`, `legal_area_catalog` | RLS org+env+slug (`doc_templates.*`, `documents.*`, `clients.*`, `contracts.*`); `files` leitura só, escrita server; catálogo global só leitura logada |
| **6** Identidade/sistema | `audit_logs`, `system_settings`, `backup_logs`, `login_attempts`, `trusted_devices`, `member_invites`, `user_organizations`, `organization_member_area_access/grants`, `roles`, `role_permissions`, `user_roles`, `organizations`, `permissions`, `permission_aliases`, `geo_cache` | Conservador: auditoria/sistema com slug, logs/tentativas/dispositivos server-only, vínculos/catálogos leitura com slug e escrita server. `users`, `user_sessions` e tokens de link público **não são alterados** (só aparecem no VERIFY) |

### Desenho comum dos FORWARD (todos os lotes)

- **Transação única**; qualquer aborto desfaz o lote inteiro.
- **Pré-condições que abortam:** helper ausente; lote já aplicado (backup existe — proteção contra reaplicação); slug usado ausente em `permissions`; tabela sem a coluna org/env que o inventário presumia.
- **Helpers executados de verdade** no início (`perform` nos três) — lição do `v_env`: erro de runtime não aparece na criação da função.
- **Backup antes de alterar:** policies, grants e estado de RLS de cada tabela em `public._fase1_backup_20261216` (mesmo padrão do `_parceiros_backup_20261216`), sem acesso de `anon`/`authenticated`.
- **Coluna nova nullable + backfill conservador:** `organization_id`/`environment` só são preenchidos a partir de pai inequívoco por FK (a coluna de FK é conferida em runtime; se não existir, o backfill é pulado com NOTICE e o VERIFY de FKs mostra a real). **Nunca inventa organização.** Órfão fica nulo, relatado no VERIFY (contagem `sem_organization_id`) e **invisível** para `authenticated`, porque a policy exige `organization_id = claim`. Não há `NOT NULL` nesta fase: fechar isso é um lote futuro, depois que o Al decidir o destino dos órfãos.
- **Trigger `_fase1_fill_org_env`** (função nova, executada em teste com temp table dentro do próprio FORWARD): insert do código antigo que não manda org/env recebe os valores da claim assinada. Sem claim (cron/`service_role`), não inventa nada. É o que permite SQL antes do deploy nos lotes 2, 4 e 5.
- **Policies novas** `fase1 <tabela> select/insert/update/delete`, `to authenticated`, `org = claim AND env = claim AND user_can(slug)`; delete só onde existe slug `*.delete` (senão, delete direto é negado e sobra `service_role`). `revoke all from anon` (salvo `clients`), grants mínimos a `authenticated`, `service_role` mantido.
- **Índice** `(organization_id, environment)` onde a coluna é nova.
- **`notify pgrst, 'reload schema'`** no fim.
- **ROLLBACK** restaura policies e grants exatamente como salvos no backup e remove os triggers; colunas e backfill **ficam** (apagar perderia o preenchimento e é inofensivo para o código antigo). Voltar reabre a RLS legada/permissiva: só para desfazer quebra, reaplicando o FORWARD corrigido em seguida.

---

## 4. Ordem exata deploy × SQL, por lote, e degradação pré-SQL

Regra geral: **coluna nova nullable + trigger não quebra código antigo; RLS restritiva só quebra quem não tem claim/slug** — e o cliente atual já manda claim. O risco real de cada lote é fluxo server/cron que insere sem org, ou tela que lê tabela que virou server-only.

| Lote | Ordem | Por quê / o que conferir antes |
|---|---|---|
| Inicial | **VERIFY inicial → guardar saída → versionar helpers** | Sem a foto real, qualquer lote é chute. Confirmar também `SUPABASE_JWT_ROLE=authenticated` na Vercel (Production/Preview) |
| 1 | **Deploy pequeno antes, depois SQL** (ou SQL aceitando órfão temporário) | A leitura/triagem logada não quebra (claim+slug). O risco é o **sync DJEN** inserir publicação sem org: com `service_role` o insert passa, mas a linha nasce órfã e **invisível** na fila até backfill manual. Ideal: deploy do sync mandando `organization_id` (e `publications` na lista org do Proxy) **antes** do SQL. Sem deploy, aplicar numa janela sem sync e rodar o backfill de novo depois (o UPDATE de backfill pode ser reexecutado avulso) |
| 2 | **SQL antes do deploy** | Insert de lead do código antigo ganha org pelo trigger (claim). Lead antigo sem indicador some da tela (órfão) — conferir a contagem no VERIFY antes e decidir (§5) antes de aplicar, ou aceitar sumir até a decisão. Deploy depois: `leads`/`task_history` na lista org do Proxy (defesa em profundidade) |
| 3 | **SQL antes, sem deploy** | Org já existe e o Proxy já filtra; só a RLS aperta. Pré-condições: definição de `user_can` conferida (superadmin), slugs existentes (o FORWARD aborta se faltar). Testar logo após: login, lista de clientes, onboarding por link (anon preservado), portal do indicador |
| 4 | **SQL antes, com uma exceção** | Financeiro idem Lote 3. Exceção: `commission_payments` tem SELECT de `anon` hoje (portal, STATUS_SEGURANCA P1) e o FORWARD revoga. **Antes do Lote 4**, confirmar se o portal lê comissão direto como anon ou via API/view; se direto, deploy migrando o portal para `service_role`/view **antes** do SQL, ou retirar `commission_payments` do lote até migrar |
| 5 | **SQL antes do deploy** | Documentos novos já escrevem org via API `service_role`; leitura direta ganha slug. `files` escrita já é server por desenho. Deploy depois: adicionar `files`, `generated_documents`, `document_template_versions`, `template_variable_bindings` à lista org do Proxy e alinhar `lib/supabase-server.ts` (listas divergentes, diagnóstico §2) |
| 6 | **SQL em janela, com teste de login em seguida** | Não toca `users`/`user_sessions`/tokens, mas aperta `system_settings`, vínculos e catálogos que telas de Organização/Configurações leem direto. Se alguma tela ler `trusted_devices`/`login_attempts` direto (presumido API), ela esvazia — VERIFY + teste guiado logo após; rollback é imediato. `system_settings` com slug ainda expõe segredo de integração a quem tem `settings.read`: decidir server-only antes (§5) |

**Degradação pré-SQL (enquanto um lote não entra):** nada muda — é o estado atual. A garantia continua sendo o Proxy no cliente + RLS legada por ambiente. Ou seja: cada lote não aplicado mantém aberta a leitura cross-org daquelas tabelas para qualquer usuário logado que chame o PostgREST direto. Não há degradação nova introduzida por esperar; há risco mantido, maior nos lotes 1–3.

**Entre lotes:** aplicar um, rodar VERIFY do lote, testar as telas do módulo (production e test), só então o próximo. Lotes são independentes entre si (backup por fase), exceto a ordem de risco recomendada.

---

## 5. Decisões para o Al

1. **Órfãos de `leads`** (sem `indicator_id` ou indicador sem org): quantos são (VERIFY inicial) e de qual organização? Opções: atribuir manualmente à org dona (UPDATE avulso conferido), arquivar, ou deixar invisível. O SQL não decide isso.
2. **Órfãos de `publications`** (sem processo nem advogado responsável, ou pais sem org): idem. E o sync DJEN passa a mandar `organization_id` de qual org quando a publicação não casa com processo nenhum?
3. **`diseases` é catálogo global ou dado de cada organização?** O Lote 4 adiciona org nullable sem backfill; se for catálogo, o certo é policy de leitura logada sem org (como `legal_area_catalog`) e escrita só de quem tem `diseases.update` — ajustar antes de aplicar.
4. **`legal_area_catalog`, `organizations`, `permissions`, `permission_aliases` globais**: confirmar que leitura logada sem org/env está ok (é o desenho do Lote 5/6).
5. **`system_settings`**: leitura direta com `settings.read` (desenho atual do Lote 6) ou **server-only** (mais seguro, pode esvaziar tela de Configurações que leia direto)? Recomendação: server-only, depois de confirmar que a tela lê via API.
6. **`client_legal_guardians` ainda é usada** ou morreu com Parceiros (`client_relationships`)? Se morta, melhor revogar tudo (server-only) ou dropar num lote futuro, em vez de dar RLS nova.
7. **Slug por analogia**: `kanban_*` e `task_history` com `tasks.*`, `law_areas` com `lawyers.*`, `notifications` com `dashboard.read`, `marketing_logs` com `leads.read`, vínculos multiarea com `members.manage`. Confirmar ou trocar antes dos lotes 2/3/5/6.
8. **Delete direto negado** onde não há slug `*.delete` (`leads`, `publications`, `installments`, `payments`, `commission_payments`, `birthday_messages`, `member_invites`): alguma tela apaga essas tabelas direto do navegador? Se sim, criar o slug ou mapear para `*.update` antes do lote.
9. **Views do portal** (`vw_indicator_commission_status`, `vw_portal_commission_details`): o VERIFY inicial mostra `security_invoker` e grants. Se a view roda como dono e `anon` tem SELECT, o token é a única barreira — decidir migrar o portal para API `service_role` (recomendado) num lote futuro.
10. **`users`/`user_sessions`**: fora desta fase por desenho. Fechar isso exige desenho próprio (login, troca de org, impersonação) — registrar como Fase 1b.
11. **Fechamento futuro**: depois dos órfãos resolvidos, lote de `NOT NULL` em `organization_id`/`environment` + FKs onde faltarem. Não fazer agora.

## 6. Riscos residuais e limites desta entrega

- Inventário montado **sem banco**: nome de coluna de FK, existência de tabela/coluna e policy atual podem divergir. Os FORWARD foram escritos para abortar ou pular com NOTICE nesses casos, mas o VERIFY inicial é quem manda — divergência encontrada = ajustar o lote antes de aplicar, não forçar.
- `user_can` pode ter semântica diferente da presumida (superadmin, org da claim × org do registro). A definição viva no VERIFY inicial resolve; se `user_can` já conferir org internamente, as policies continuam corretas (redundância inofensiva).
- RLS nova não protege rota `service_role` mal escopada nem RPC `SECURITY DEFINER` sem filtro de org (24 RPCs no espelho; diagnóstico §2). Isso é frente própria (auditoria de RPCs), não coberta aqui.
- Trigger de preenchimento confia na claim: correto para insert logado; insert `service_role` sem org continua gerando órfão invisível (relatado no VERIFY), não vazamento.
- Rollback restaura o estado permissivo anterior — inclusive `USING(true)` do Lote 1. Usar só como desfazer temporário.

## 7. Arquivos entregues (em `docs/`)

- `FASE1-ISOLAMENTO-20261216.md` (este relatório)
- `SQL-FASE1-VERIFY-INICIAL-20261216.sql`
- `SQL-FASE1-LOTE{1..6}-VERIFY-20261216.sql`
- `SQL-FASE1-LOTE{1..6}-FORWARD-20261216.sql`
- `SQL-FASE1-LOTE{1..6}-ROLLBACK-20261216.sql`

**Ordem de execução sugerida:** VERIFY inicial → decisões 1–8 → Lote 1 (com deploy do sync antes) → Lote 2 → Lote 3 → Lote 4 (conferindo portal) → Lote 5 → Lote 6 em janela. VERIFY de cada lote antes e depois, guardando as saídas.
