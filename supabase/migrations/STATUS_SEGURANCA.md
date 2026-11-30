# Status de segurança — registrado em 23/11/2026

> **ATUALIZAÇÃO (01/12/2026) — chave ECC:** rotação ES256 concluída e ponte
> HS256 removida. `SUPABASE_JWT_SECRET` não existe mais na Vercel; o JWKS público
> publica apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`
> (`f2a1c7b4…`, `83b7ae9a…` e `c73f6852…` removidas). **Não há mais nada para
> revogar.** **F4b-2c segue pendente.** Falta confirmar o `kid` do token em
> Production/Preview/Development (sem fallback no JWKS). Detalhes:
> `docs/PLANO-EXECUCAO-ECC-20261128.md`.

Todas as validações abaixo foram **confirmadas pelo usuário**. Não repetir solicitações
já marcadas como OK.

## PONTO DE PARTIDA (próxima sessão)

- **Concluído e verificado:** Bloco 3 (checklist 100%), P1 (anon sem escrita,
  SELECT e EXECUTE mínimos) e **P2 100%** — lotes 01 (`http_*` sem `anon`),
  02 (rotas de servidor → service_role), 03 (`app_*` de auth/admin revogadas do
  anon) e onboarding (link correto `/onboarding/<token>`: 1ª abertura mostra o
  formulário; após o envio, a 2ª exibe "Este link já foi utilizado.").
- **Último push:** `6fcfd7c` (arquivos de config/status; o push de código da
  migração foi `cf3a1f3`).
- **P2 concluído em 23/11/2026:** não há itens pendentes de teste; restam apenas
  os itens futuros abaixo. O teste anterior usou por engano um link de
  `/portal/indicador/<token>` (tabela `indicator_tokens`), que não tem o campo
  `used` — por isso não exibia a mensagem.
- **P2-01 concluído em 23/11/2026:** Supabase Support executou
  `p2/01_http_sem_public.sql` como `supabase_admin`. Verificação: **0** funções
  `http_*` executáveis por `anon`; `postgres_executa=true`; sync DJEN em `test`
  retornou 1 publicação, sem `42501`.
- **Futuros (adiados em 23/11/2026):** ~~rotação da chave ECC/ES256~~ —
  **concluída em 01/12**; `organization_id` / multitenancy real segue pendente.
  Plano completo em `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`.
- Deploy: `https://inove-juris.vercel.app` · Supabase ref `jhlxzqsgmudkbjkynqdl`.

## Bloco 3 — concluído

SQL dos lotes 00 a 15 aplicado no SQL Editor e verificado.

### Validações funcionais confirmadas

- [x] Geração de link no ambiente correto (`environment` enviado no INSERT).
- [x] Portal do indicador troca produção ↔ teste conforme o `environment` do token.
- [x] Pagamento de comissão validado no banco (valor acima do saldo rejeitado).
- [x] "Último acesso" registrado e exibido em horário de Brasília.
- [x] Modal Gerenciar Acessos sem rolagem horizontal.
- [x] Onboarding novo salva os dados e o link passa a dizer "já utilizado".
- [x] Upload e download de documentos/modelos.
- [x] Link revogado mostra a mensagem de revogação.
- [x] Link temporário expirado mostra a mensagem de expiração.
- [x] Login/logout e heartbeat.
- [x] Troca de ambiente produção ↔ teste no painel.
- [x] Usuário logado cria/edita registros normalmente.

### Validações adicionais confirmadas

- [x] Usuário não superadmin tentando alterar RBAC: **negado com 403** na rota
  `/api/settings/rbac` (testado em `test` via console do navegador, 23/11/2026).
  A aba "Perfis e Permissões" também exibe "Acesso restrito" para não superadmin.

**Checklist do Bloco 3: 100% confirmado.**

## P1 — concluído

### Lote 01 — `p1/01_anon_sem_escrita.sql`

- [x] Aplicado.
- [x] Verificação: apenas `clients` com `UPDATE` no `anon`.
- [x] Onboarding, portal e usuário logado OK após a aplicação.

### Lote 02 — `p1/02_anon_select_minimo.sql`

- [x] Aplicado.
- [x] Verificação: exatamente 7 tabelas/views com SELECT no `anon`:
  `clients`, `client_onboarding_tokens`, `commission_payments`, `contracts`,
  `indicator_tokens`, `indicators`, `vw_portal_commission_details`.
- [x] Onboarding, portal e usuário logado OK após a aplicação.

### Lote 03 — `p1/03_inventario_funcoes_anon.sql`

- [x] Inventário rodado: 103 funções executáveis por `anon`.
- [x] Classificação cruzada com o código (ver lote 04).

### Lote 04 — `p1/04_anon_funcoes_minimas.sql` (aplicado)

- Revoga `EXECUTE` de `anon` em 21 nomes de função de negócio (23 contando as
  sobrecargas de `search_clients` e `process_installment_payment`): busca,
  financeiro, prazos, cancelamento/estorno, guardiões, órfãos, `djen_fetch`,
  `normalize_deadline_at`.
- Resultado: 5 funções sumiram (prazos, `djen_fetch`, `normalize_deadline_at`);
  as outras 16 continuaram porque eram concedidas a `PUBLIC` (anon herda).
- **Mantém** para `anon`: helpers `_rls_*`, `_auth_require_superadmin`,
  `get_auth_organization`, `log_audit_event`, `set_app_environment`,
  `app_mark_onboarding_used`, `app_touch_indicator_token` e todas as `app_*` de
  auth/sessão/admin — porque as rotas de servidor usam a **chave anon**.
- Verificação dos fluxos públicos/auth: 6 funções seguem liberadas (OK).
- Funções de extensão (`http_*`, `pg_trgm`, `unaccent`) são grant a `PUBLIC`;
  ficam para o P2 (revogar só de `anon` não tem efeito).
