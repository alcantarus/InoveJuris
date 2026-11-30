# Handoff — consolidação de 27/11/2026

> **ATUALIZAÇÃO (01/12/2026) — chave ECC:** rotação ES256 concluída e ponte
> HS256 removida. `SUPABASE_JWT_SECRET` não existe mais na Vercel; o JWKS público
> publica apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`
> (`f2a1c7b4…`, `83b7ae9a…` e `c73f6852…` removidas). **Não há mais nada para
> revogar.** **F4b-2c segue pendente.** Falta confirmar o `kid` do token em
> Production/Preview/Development (sem fallback no JWKS). Detalhes:
> `docs/PLANO-EXECUCAO-ECC-20261128.md`.

> **Regra permanente:** existe **um único banco**; `production` e `test` são
> valores de `environment`, não databases separados
> (`docs/CONVENCAO-AMBIENTES-BANCO-UNICO.md`).
> Nenhum SQL foi executado pelo agente — você rodou tudo no SQL Editor e colou
> os resultados.
> **Atualizado em 27/11 após o reteste do console, do fechamento parcial do
> Teste 2 e do item `get_auth_organization()`. Commit `4ac2595` pushed
> (`HEAD = origin/main`). Consolidação completa em
> `docs/ROADMAP-MULTITENANT-20261127.md`.**

---

## 1. Estado geral (fechado em 27/11)

- **Teste 1 = OK (reteste final)**: claim ✅ em `production` e `test`,
  `dados_isolados` ✅, `erro_console` ✅ (sem 400), `permissions` ✅
  (catálogo global).
- **Teste 2 — parcial**: configurações ✅ nos dois ambientes; backup gerou ZIP
  mas não gravou log/status; OAuth bloqueado por variáveis ausentes no Vercel.
  Detalhes em `docs/ROADMAP-MULTITENANT-20261127.md`.
- **`get_auth_organization()` lendo claim JWT — concluído e publicado**
  (`4ac2595`); `VERIFY` `OK`, policy de `users` alinhada nos dois ambientes.
- **Árvore de parcelas** aplicada só para parcelas novas (sem backfill).
- **KPI `A Receber`** corrigido no front e no banco; 15 contratos ajustados.
- **Estorno / desdobramento**: regra unificada (A) aplicada e testada com sucesso.
- **UI**: modais responsivos no iPhone, status de parcela no feminino e
  digitação sem re-render da página (estorno e recebimento isolados).

Último commit publicado: `4ac2595` — `feat(tenant): get_auth_organization passa
a ler claim JWT`. **Não houve mudança de código da aplicação nesse commit**,
apenas SQLs em `docs/`; o efeito funcional já estava no banco.
Alias `https://inove-juris.vercel.app`. `HEAD = origin/main = 4ac2595`.
A árvore **não está limpa**: restam, por decisão explícita, a correção parcial
de backup e 4 SQLs de diagnóstico/Teste 2 (ver roadmap, seção 5.2).

---

## 2. Commits e deploys de 27/11 (todos pushed)

| Commit | Assunto | Deploy |
|---|---|---|
| `c6e2fe3` | árvore de parcelas | `dpl_96YurBhHU6AErsCE5Jw8Y6KavLsG` |
| `05f7dad` | `permissions` como catálogo global | `dpl_A8MNTHZwwa7skQWB8gMEKXNWGYoP` |
| `6883407` | estorno com colapso (front + planos/SQLs) | `dpl_516TMnzqkBWVkHkD9ShM4kkFtLaj` |
| `bac0d28` | KPI + constraint `Reabsorvida` | `dpl_BJ9XhWb4owVjD1V1hYHTNqt245EF` |
| `e1ca251` | KPI por valor do contrato + scripts globais | `dpl_BpaSyPGzoWND18qBRxHUq5bSvX8P` |
| `b897439` | coluna A Receber da listagem calculada | `dpl_5XeyWTA2XUYKHwTcjaFkn2Z3xdQb` |
| `6090ef3` | modais responsivos no mobile | `dpl_4GfUL34qa2yc7enYEztim73XrTEF` |
| `199c435` | status de parcelas no feminino | `dpl_DeETqEBQ1RCMYasrmZLd33XWKedL` |
| `d322f17` | regra unificada do colapso | `dpl_ECu7JVninbq9qghXjTwBgPC48499` |
| `bb14550` | performance do modal de estorno | `dpl_dsGuJPCZs7BsgForDn7yDKbt7duk` |
| `f9e95ed` | performance do modal de recebimento | `dpl_F1xX1jSZ7ZQGUHkn7hhuPJjA7Cdb` |
| `fab1218` | remove `contractNumber` inexistente + versiona SQLs/handoffs | Vercel `success` |
| `dcd66ae` | `docs(handoff): fecha Teste 1 apos reteste do console` | pushed |
| `92e564e` | `docs(handoff): corrige referencia de HEAD apos push` | pushed |
| `4ac2595` | `feat(tenant): get_auth_organization passa a ler claim JWT` | pushed; `HEAD = origin/main` |

