# Handoff — Item 4 (Membership), 29/11/2026

## Estado

- Plano de execução **aprovado pelo usuário**: `PLANO-EXECUCAO-MEMBERSHIP-20261129.md`.
- Protótipos aprovados e preservados:
  - `MOCKUP-RECURSOS-MULTITENANT-20261129.html`
  - `PROTOTIPO-MULTIPLAS-EMPRESAS-20261129.html`
  - `PROTOTIPO-VITRINE-MULTITENANT-20261129.html`
- **Estado final (30/11):** todo o SQL foi executado pelo usuário (com VERIFY
  `OK` em cada lote) e todo o código foi publicado. Último commit:
  `5fd8eaa`; último deploy: `https://inove-juris-jr8sey5kb-alcantarus-projects.vercel.app`
  (Ready, alias `inove-juris.vercel.app` com HTTP 200).
- **Pendente para 01/12:** testes funcionais/pgTAP (seção no fim deste arquivo).

## Fechamento da frente de chaves ECC (01/12)

Rotação ES256 encerrada: `vercel env ls` nao lista mais `SUPABASE_JWT_SECRET` em
nenhum dos tres ambientes e confirma `SUPABASE_JWT_PRIVATE_JWK` e
`SUPABASE_JWT_KID` presentes. O JWKS publico
(`https://jhlxzqsgmudkbjkynqdl.supabase.co/auth/v1/.well-known/jwks.json`)
publica apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`; `f2a1c7b4...`
(exposta, revogada em 29/11), `83b7ae9a...` (antiga) e `c73f6852...` (standby que
bloqueava importacao) nao aparecem mais. **Nao ha mais nada para revogar.**

Correcao aplicada em 01/12: `env ls` mostrava entradas duplicadas para
`PRIVATE_JWK`/`KID` — alem da entrada geral correta, havia entradas especificas
em Development e Preview com a chave antiga `f2a1c7b4...`. As quatro entradas
obsoletas foram removidas pela API da Vercel; restou uma entrada por variavel
cobrindo os tres ambientes. `vercel env pull --environment development` confirmou
`SUPABASE_JWT_KID = 6c2af4e9-bacc-45af-8527-138df3cd8169` e JWK privado com o
mesmo `kid` e `x/y` iguais ao JWKS publico. Como a entrada unica cobre Production
e Preview, os tres ambientes usam a mesma chave verificada. Verificacao concluida
em 01/12: `env pull` em Development (KID e x/y do JWK), API da Vercel (uma unica
entrada por variavel com alvo `production,preview,development`), JWKS publico
(apenas `6c2af4e9...`) e smoke test funcional em **Production** com header
`alg=ES256`, `kid=6c2af4e9...`. Preview e Development ficaram verificados por
configuracao — nao houve login nesses ambientes (Preview exige SSO da Vercel e o
`.env.local` nao tem variaveis JWT para `next dev`). Detalhes em
`docs/PLANO-EXECUCAO-ECC-20261128.md`.

## Arquivos prontos para execução (pelo usuário, no SQL Editor)

1. `VERIFY-ROLES-LEGADOS-20261129.sql` — Fase 0, somente leitura. Mede os 2
   vínculos legados em `user_organizations` (`role_id` 1 e 104).
2. `FORWARD-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, aditivo. Colunas em
   `user_organizations` e `user_sessions`, helpers `private.user_org_ids()` e
   `private.user_admin_org_ids()`, 4 policies, RPCs `app_my_organizations` e
   `app_switch_organization`, backup `backup_user_organizations_20261129`.