- Sem reteste funcional: nenhum fluxo público/logado muda.

### Lote 04b — `p1/04b_anon_sem_public_execute.sql` (aplicado e verificado)

- Correção do 04: para as 21 funções de negócio, `REVOKE EXECUTE FROM PUBLIC, anon`
  e `GRANT EXECUTE TO authenticated, service_role`. Remove o acesso herdado de
  `PUBLIC` sem afetar logados/servidor. Idempotente.
- [x] Verificação: consulta 1 do lote 04 retornou **0 linhas** (nenhuma função de
  negócio executável por `anon`).
- [x] Consulta 2: 6 funções públicas/auth seguem liberadas.

### Resumo do P1

- `anon` sem INSERT/UPDATE/DELETE/TRUNCATE (só UPDATE em `clients`, onboarding).
- `anon` com SELECT em apenas 7 tabelas/views dos links públicos.
- `anon` sem EXECUTE nas funções de negócio; mantém apenas auth/sessão/admin
  (rotas de servidor usam chave anon), helpers de RLS e links públicos.

## P2 — concluído (exceto onboarding)

### Lote 01 — `p2/01_http_sem_public.sql` (concluído em 23/11/2026)

- Revoga `EXECUTE` das funções `http_*` de `PUBLIC`/`anon`/`authenticated` (SSRF);
  mantém `service_role`, `postgres` e o dono da `djen_fetch`.
- Executado pelo **Supabase Support** como `supabase_admin` (as funções `http_*`
  pertencem a `supabase_admin`; o `REVOKE` como `postgres` é no-op e `SET ROLE
  supabase_admin` falha com 42501).
- Único consumidor é `djen_fetch` (`SECURITY DEFINER`, roda como `postgres`,
  host fixo no DJEN). O `http_get` interno executa como `postgres` — por isso não
  quebra. (`lib/djen.ts` já migrado para service_role no lote 02.)
- [x] Verificação: **0 linhas** de funções `http_*` executáveis por `anon`.
- [x] `postgres` ainda executa `http_get` (`postgres_executa=true`).
- [x] Teste funcional: sincronização DJEN em Publicações (`test`) retornou **1
  publicação**, sem `42501`.

### Lote 02 — rotas de servidor: anon → service_role (código, aplicado)

- Objetivo: tirar a chave anon das rotas de servidor, para depois poder revogar
  `EXECUTE` das funções `app_*` de auth/sessão/admin do `anon`.
- Migrados para `createServiceRoleClient` / `getServiceRoleKey`:
  - `lib/server-auth.ts` → `requireSessionContext` (usado por quase todas as rotas).
  - `lib/supabase-server.ts` → `getSupabaseServer` (só `auth/session`).
  - `app/api/ai/generate/route.ts` → validação de sessão.
  - `lib/djen.ts` → `fetchViaSupabaseRpc` (`djen_fetch`).
- Seguro porque todas são chamadas **RPC** para funções `SECURITY DEFINER`
  (rodam como `postgres`, independentemente do papel de quem chama). Nenhum
  `.from()` que dependa de RLS nesses pontos.
- A chave anon do **cliente** (`lib/supabase.ts`, `NEXT_PUBLIC_*`) permanece —
  é a chave pública esperada no navegador; o cliente usa o JWT de sessão
  (papel `authenticated`) nas RPCs de negócio.
- Pré-requisito confirmado pelo usuário: `SUPABASE_SERVICE_ROLE_KEY` configurada
  na Vercel (Production). Typecheck limpo.
- [x] Validado após deploy: login e navegação logada OK; `POST /api/ai/generate`
  (`dashboard_insight`) retornou **503** ("Chave do Gemini não configurada") e
  **não 401** — provando que `app_validate_session` via service_role funciona.

### Lote 03 — `p2/03_anon_sem_app_auth.sql` (aplicado e verificado)

- Revoga `EXECUTE` de `PUBLIC, anon` nas 15 funções `app_*` de auth/sessão/admin
  e regrant a `authenticated, service_role` (padrão do P1/04b).
- As funções RBAC já são service_role-only; as públicas (`app_touch_indicator_token`,
  `app_mark_onboarding_used`, `set_app_environment`, helpers de RLS) ficam de fora.
- [x] Verificação 1: consulta de `app_*` com EXECUTE no anon retornou **exatamente
  2 linhas** (`app_mark_onboarding_used`, `app_touch_indicator_token`).
- [x] Verificação 2: `service_role` segue executando `app_validate_session`
  (`true`).
- Testes funcionais:
  - [x] Login OK.
  - [x] Portal do indicador registra último acesso OK.
  - [x] **Onboarding:** validado com o link correto `/onboarding/<token>`, gerado
    pelo botão "Link Onboarding" em Clientes. 1ª abertura → formulário; após o
    envio, 2ª abertura do mesmo link → "Acesso Inválido / Este link já foi
    utilizado." (`app/onboarding/[token]/page.tsx:74`). O teste anterior usou um
    link de `/portal/indicador/<token>` (indicador), que não exibe essa mensagem.
    `app_mark_onboarding_used` segue executável pelo `anon`.

## P2 self-service — concluído

- Bloco 3 (100%), P1 e P2 lotes 01, 02 e 03 aplicados e verificados.
- Restam apenas itens fora do self-service / futuros:
  - ~~Rotação da chave ECC/ES256.~~ **Concluída em 01/12.**
  - `organization_id` / multitenancy real.

## Próximos itens (P2)

- Adiados com plano documentado em
  `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`:
  - ~~Rotação da chave ECC/ES256.~~ **Concluída em 01/12.**
  - `organization_id` / multitenancy real.