---

## 3. O que você aplicou no banco (SQL Editor)

| Aplicação | Resultado colado |
|---|---|
| `FORWARD-ARVORE-PARCELAS` | `colunas=2`, `vinculadas=0`, `backup=1` |
| `VERIFY-ARVORE-PARCELAS` | todas `OK`, `resumo=PASS` |
| `FORWARD-ESTORNO-COLAPSO` | RPC v1 criada, `OK` |
| `FORWARD-CHECK-REABSORVIDA-20261127` | `aceita_reabsorvida=1`; depois `3` linhas reabsorvidas |
| `VERIFY-RECEIVABLE` (antes) | contrato 138: `gravado=14000`, `esperado=12500` |
| `FORWARD-RECEIVABLE` (gatilho v5) | `gatilho_v5=1`, `backup=1` |
| `FORWARD-DADOS-RECEIVABLE` | `contratos_ajustados=15`, `divergentes_apos=0` |
| `FORWARD-REGRA-A-ESTORNO-COLAPSO` | `regra_a_ativa=1`, `backup=1` |
| `VERIFY-REGRA-A` | `regra_a_ativa=1`, `backup_v1=1`, `reabsorvidas=4`, **OK** |

Gatilho v5: `amountReceivable = GREATEST(contractValue − SUM(amountPaid), 0)`.
Backup dos valores anteriores em `public.backup_dados_receivable_20261127`.

---

## 4. KPI `A Receber` — causa e correção final

O gatilho antigo somava `amount − amountPaid` das parcelas em aberto. Em cadeias
legadas sem vínculo, a original estornada reabre 3.000 enquanto a residual
quitada de 1.500 permanece — dívida duplicada (14.000 em vez de 12.500).

Correções:

- front: `A Receber` (KPI, tabela, mobile, CSV e ordenação) =
  `valor do contrato − recebido`;
- banco: gatilho v5 + 15 contratos ajustados.

**Estado final conferido na tela (contrato 138):**

- Recebido: **4.500,00** (3.000 da parcela 5 + 1.500 da residual 6);
- A receber: **10.500,00** (15.000 − 4.500);
- Total de parcelas: **6** (a reabsorvida fica oculta).

---

## 5. Estorno × desfazer desdobramento — concluído

| Situação | Operação | Resultado |
|---|---|---|
| folha com `Pago > 0` (ex.: 2.1.1.1 recebeu 500) | **Estornar** | devolve o dinheiro; folha vira devedora |
| mãe com filha e nenhum pago na subárvore | **Desfazer desdobramento** | estorna o pago da mãe; filha vira `Reabsorvida` e some; mãe volta ao valor cheio |

A **regra B** (exigir folha `Estornado`) foi substituída pela **regra A
unificada**: basta que **nenhum descendente ativo tenha `Pago > 0`**. Folha
`Aberto` ou `Estornado`, ambas com `Pago = 0`, são elegíveis. A regra B era um
subconjunto da A.

Teste final executado por você:

- pagou e estornou a `2.1`;
- clicou em **Desfazer desdobramento** na `2`;
- a `2.1` desapareceu (4ª linha `Reabsorvida`);
- a `2` voltou a `Pago = 0` / `A Receber = 3.000`, status **Estornada**.

Arquivos: `FORWARD/VERIFY/ROLLBACK-REGRA-A-ESTORNO-COLAPSO-20261127.sql`.

---

## 6. Ajustes de UI