3. `VERIFY-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, somente leitura,
   esperado `situacao = OK`.
4. `ROLLBACK-MEMBERSHIP-FUNDACAO-20261129.sql` — Fase 1, desfaz só objetos
   novos e preserva o backup.

## Ajuste aplicado em 29/11 (policies)

`VERIFY-MEMBERSHIP-FUNDACAO` retornou `policies_ok = false` porque existia a
policy legada **"P0 somente leitura"** em `user_organizations` (SELECT,
`anon`/`authenticated`, `using (_rls_can_access(NULL::text))`). Sendo
PERMISSIVE, ela fazia OR com a policy nova e permitia leitura de todos os
vínculos por qualquer sessão válida.

- Diagnóstico: `VERIFY-POLICIES-USER-ORG-20261129.sql` (somente leitura) confirmou
  5 policies: 1 legada + 4 novas. Papel `16485` = `authenticated`.
- Correção: `FORWARD-AJUSTE-POLICY-USER-ORG-20261129.sql` remove somente a legada,
  com gate de 5 policies antes e 4 depois.
- Desfazer: `ROLLBACK-AJUSTE-POLICY-USER-ORG-20261129.sql` recria a policy legada.

Após executar o ajuste, repetir `VERIFY-MEMBERSHIP-FUNDACAO`; esperado `OK`.

## Fase A — backfill de cargos (preparado, aguardando execução)

Medição feita em 29/11 (`VERIFY-ROLES-LEGADOS`): 2 vínculos, ambos
`user_id = 2` (`alcantarus@gmail.com`):

| `role_id` | Empresa | `role_key` definido |
|---|---|---|
| 1 | `eaf29983-…` Alcântara Advocacia (`is_demo=false`) | `admin` |
| 104 | `cf4c416b-…` InoveJuris Demonstração (`is_demo=true`) | `viewer` |

Na homologação, o acesso real virá das permissões granulares — `role_key`
apenas identifica o vínculo. O escritório do Dr. Anderson **ainda não existe**
no banco; entra na Fase de onboarding.

Arquivos: `FORWARD-BACKFILL-ROLE-KEY-20261129.sql`,
`VERIFY-BACKFILL-ROLE-KEY-20261129.sql`,
`ROLLBACK-BACKFILL-ROLE-KEY-20261129.sql`. O FORWARD tem gate de 2 linhas e
UPDATE apenas nessas; esperado `situacao = OK` no VERIFY.

## Estabilidade de sessao (29/11, tarde)

Investigacao concluida: a definicao viva de `_auth_session_payload` usava
`interval '90 seconds'` (nao os 10 minutos documentados na migration antiga),
o que derrubava sessoes quando o navegador suspentia o heartbeat em segundo
plano. Causa provavel da desconexao precoce relatada pelo usuario.

Aplicado em codigo (commit `d2306cd`, corrigido em `74a415c`):

- `close_session` encerra apenas a sessao da aba (`app_logout`), nao todas as
  sessoes do usuario — Anderson no iPhone e Fernando no PC permanecem conectados;
  Anderson logando novamente no PC encerra a sessao antiga do iPhone pela regra
  existente em `app_complete_login`.
- Guard `REOPEN_GAP_MS` (2 min) removido do bootstrap — nao force mais logout
  com base em `sessionStorage` limpo pelo sistema operacional.
- Tolerancia do heartbeat aumentada de 90 s para **20 min** via
  `FORWARD-SESSION-TOLERANCIA-20261129.sql`, com backup e rollback
  (`ROLLBACK-SESSION-TOLERANCIA-20261129.sql` restaura os 90 s).
  `VERIFY-SESSION-TOLERANCIA-20261129.sql` retornou `situacao = OK`.
- Migration equivalente: `supabase/migrations/20261129210000_session_tolerancia.sql`.

`session_timeout` medido em 29/11 (consulta 3 do VERIFY):

| Ambiente | `enabled` | `seconds` | `warning_seconds` |
|---|---:|---:|---:|
| production (`eaf29983-…`) | true | **600 (10 min)** | **60 (1 min)** |
| test (`cf4c416b-…`) | true | 1800 (30 min) | 300 (5 min) |

O padrao do codigo (`lib/session-timeout.ts`) e 30 min / aviso 5 min. Ou seja,
producao tem uma **configuracao mais rigorosa** — segunda causa concreta da
sensacao de desconexao "antes do tempo": apos 9 min o aviso aparece e aos 10 min
o logout dispara. **Decisao do usuario (29/11): opcao B** — manter o logout em 10 min e subir o
aviso para 5 min (antes: 1 min). Arquivos preparados:
`FORWARD-SESSION-TIMEOUT-AVISO-20261129.sql` (gate 600s/60s, backup fora da
transacao, atualiza apenas `warning_seconds`/`warning_minutes` da org de
producao), `VERIFY-SESSION-TIMEOUT-AVISO-20261129.sql` (esperado `OK`) e
`ROLLBACK-SESSION-TIMEOUT-AVISO-20261129.sql`. Executados pelo usuario em
29/11: o primeiro FORWARD falhou com SQLSTATE 55000 (system_settings sem
REPLICA IDENTITY e publicada para UPDATE); apos adicionar
`ALTER TABLE public.system_settings REPLICA IDENTITY FULL` ao FORWARD, a
reexecucao funcionou. Verificacao direta confirmou o valor final em producao:
`{"enabled":true,"minutes":10,"seconds":600,"warning_minutes":5,"warning_seconds":300}`.
O backup `public.backup_session_timeout_20261129` tem 1 linha preservada.

Sessoes ativas/ociosas medidas em 29/11 (consulta 4 do VERIFY, limiar 20 min):

| Ambiente | `sessoes_ativas` | `possivelmente_ociosas` |
|---|---:|---:|
| production | 1 | 0 |
| test | 1 | 1 |

A sessao de teste ociosa e provavelmente abandonada (sem heartbeat ha >20 min);
nao foi encerrada nem alterada — apenas medida. Producao esta saudavel.

## Fase C — gestao de membros (preparado, aguardando execucao)

Menu decidido: entrada **"Empresas"** dentro de **Configurações**.

Arquivos: `FORWARD/VERIFY/ROLLBACK-MEMBERSHIP-GESTAO-20261129.sql`.
Criam 4 RPCs (`app_org_members`, `app_org_invite_member`,
`app_org_update_member_role`, `app_org_remove_member`), todas com:

- org ativa lida de `user_sessions`, nunca do cliente;
- permissao restrita a admin da empresa ou superadmin;
- ultimo admin nao pode ser rebaixado nem removido;
- `audit_logs` com `organization_id`, ambiente da sessao, cargo anterior e novo;
- revogacao marca `is_active = false` (nao apaga a linha).

Decisoes adotadas: convite apenas de usuario ja cadastrado; protecao do ultimo
admin. A tela global `/usuarios` permanece inalterada. Executado pelo usuario em
29/11: primeiro FORWARD falhou com `v_env` nao declarado em `app_org_members`
(efeito de um replaceAll); apos corrigir a selecao daquela RPC, a reexecucao
funcionou e o VERIFY retornou `situacao = OK`.

## Fase D — permissoes granulares da homologacao (preparado)

Arquivos `FORWARD/VERIFY/ROLLBACK-DEMO-PERMISSIONS-20261129.sql`.

- Tabela `demo_permissions(user_id, organization_id, permission_key, granted_by,
  granted_at)` com PK composta e catalogo fixo p1..p12 (12 funcoes nos grupos
  Navegacao/Operacao/Administracao). Sem perfis pre-definidos.
- Helper `private.user_demo_permission(text)` para uso futuro nas policies de
  dominio (a aplicacao efetiva nas telas sera uma etapa de endurecimento).
- RPCs: `app_demo_targets` (alvos que o admin pode gerenciar — apenas usuarios
  de suas empresas de producao), `app_my_demo_permissions` e
  `app_set_demo_permissions` (substitui o conjunto e grava diff em auditoria).
- Regra de ouro: admin so altera permissoes da propria equipe; nunca ve outros
  prospectos; a homologacao e sempre a unica organizacao `is_demo = true`.

Executado pelo usuario em 29/11: primeiro VERIFY deu `FALHA` apenas em
`tabela_ok` porque o check esperava 6 colunas e a tabela tem 5 — corrigido o
VERIFY; reexecucao retornou `situacao = OK` com todos os checks `true`.

UI implementada em 30/11: rota `app/api/organization/demo-permissions/route.ts`
e modal "Definir acesso" em `components/settings/OrganizationsTab.tsx` com 12
switches em 3 grupos, busca, contador, diff em tempo real ("+X / −Y"), acoes
"Liberar/Remover todas" e previa "Ver como ele ve". O menu e o titulo da aba
foram renomeados para **Membros da Empresa** (antes "Empresas").

Observacao: o helper `private.user_demo_permission()` esta criado, mas a
aplicacao efetiva das permissoes nas policies de todos os modulos e uma etapa
de endurecimento posterior — nao se deve afirmar que as permissoes ja bloqueiam
funcionalidades em toda a aplicacao.

## Endurecimento — lote 1 de leitura (preparado em 30/11)

Inventario de policies medido em 30/11 (~101 policies, tabelas com `P0 sessao`
e `P0 tenant teste compartilhado`). Abordagem: **policies AS RESTRICTIVE**,
combinadas com as existentes por AND — nao reescrevem nem removem as P0.

Arquivos: `FORWARD/ROLLBACK-ENDURECIMENTO-HELPER-20261130.sql` (cria
`public._rls_demo_allowed(text)`: true fora da demo, para links publicos e para
superadmin; dentro da demo consulta `private.user_demo_permission`) e
`FORWARD/VERIFY/ROLLBACK-ENDURECIMENTO-LEITURA-20261130.sql` (SELECT restritivo
em contracts/installments/clients -> p2 e financial_transactions/
bank_accounts/payments -> p3).

Lote 1 executado pelo usuario em 30/11: VERIFY `situacao = OK`, com
`restritivas_ok`, `p0_preservadas` e `todas_restritivas` todos `true`.

Lote 2 preparado: `FORWARD/VERIFY/ROLLBACK-ENDURECIMENTO-ESCRITA-20261130.sql`
adiciona 15 policies restritivas (INSERT/UPDATE/DELETE) em contracts,
installments e clients (p5) e payments/financial_transactions (p6). UPDATE tem
`using` e `with check`. Aguardando execucao.

Lote 2 executado pelo usuario em 30/11: VERIFY `situacao = OK`
(`quorum_ok`, `todas_restritivas`, `update_com_check`, `leitura_ok`).

Lote 3 preparado: `FORWARD/VERIFY/ROLLBACK-ENDURECIMENTO-ADMIN-20261130.sql`
adiciona 28 policies restritivas: client_documents (p8 escrita),
user_organizations (p9 leitura/escrita), system_settings (p10 escrita apenas —
leitura livre para nao quebrar o bootstrap), birthday_templates/
birthday_messages/marketing_logs/leads (p11 leitura/escrita) e backup_logs
(p12 leitura/insercao). Aguardando execucao.

Lote 3 executado pelo usuario em 30/11: VERIFY `situacao = OK` com todos os
checks `true` (p8..p12, lotes 1 e 2 preservados).

Filtragem de menu implementada em 30/11: `lib/auth.tsx` expoe
`demoPermissions` (carregada via `app_my_demo_permissions`) e `Sidebar.tsx`
oculta itens na homologacao conforme o mapa href -> permissao. Fora da demo
nenhum item e ocultado. Notificacoes nao exige permissao.

Commit/publicacao deste lote: **concluidos** em 30/11 (`5fd8eaa`, deploy
`inove-juris-jr8sey5kb`, alias com HTTP 200). Pendente: testes pgTAP por tabela.

## Remocao da ponte HS256 (01/12)

Apos >24h de estabilidade do ES256 e com o JWKS publico contendo apenas a
chave `6c2af4e9-bacc-45af-8527-138df3cd8169`, o usuario autorizou e o agente
removeu `SUPABASE_JWT_SECRET` dos tres ambientes da Vercel com
`npx vercel env remove SUPABASE_JWT_SECRET --confirm-name SUPABASE_JWT_SECRET`.
`npx vercel env ls` confirmou que a variavel nao existe mais; permanecem apenas
`SUPABASE_JWT_PRIVATE_JWK` e `SUPABASE_JWT_KID`.

Redeploy de producao: `https://inove-juris-3xj77e7ux-alcantarus-projects.vercel.app`
(Ready). O aviso do CLI ("remover a variavel nao revoga a credencial") se
aplica ao segredo no provedor Supabase — a variavel de ambiente foi removida.
Validacao de login pelo usuario ainda pendente nesta data.

