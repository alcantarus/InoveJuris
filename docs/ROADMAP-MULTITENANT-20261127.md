# Roadmap Tenant / Multi-tenant — consolidação em 27/11/2026

> **ATUALIZAÇÃO (01/12/2026) — chave ECC:** rotação ES256 concluída e ponte
> HS256 removida. `SUPABASE_JWT_SECRET` não existe mais na Vercel; o JWKS público
> publica apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`
> (`f2a1c7b4…`, `83b7ae9a…` e `c73f6852…` removidas). **Não há mais nada para
> revogar.** **F4b-2c FECHADO em 02/12/2026:** `SUPABASE_JWT_KID` e
> `SUPABASE_JWT_PRIVATE_JWK` têm uma única entrada cobrindo
> `production,preview,development`; Production emitiu `kid=6c2af4e9…`;
> `lib/jwt.ts` não tem fallback. Preview/Development não tiveram login, apenas
> verificação por equivalência de configuração. Detalhes:
> `docs/PLANO-EXECUCAO-ECC-20261128.md`.

> Documento de retomada. **Não é instrução para o SQL Editor.**
> Todo SQL é executado pelo usuário, em arquivo `docs/*.sql`, em uma única
> célula. O agente não executa `UPDATE`/`DELETE` no Supabase.
>
> **Regra permanente:** existe **um único banco**; `production` e `test` são
> valores de `environment`, não databases separados
> (`docs/CONVENCAO-AMBIENTES-BANCO-UNICO.md`).
>
> Atualizado em 27/11/2026 após o fechamento do item
> `get_auth_organization()` e do pedido explícito de commit/publicação.

---

## 1. Estado consolidado

| Frente | Estado em 27/11 |
|---|---|
| Backup pré-tenant | Concluído e validado |
| Limpeza das tabelas com `backup` | Concluída; `backup_logs` preservada |
| 24 conflitos de `environment` | Corrigidos |
| Backfill de `organization_id` | 1.899 registros; zero nulos em `production`/`test` |
| Trigger `trg_fill_organization_id` | Aplicada em 39 tabelas |
| JWT com `environment` + `organization_id` | OK; `lib/organization.ts` resolve por ambiente |
| Proxies cliente/servidor | OK; `organizations` na allowlist corrigiu claim errada |
| `system_settings` | `UNIQUE NULLS NOT DISTINCT (key, environment, organization_id)` |
| RPCs/guards | 7 RPCs protegidas, 5 guard triggers, `item3_concluido=true` |
| Teste 1 | **OK** em `production` e `test` |
| Teste 2 — configurações | **OK** em `production` e `test` |
| Teste 2 — backup | ZIP gerado, mas log/status não gravados; defeito diagnosticado |
| Teste 2 — OAuth | **Adiado em 29/11 por decisão do usuário**: só será tratado junto com a nova rotina de backup (Google Drive); Outlook/Microsoft sem interesse no momento |
| `get_auth_organization()` lendo claim JWT | **Concluído e publicado** (`4ac2595`) |
| RLS restritiva | **Não iniciada** |
| Helpers `_rls_organization_id()` / `_rls_test_shared()` | **Concluídos e validados** (27/11) |
| Braço `test` compartilhado | **Aplicado em 27/11**: 39 policies `P0 tenant teste compartilhado`; `policies.total = 101`; produção inalterada |
| Membership / onboarding por tenant | **Em execução (29/11)**: plano aprovado em `docs/PLANO-EXECUCAO-MEMBERSHIP-20261129.md`; Fase 1 preparada (FORWARD/VERIFY/ROLLBACK), aguardando execução pelo usuário |
| Restore 100% em banco novo | **Pendente** |

---

## 2. Decisões registradas

- Organização de `production`: `eaf29983-1998-40a4-bd07-03ea09b4adfa`
  (`Alcântara Advocacia`, `is_demo=false`).
- Organização de `test`: `cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd`
  (`InoveJuris Demonstração`, `is_demo=true`).
- O claim JWT segue o ambiente: `test` usa a org demo; `production` usa a org
  do usuário. `organization_id` enviada pelo cliente nunca é aceita.
- `contractNumber` não existe em `contracts`; o badge cai no `#id`.
  Correção publicada em `fab1218`.
- **Decisão do usuário em 29/11 sobre OAuth/autenticação:** não há interesse em
  autenticação Outlook/Microsoft agora. O OAuth Google só será implementado
  quando for desenvolvida a nova rotina de backup, para gravar no Google Drive.
  Portanto OAuth **não faz parte do fechamento do multi-tenant** e é
  considerado pendência futura, não bloqueio.
- **Decisão do usuário em 29/11 sobre backup:** a rotina será reformulada para
  gravar em múltiplos destinos — máquina/computador/notebook, celular/tablet,
  dispositivo externo (pendrive/HD/cartão de memória) e nuvem (Google Drive).
  O modelo atual (`/api/backup/generate` gerando ZIP no servidor) será
  reavaliado nesse contexto. A correção parcial local foi mantida no disco.
- Commit/publicação só com pedido explícito. O pedido foi feito e executado
  **apenas para o item 3** (`4ac2595`); nada mais foi publicado.

---

## 3. Item 3 — `get_auth_organization()` lendo o claim JWT

### 3.1 Antes

```text
public.get_auth_organization() era STABLE SECURITY DEFINER e lia
current_setting('custom.organization_id', true). Como nenhum código do app
define esse GUC, a função retornava NULL. A única policy que a chama é
"Isolamento por Organização em users" (SELECT), então só superadmin via
usuários.
```

### 3.2 Depois

- A função passou a delegar a `public._rls_claims() → auth.jwt() →
  request.jwt.claims`. `_rls_claims()` já existia e é a fonte usada por
  `_rls_environment()`, `_rls_is_superadmin()` etc.
- Claim malformada vira `NULL` em vez de lançar exceção dentro de uma policy.
- Assinatura, retorno `uuid`, `STABLE`, `SECURITY DEFINER` e grants preservados.
- Definição original capturada em
  `public._tenant_jwt_org_backup_20261127` para rollback exato.
- Nenhuma policy, view, RPC ou linha de negócio foi alterada.

### 3.3 Arquivos

| Rotina | Arquivo |
|---|---|
| `FORWARD` | `docs/FORWARD-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql` |
| `VERIFY` | `docs/VERIFY-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql` |
| `ROLLBACK` | `docs/ROLLBACK-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql` |
| Alinhamento da policy em `users` | `docs/VERIFY-USERS-POLICY-ALINHAMENTO-20261127.sql` |

O `VERIFY` original falhou com `42P01: relation "tmp_verif_get_auth_org" does
not exist`. Foi reescrito sem tabela temporária: os cenários vêm de CTEs
encadeadas, com GUCs de escopo de transação e `rollback` no fim.

### 3.4 Resultado do `VERIFY`

`situacao = OK`. Todos os campos abaixo vieram `true`:

- `funcao_existe`
- `backup_capturado`
- `usa_claim_jwt`
- `nao_usa_guc_legado`
- `retorna_uuid`
- `security_definer`
- `cenario_producao`
- `cenario_teste`
- `cenario_sem_claim`
- `cenario_claim_invalida`
- `guc_legado_ignorado`

O cenário “sem claim” foi reforçado: o GUC antigo `custom.organization_id` foi
preenchido de propósito com a org de `production`, e a função ainda retornou
`NULL`. Isso prova que a origem legada não é mais usada.

### 3.5 Alinhamento da policy em `users`

| Ambiente | Total | Na org correta | Superadmins | Visíveis pela policy |
|---|---:|---:|---:|---:|
| `production` | 5 | 5 | 2 | 5 |
| `test` | 0 | 0 | 0 | 0 |

- Usuários cruzados: `0`.
- Usuários com org fora do padrão: `0`.
- Tela **Usuários**: `production` carrega 5; `test` carrega vazia; sem
  `400`/`403`.

Interpretação: não existe usuário com `environment = 'test'` no banco, então a
policy não tem linhas para filtrar nesse ambiente. O `VERIFY` provou a leitura
do JWT; os dados provam que não há vazamento cruzado.

---

## 4. Teste 2 — o que ficou registrado

### 4.1 Configurações

Somente leitura, OK em `production` e `test`.

### 4.2 Backup

- Download em `production`: `status=200`, `application/zip`,
  `backup_production_2026-11-27.zip`, `100274` bytes.
- `audit_logs`: 2 registros de `generate` em `production`.
- `backup_logs`: `0` registros.
- `backup_status`: linha de março/2026, com valor salvo como **string JSON**
  (`value ->> 'status'` devolvia `null`).
- Dry-run do upsert no banco (com `rollback`) funcionou: `tipo_valor=object`,
  `status_extraido=SUCCESS`. Logo o banco aceita a gravação; o problema é o
  payload/código da rota.
- Causa provável: `value: JSON.stringify(...)` em coluna `jsonb`;
  `backup_logs.user_id` é `uuid` e o código passava `admin.userId` numérico;
  `insert()` do Supabase JS devolve `{ error }` em vez de lançar, então o
  `try/catch` escondia a falha.
- Correção parcial existe em `app/api/backup/generate/route.ts`, **não
  comitada e não publicada**, mantida a pedido do usuário.

### 4.3 OAuth

- `GET /api/auth/email/url?provider=google` → `500`,
  `Google Client ID not configured`.
- Variáveis necessárias no Vercel (somente se/google): `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`. `OUTLOOK_CLIENT_ID` / `OUTLOOK_CLIENT_SECRET`
  **descartados por decisão do usuário em 29/11**.
- Redirect URI a cadastrar:
  `https://inove-juris.vercel.app/api/auth/email/callback`.
- Não tratar agora: OAuth Google fica acoplado à futura rotina de backup com
  destino Google Drive. Nenhuma credencial foi compartilhada.

---

## 5. Commits e árvore

### 5.1 Publicados

| Commit | Assunto |
|---|---|
| `fab1218` | `fix(contas-a-receber): remove coluna contractNumber inexistente` |
| `dcd66ae` | `docs(handoff): fecha Teste 1 apos reteste do console` |
| `92e564e` | `docs(handoff): corrige referencia de HEAD apos push` |
| `4ac2595` | `feat(tenant): get_auth_organization passa a ler claim JWT` |

`HEAD = origin/main = 4ac2595` após o push.

### 5.2 Mantidos no disco, sem commit

- `app/api/backup/generate/route.ts` — correção parcial do backup.
- `docs/VERIFY-BACKUP-DIAGNOSTICO-20261127.sql`
- `docs/VERIFY-BACKUP-UPSERT-DRYRUN-20261127.sql`
- `docs/VERIFY-CANDIDATO-COLAPSO-NEGATIVO-20261127.sql`
- `docs/VERIFY-TESTE-2-BACKUP-OAUTH-20261127.sql`

Corrigido em 27/11 (passo 2): `docs/FORWARD-ESCOPO-FUNDACAO-20261126.sql` e novo
`docs/VERIFY-FUNDACAO-ON-CONFLICT-20261127.sql`. O `VERIFY` mostrou que a chave
única já está correta, mas os helpers e a linha `tenant_test_scope` **não
existem** — o forward ainda precisa ser executado, com autorização explícita.

`tsconfig.tsbuildinfo`, alterado por um `tsc` local, foi revertido.

---

## 6. Roadmap — do mais fácil ao mais demorado

| # | Passo | Esforço | Risco | Observação |
|---:|---|---:|---|---|
| 1 | Registrar este fechamento no handoff | 10 min | nulo | Documentação. |
| ~~2~~ | Corrigir `FORWARD-ESCOPO-FUNDACAO-20261126.sql` | 15 min | baixo | **Concluído em 27/11**: `on conflict (key, environment, organization_id)` + `organization_id = null`; forward executado pelo usuário; `VERIFY-ESCOPO-FUNDACAO` confirmou helpers, grants e `tenant_test_scope`. Ajustado o baseline de policies de 63 para 62 (1 removida pela limpeza de backups). |
| 3 | Cenário negativo do colapso | 1 h | baixo | SQL do candidato já existe; falta baseline e teste em `test`. |
| ~~4~~ | Revisar/fechar endpoints `exec_sql` (`/api/fix-db`, `/api/diagnose-db`, …) | 2–4 h | **crítico** | **Concluído em 27/11**: rotas removidas em 19/11 (`404` validado), grants conferidos (`anon`/`authenticated`/`public` = 0; só `service_role`), e 10 scripts `.ts` movidos para `docs/legacy/` com aviso. |
| 5 | Chave ECC própria para assinatura do JWT | — | concluído | **Concluído em 01/12**: ES256 com `kid 6c2af4e9…`, ponte HS256 removida, JWKS com uma única chave. Falta confirmar o `kid` nos três ambientes. Ver `docs/PLANO-EXECUCAO-ECC-20261128.md`. |
| ~~6~~ | Helpers `_rls_organization_id()` e `_rls_test_shared()` | 2–4 h | médio | **Concluído em 27/11**: semântica formalizada; bug do cast seguro corrigido e validado; `VERIFY-SEMANTICA-HELPERS-RLS` `OK` às 22:00:23Z. Braço `test` compartilhado (`policies=0`) segue como decisão separada. |
| ~~7~~ | Fechar Teste 2 (backup + OAuth) | — | — | **Reescopado em 29/11**: backup será reformulado para múltiplos destinos (local, móvel, dispositivo externo, Google Drive); OAuth Google só entra com o Google Drive e Outlook está descartado. Fora do caminho crítico do multi-tenant. Correção parcial mantida no disco. |
| 8 | `organization_id` em auditoria, views com `security_invoker`, Storage por tenant | 1–2 dias | médio | `audit_logs` hoje não tem org. |
| 9 | Membership usuário ↔ organização + superadmin/break-glass por tenant | 1–2 dias | médio/alto | **Plano aprovado em 29/11**: `docs/PLANO-EXECUCAO-MEMBERSHIP-20261129.md`. Reaproveita `user_organizations` (já existe); cargo por empresa; homologação com permissões granulares definidas pelo admin; break-glass; LGPD. Fase 1 preparada, aguardando execução no SQL Editor. |
| 10 | Onboarding de nova organização | 1 dia | médio | Depende do passo 9. |
| 11 | Restore 100% em banco novo + desbloqueio do standby | 4–8 h + decisão | alto | Restore ainda pendente. O desbloqueio do standby `c73f6852…` foi resolvido em 28/11 (concluído em 01/12). |
| 12 | RLS restritiva nas ~56 tabelas / 62 policies | 2–4 dias | **alto** | Inventário → modo observação → fatias → regressão nos dois ambientes. |
| 13 | Multi-tenant real para locação | 1–2 semanas | alto | Soma dos anteriores + pen test + portais + config por tenant. |

### Ordem recomendada

`1 + 2` → `6` → `3 + 4` → `5, 8, 9, 10` → `12` → `13`.

A RLS fica por último porque é o ponto que mais pode quebrar o app se feita
às pressas. Antes dela, o passo 4 já remove o atalho que bypassa tudo.

### Marcos de maturidade

| Marco | Nota |
|---|---:|
| Hoje — separar `production`/`test` de um único escritório | 8/10 |
| Hoje — multi-tenant real | 4/10 |
| Nota única hoje | **5/10** |
| Depois dos passos 1–6 | ~7/10 |
| Depois de membership, onboarding, auditoria e Storage por tenant | ~8/10 |
| Depois da RLS restritiva e do restore validado | 9/10 |

Ajuste de premissa: o parecer dizia que a maioria das policies era
`USING (true)`, mas o snapshot pré-tenant registrou **63 policies, 0 com
`true` literal**. O problema provável é RLS desligada em parte das tabelas e
policies amplas por outra via — por isso o inventário do passo 12 não pode ser
pulado.

RLS não protege contra rotas que usam **service role**; elas entram no passo 4,
não no 12.

---

## 7. Arquivos de referência

- `docs/CONVENCAO-AMBIENTES-BANCO-UNICO.md`
- `docs/HANDOFF-TENANT-20261126.md`
- `docs/HANDOFF-NOITE-20261127.md`
- `docs/PARECER-TENANT-INOVEJURIS.md`
- `docs/STATUS-INOVEJURIS.md`
- `docs/PLANO-MELHORIAS-INOVEJURIS.md`
- `docs/FORWARD-ESCOPO-FUNDACAO-20261126.sql` (desatualizado; ver passo 2)
- `docs/FORWARD-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/VERIFY-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/ROLLBACK-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/VERIFY-USERS-POLICY-ALINHAMENTO-20261127.sql`
- `lib/organization.ts`, `lib/jwt.ts`, `lib/supabase.ts`,
  `lib/supabase-server.ts`, `lib/server-auth.ts`

---

## 8. Restrições operacionais

- Nenhum SQL é executado pelo agente; o usuário roda no SQL Editor e cola o
  resultado.
- Nenhum `UPDATE`/`DELETE` em dados de negócio sem autorização explícita e
  medição prévia.
- Rotina somente leitura termina em `rollback`; mudança estrutural exige
  `forward` / `verify` / `rollback`.
- Toda rotina declara, filtra e traz `environment`.
- Nenhuma credencial no chat; senha apenas no terminal.
- Não colar conteúdo de dumps nem linhas completas de prévias.
- Não atualizar Supabase CLI de `2.75.0` para `v3.4.0`.
- Não comitar/publicar sem pedido explícito.