- **Responsividade:** `Modal.tsx` agora limita a largura no mobile; `max-w-*`
  do chamador só vale a partir de `sm`. Corrigiu modal de Usuários e de Novo
  Lançamento Financeiro (Data e Valor empilhados no iPhone).
- **Feminino:** `formatInstallmentStatus` em `lib/utils.ts` mostra Aberta,
  Parcial, Quitada, Cancelada, Prorrogada, Atrasada, Estornada, Reabsorvida.
  Valores gravados no banco continuam os canônicos.
- **Performance:** `ReverseInstallmentModal` e `ReceiveInstallmentModal`
  mantêm estado local (memoizados). Digitar não re-renderiza a página de
  contratos/parcelas. O pré-preenchimento do recebimento em lote foi preservado
  via `lastPayment`.

---

## 7. Reteste do console — 400 em `contracts`

O reteste encontrou `GET .../rest/v1/contracts?select=...contractNumber...`
com status `400`, porque `contracts` não tem a coluna `contractNumber`
(o schema usa `processNumber`). O badge `ContractNumberBadge` já fazia fallback
para `#id`.

Correção aplicada e publicada em `app/contas-a-receber/page.tsx`: `select`
reduzido a `id, isProBono, isFinanced, installmentsCount`.

Resultado final medido no navegador:

| Ambiente | `environment` | `organizacao_no_token` | `contracts` | `/api/auth/session` |
|---|---|---|---|---|
| produção | production | production | 200 | 200 |
| teste | test | test | 200 | 200 |

Mensagens `[Violation] Forced reflow`, `requestAnimationFrame`, aviso de chart
e `A listener indicated an asynchronous response...` (mensageria de extensão do
Chrome) são ruído: não há `chrome.runtime.onMessage`/`sendResponse` no repo.

---

## 8. Pendências

1. **Teste 2 — parcial**: configurações OK; backup com log/status não gravados;
   OAuth bloqueado por `GOOGLE_CLIENT_ID`/`OUTLOOK_CLIENT_ID` no Vercel.
   **Atualização 29/11:** usuário descartou Outlook/Microsoft e adiou o OAuth
   Google para quando implementar a nova rotina de backup (destinos: local,
   móvel, dispositivo externo e Google Drive). OAuth sai do caminho crítico.
2. Rodar o cenário negativo do colapso: folha com `Pago > 0` deve bloquear.
3. Corrigir `FORWARD-ESCOPO-FUNDACAO-20261126.sql` (`on conflict` desatualizado).
4. Helpers `_rls_organization_id()` / `_rls_test_shared()` e RLS restritiva.
5. Roadmap completo, do mais fácil ao mais demorado:
   `docs/ROADMAP-MULTITENANT-20261127.md`.
6. Nenhuma pendência funcional na árvore, no KPI, nos modais ou no console.

---

## 9. Arquivos importantes

- `docs/PLANO-ARVORE-PARCELAS-20261126.md`
- `docs/PLANO-ESTORNO-COLAPSO-ARVORE-20261126.md` (+ adendo da regra unificada)
- `docs/PLANO-CORRECAO-RECEIVABLE-CONTRATO-20261127.md`
- `docs/FORWARD-CHECK-REABSORVIDA-20261127.sql`
- `docs/FORWARD-RECEIVABLE-CONTRATO-20261127.sql`
- `docs/FORWARD-DADOS-RECEIVABLE-20261127.sql`
- `docs/VERIFY-RECEIVABLE-CONTRATO-20261127.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-REGRA-A-ESTORNO-COLAPSO-20261127.sql`
- `docs/ROADMAP-MULTITENANT-20261127.md`
- `docs/FORWARD-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/VERIFY-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/ROLLBACK-GET-AUTH-ORGANIZATION-JWT-CLAIM-20261127.sql`
- `docs/VERIFY-USERS-POLICY-ALINHAMENTO-20261127.sql`
- `components/contas-a-receber/ReverseInstallmentModal.tsx`
- `components/contas-a-receber/ReceiveInstallmentModal.tsx`
- `components/cashflow/NewTransactionModal.tsx`
- `components/Modal.tsx`
- `lib/utils.ts`

---

## 10. Restrições lembradas