## Correcao do convite de membro (01/12)

Bug encontrado no teste funcional: `app_org_invite_member` fazia INSERT em
`user_organizations` sem `role_id` (NOT NULL) e falhava com SQLSTATE 23502,
devolvendo 500 "Nao foi possivel convidar o membro". O VERIFY original so
checava existencia das funcoes — por isso passou com OK.

Corrigido por `FORWARD-CORRECAO-CONVITE-20261201.sql`: a RPC agora resolve
`role_id` pelo catalogo `roles` + `environment` da sessao
(admin->Administrador, lawyer->Advogado com fallback Estagiario em test,
assistant/viewer->Estagiario). Backup da definicao antiga em
`public.backup_app_org_invite_member_20261201`. `VERIFY-CORRECAO-CONVITE-20261201.sql`
rodado pelo usuario em 01/12: **situacao = OK**. Rollback disponivel em
`ROLLBACK-CORRECAO-CONVITE-20261201.sql`. As outras 3 RPCs de gestao apenas
fazem UPDATE e nao tinham o bug.

## Gate 0b — fechado em 01/12

As policies usam `to authenticated`. **Development:** `SUPABASE_JWT_ROLE =
authenticated` (lido por `vercel env pull`, variável do tipo Config).
**Production:** a variável é Secret e não pode ser lida pelo CLI, mas o gate foi
respondido pela via funcional — decodificando localmente o payload do token
emitido por `/api/auth/session` em produção: `alg=ES256`, `kid=6c2af4e9...`,
`role=authenticated`, `environment=production`, `sub=2`, `valid=true`. Portanto
**não é necessário** trocar `to authenticated` por `to anon` no FORWARD. Segredo
algum foi impresso ou colado no chat.