- Nenhum SQL executado pelo agente; você roda no SQL Editor e cola o resultado.
- Nenhum `UPDATE`/`DELETE` em dados de negócio sem autorização explícita e medição prévia.
- Nenhuma credencial/chave no chat.
- Sem dumps ou linhas completas de prévia.
- Não atualizar Supabase CLI de `2.75.0` para `v3.4.0`.
- Não comitar/publicar sem pedido explícito.
- Toda rotina declara/filtra/traz `environment`.

---

## 11. Saída às 22:14Z — estado para a próxima sessão

### 11.1 Banco aplicado no fechamento

- `FORWARD-ESCOPO-FUNDACAO` corrigido e **executado**: helpers com grants e
  `tenant_test_scope` gravado. `VERIFY-ESCOPO-FUNDACAO` fechou sem divergência;
  baseline de policies ajustado de 63 para 62.
- `VERIFY-EXEC-SQL-GRANTS`: `anon`/`authenticated`/`public` = 0; `service_role`
  = 1 (informativo). Passo 4 concluído.
- `FORWARD-HELPER-ORG-ID-CAST-SEGURO` executado e verificado (`21:55:11Z`):
  claim inválida agora retorna `NULL`, sem `22P02`.
- `VERIFY-SEMANTICA-HELPERS-RLS` **OK** (`22:00:23Z`): semântica formalizada.
- `FORWARD-ESCOPO-RLS-TESTE` executado: **39 policies**
  `P0 tenant teste compartilhado` (28 `ALL` + 11 `SELECT`), `policies.total`
  de 62 para **101**, produção inalterada, 0 linhas alteradas. `VERIFY` OK
  às `22:08:08Z`.

### 11.2 Passo 5 — chave ECC/ES256 — **adiado em 27/11, concluído em 01/12**

Não foi executado nada. Situação:

- Vercel (somente nomes, sem valores): `SUPABASE_JWT_SECRET` presente em
  Production/Preview/Development; `SUPABASE_JWT_ROLE` só em Production;
  `SUPABASE_JWT_PRIVATE_JWK` e `SUPABASE_JWT_KID` **ausentes**.
- Supabase: Current ES256 `kid 83b7ae9a…`, privada não exportável; standby
  `c73f6852-eeca-455d-9549-647afae7e493` bloqueia importação.
- `lib/jwt.ts` já prefere ES256 quando a JWK existe; **não precisa mudar código**.

Sequência: destravar standby → gerar JWK localmente → importar/promover no
Supabase → **só depois** configurar Vercel → validar → após ~24 h remover a
ponte HS256. Ordem crítica: sem token, as telas ficam vazias/403 (Bloco 3).

Esforço: **1–1,5 h ativos**; decorrido mínimo ~1 dia por causa da estabilização
de 24 h; se precisar de Supabase Support para destravar a standby, 1–3 dias úteis.
Plano canônico: `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`.

### 11.3 Storage — 500 transitório

Requisição em `/clientes`:

```
GET /api/storage/signed-url?bucket=marketing&path=templates/0.23123174249657397.png&redirect=1
→ 500 em 7763 ms
```

Log do Vercel (deploy `dpl_2wQ6pKMSRMtMbBH9ywUgZg26SBim`):

```
[storage/signed-url] Error: The connection to the database timed out
```

Causa: timeout na validação de sessão (`app_validate_session` via
`service_role`), **antes** de gerar a URL assinada. Não é 403/400/503, e como
`service_role`/`SECURITY DEFINER` bypassam RLS, **não foi causado pelas 39
policies novas**. Provável falha transitória de conexão do Supabase.

Nenhuma mudança de código. **Resolvido em 28/11**: o usuário repetiu a
requisição e obteve **302 → imagem aberta normalmente**. Foi timeout
transitório de conexão; não há pendência nem mudança de código. (URLs assinadas
são temporárias e não devem ser coladas em documentos/chat.)

### 11.4 Git — nada comitado nesta etapa

- `HEAD = origin/main = 4ac2595`; não houve commit nem publicação no fechamento.
- `git mv` já está no índice: 12 scripts movidos para `docs/legacy/` com README.
- Modificados: `app/api/backup/generate/route.ts` (correção parcial mantida),
  `docs/FORWARD-ESCOPO-FUNDACAO-20261126.sql`,
  `docs/VERIFY-ESCOPO-FUNDACAO-20261126.sql`, `HANDOFF-TENANT`, `HANDOFF-NOITE`.
- Novos: `ROADMAP-MULTITENANT`, `SEMANTICA-HELPERS-RLS`,
  `FORWARD/VERIFY/ROLLBACK-HELPER-ORG-ID-CAST-SEGURO`,
  `VERIFY-EXEC-SQL-GRANTS`, `VERIFY-FUNDACAO-ON-CONFLICT`,
  `VERIFY-SEMANTICA-HELPERS-RLS`, `VERIFY-TENANT-TEST-SCOPE-ESTADO`,
  verifies de backup/Teste 2, `docs/legacy/README.md`.

### 11.5 Ordem sugerida de retomada

1. ~~Repetir o GET de signed-url e confirmar se o 500 foi transitório~~ — **feito em 28/11**: 302, imagem aberta.
2. ~~Passo 5 (ECC), se o usuário autorizar.~~ **Concluído em 01/12.**
3. Passos 8/9 (auditoria com org, Storage por tenant, membership/onboarding).
4. Passo 12 (RLS restritiva) — agora com braço `test` compartilhado já aplicado.
5. Fechar Teste 2 (backup/OAuth) quando o usuário decidir.
6. Comitar/publicar documentação **somente com pedido explícito**.

---

## 12. Fechamento da divergência A Receber e deploy final (27/11)

O usuário constatou divergência entre os KPIs de **Contratos** e
**Contas a Receber**:

- Contratos: **R$ 334.601,00**
- Contas a Receber: **R$ 320.655,80**
- `Total Recebido` batia nas duas telas: **R$ 154.837,65**

`docs/VERIFY-DIVERGENCIA-A-RECEBER-20261127.sql` (somente leitura) mostrou que
**não havia divergência de dado**: em todas as linhas `gravado = calculado` e
`diferenca = 0.00`. A causa era de critério:

- Contratos somava `amountReceivable` de todos os não-cancelados, **incluindo
  os contratos `Quitado`**;
- Contas a Receber excluía `Cancelado` **e** `Quitado`.

A diferença de **R$ 13.945,20** era exatamente o saldo gravado nos contratos
`Quitado`/Pro Bono de `production` (a linha `por status → Quitado` fechou
13.945,20, e `pro bono` também 13.945,20).

**Decisão do usuário:** excluir `Quitado` das duas telas.

Correção aplicada em `app/contratos/page.tsx` (`totals.receivable` agora ignora
`cancelado` e `quitado`). Validação: `tsc` OK, `eslint` OK,
`tsconfig.tsbuildinfo` restaurado.

Commit e deploy:

- **Commit:** `ca3b08c` — `fix(contratos): exclui quitados do KPI A Receber`
- **Push:** `4ac2595..ca3b08c` → `origin/main`
- **Deploy:** `dpl_FMyAeGN5vP2gTjVf6NroetRTnrcW` — **Ready** (build 1m23s),
  alias `https://inove-juris.vercel.app`
- O commit também incluiu as **12 renomeações `git mv` para `docs/legacy/`**
  que já estavam no índice — estavam autorizadas e agora foram versionadas.

Resultado final: **Contratos A Receber = R$ 320.655,80**, igual a Contas a
Receber. Nenhum dado de negócio foi alterado; os 13.945,20 seguem gravados nos
contratos, apenas não entram mais no KPI.

A coluna “A Receber” da tabela de Contratos continua mostrando o valor gravado
por linha — só o KPI foi alinhado. Se quiser, alinhar também a coluna (mostrar
`—`/`0` para `Quitado`).

### Estado do Git após o deploy

- `HEAD = origin/main = ca3b08c`.
- Ainda **não comitados** (por decisão de documentação):
  `app/api/backup/generate/route.ts`, `docs/FORWARD-ESCOPO-FUNDACAO`,
  `docs/VERIFY-ESCOPO-FUNDACAO`, `HANDOFF-TENANT`, `HANDOFF-NOITE`,
  `ROADMAP-MULTITENANT`, `SEMANTICA-HELPERS-RLS`, novos
  `FORWARD/VERIFY/ROLLBACK` de helpers e cast,
  `VERIFY-DIVERGENCIA-A-RECEBER`, verifies de backup/Teste 2,
  `docs/legacy/README.md`.