## Decisões consolidadas

- `user_organizations` é a tabela canônica de membership — **não criar**
  `organization_members` duplicada.
- Cargo é por vínculo: Pedro é `admin` no Escritório Avante e `lawyer` no
  escritório do Dr. Anderson Alcântara.
- Homologação unificada com **permissões granulares por pessoa** (12 chaves),
  sem perfis `básico`/`avançado` pré-definidos.
- Sem backfill automático de `role_key`: as 2 linhas legadas ficam nulas até
  decisão explícita após medição.
- Break-glass com motivo e expiração; consentimentos LGPD versionados;
  auditoria com `organization_id`.

## Retomada em 01/12 — testes funcionais

Tudo implementado e publicado. O que falta é **validar**, não codificar:

1. **Login**: credenciais → empresa (produção primeiro, demonstração por
   último); `admin`/`lawyer`/`viewer` corretos; sem `42501`.
2. **Troca de empresa** pela pílula no topo: verde/âmbar, JWT re-assinado,
   toast temporário; fechar aba não derruba o outro dispositivo.
3. **Membros da Empresa** (Configurações): listar, convidar, alterar cargo,
   revogar; último admin protegido; auditoria com `organization_id`.
4. **Definir acesso**: 12 funções, diff, prévia, salvar; ver o efeito no menu
   e nos dados dentro da homologação.
5. **pgTAP**: membro com/sem permissão, não-membro, admin e `anon`, dentro e
   fora da demo. Escrever `supabase/tests/*_rls_test.sql` e rodar
   `supabase test db` (o usuário roda; agente não executa SQL).
6. Se algum teste falhar: rollback do lote correspondente (`ROLLBACK-ENDURECIMENTO-*`).

Não há mais pendência de implementação do item 4 neste momento.

## Restrições operacionais (inalteradas)

- Nenhum SQL executado pelo agente; o usuário roda no SQL Editor.
- Nenhum `UPDATE`/`DELETE` em dados de negócio sem medição e autorização.
- Banco único: `production`/`test` são valores de `environment`.
- Toda rotina declara/filtra `environment` (tabelas de catálogo são globais).
- Nenhuma credencial/chave no chat, docs, commit ou histórico de comando.