- Nada mais foi publicado depois de `dpl_FMyAeGN5vP2gTjVf6NroetRTnrcW`.

### Retomada atualizada

1. ~~Conferir na tela que Contratos agora mostra **320.655,80**~~ — **conferido pelo usuário em 28/11**.
2. ~~Repetir o GET de signed-url e confirmar se o `500` foi transitório~~ — **feito em 28/11**: 302, imagem aberta.
3. ~~Passo 5 (ECC) — adiado.~~ **Concluído em 01/12** (`docs/PLANO-EXECUCAO-ECC-20261128.md`).
4. Passos 8/9 e 12 (auditoria/Storage/membership/RLS restritiva).
   - `docs/VERIFY-PASSO-8-ESTADO-20261128.sql` preparado em 28/11 (somente
     leitura): mede `audit_logs`, buckets/objetos/policies de Storage e views
     `security_invoker`. Rodado em 28/11: `audit_logs` sem org (704 linhas),
     0 buckets públicos, 38 objetos sem prefixo de tenant, 28 sem referência;
     o contador de views estava errado no `VERIFY` (procurava `=true`;
     corrigido para `=on`). Usuário confirmou em 28/11 que `confissao-de-divida`
     é de `test` e `teste01`/`contrato` são de `production`: `templates` não
     pode usar fallback cego. `FORWARD-STORAGE-TENANT-PREFIXO` ajustado:
     órfãos de `marketing`/`client_documents` vão para produção; órfãos de
     `templates` abortam até mapeamento explícito. Diagnóstico focado mostrou
     5 objetos em `templates`: `teste01`, `confissao-de-divida` (test) e
     `Contrato` com modelo; `clients.docx` e `clients1.docx` órfãos. Usuário
     autorizou excluir **somente esses dois**. O `DELETE` por SQL falhou com
     `42501` por `storage.protect_delete()`; o usuário decidiu **não fazer
     download nem backup** e seguir pela Storage API. Caminho rápido em
     `docs/GUIA-EXCLUSAO-ORFAOS-STORAGE-20261128.md`; verificação em
     `VERIFY-ORFAOS-STORAGE-20261128.sql`. `FORWARD/ROLLBACK-DELETE...`
     marcados como obsoletos. **Exclusão executada em 28/11 pela Storage API**:
     ambos retornaram `200` com `removed: true`. `VERIFY-ORFAOS-STORAGE`
     fechou: `orfaos_restantes = 0`, `objetos_templates = 3`, **OK**.
     `VERIFY-STORAGE-TENANT-MAPEAMENTO` reescrito para resposta única e rodado
     às 19:08:59Z: `templates_sem_referencia = 0`, `outros_sem_referencia = 27`,
     `buckets_publicos = 0`, **`situacao_forward = OK PARA FORWARD`**.
     Código publicado em `f7a218e` / `dpl_DdHX8Krg3WVorn3J74teSkXSqmfm`.
     `FORWARD-STORAGE-TENANT-PREFIXO` executado em 28/11:
     `objetos_sem_prefixo = 0`, `backup_objetos = 36`, `buckets_publicos = 0`.
     `VERIFY-STORAGE-TENANT-PREFIXO-RESUMO` fechou: 5 linhas com
     `divergente = 0` e `situacao = OK` (`objetos 36`, `client_documents 0`,
     `document_templates 3`, `birthday_templates 6`, `buckets 3`). Falta apenas
     a validação funcional das telas.
     - Decisão do usuário em 28/11: **excluir as 704 linhas** em vez de backfill.
       Preparados `FORWARD/VERIFY/ROLLBACK-AUDIT-ORG-20261128.sql`, com backup
       integral, gate de 704 e trigger preenchendo a org nas novas auditorias.
       **Executado pelo usuário em 28/11**: `linhas_restantes = 0`,
       `linhas_no_backup = 704`, `coluna_org = 1`, `trigger_org = 1`.
       `VERIFY-AUDIT-ORG` fechou: `linhas_atuais = 0`, `backup_linhas = 704`,
       `sem_org = 0`, **situacao = OK**. Auditoria agora começa vazia e toda
       linha nova recebe `organization_id` pelo trigger. Rollback disponível.
5. Comitar a documentação pendente somente com pedido explícito.
