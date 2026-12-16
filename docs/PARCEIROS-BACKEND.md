# Parceiros — backend (F0–F6)

Implementação local em `repo/` (espelho). Nada foi gravado no PC nem no
Supabase: os SQLs são executados pelo Al, no fluxo do projeto
(VERIFY → FORWARD → VERIFY, backup prévio do banco).

## Ordem de execução dos SQLs

| Ordem | Arquivo | Observação |
|---|---|---|
| 1 | `SQL-PARCEIROS-F0-VERIFY/FORWARD/VERIFY` | Fecha leitura de vínculos (org+RLS+view). |
| 2 | `SQL-PARCEIROS-F1-VERIFY` | **Antes** do FORWARD: resolver duplicados de documento (D7) e conferir NOT NULL de `clients`. |
| 3 | `SQL-PARCEIROS-F1-FORWARD/VERIFY` | Papéis, documento único, indicadores, fornecedor, RPCs lista/busca. |
| 4 | `SQL-PARCEIROS-F2-*` | Capacidade derivada. |
| 5 | `SQL-PARCEIROS-F3-*` | Vínculos sem DELETE (diff). |
| 6 | `SQL-PARCEIROS-F4-*` | Guarda compartilhada + dispensa. |
| 7 | `SQL-PARCEIROS-F5-*` | Alertas 16/18 (depende da coluna da F2 na função do banco). |
| 8 | `SQL-PARCEIROS-F6-*` | `clients.minor.read` sem concessão; conceder manualmente depois (D4). |

Cada FORWARD aborta se reaplicado (marcador em
`_parceiros_backup_20261216`) e salva definições vivas substituídas.
ROLLBACKs correspondentes restauram a partir desse backup.

## Compatibilidade pré/pós-SQL (código)

- **Pré-SQL**: `lib/clients.ts` e `GET /api/parceiros` degradam — todos são
  tratados como `cliente` (`rolesKnown=false`), ninguém some de lista,
  picker ou aniversário. Escrita que depende de tabela nova (papel ≠
  cliente, fornecedor, dispensa, contas a pagar) retorna **409 explícito**
  pedindo o SQL, nunca finge sucesso.
- **Pós-F0**: view de responsáveis expõe `organization_id` +
  `security_invoker`; `lib/client-guardians.ts` filtra por organização com
  fallback pré-F0.
- **Pós-F1**: filtros de papel valem nos pickers de contrato/processo,
  aniversários (lib, cron e relatório), busca global rotulada, lista
  principal via RPC com `p_roles` (default `['cliente']`) e organização
  obrigatória (fail-closed sem claim).
- **Indicadores**: `indicators` não é apagada; `contracts.indicator_id`,
  `commission_payments`, RPC de pagamento, views de saldo e portal por
  token intactos. `indicators.client_id` liga à pessoa; indicador novo
  pelo módulo cria pessoa+papel+linha legada. Conflitos em
  `partner_migration_conflicts` para revisão humana.
- **Fornecedor/contas a pagar**: `partner_supplier_profiles` +
  `partner_payables`. O lançamento no fluxo de caixa continua do módulo
  financeiro, que grava o id em `partner_payables.financial_transaction_id`
  (sem FK: tipo de `financial_transactions.id` não confirmado no repo).
- **F6**: `clients.minor.read` só é exigida depois que o slug existe;
  antes disso nada que hoje funciona é bloqueado. Retenção em
  `partner_retention_config`, prazos `null` = não expurgar (D4 pendente).

## Contrato para o frontend Parceiros

- `GET /api/parceiros?roles=cliente,responsavel,indicador,fornecedor&search=&limit=&offset=`
  → `{ success, data[], total, rolesKnown, minorRedacted }`; cada item traz
  `roles[]`, `capacity { band, age, isMinor, representation, warnings }`.
- `POST /api/parceiros { name, document, type, email, phone, birthDate, roles[], indicator?, supplier? }`
  → 201, ou 200 com `reused=true` se o documento já existia (dedupe).
- `GET /api/parceiros/:id` (menor exige `clients.minor.read` pós-F6).
- `POST /api/parceiros/:id/roles { role }` · `DELETE` idem (encerra, D6).
- `POST /api/parceiros/responsavel-rapido { name, document(CPF), birthDate, email?, phone? }`
  → pessoa só com papel `responsavel`, dedupe por CPF, validação D2.
- `PUT /api/parceiros/:id/fornecedor` · `POST /api/parceiros/contas-a-pagar`.
- `GET /api/parceiros/alertas` · `GET/POST /api/parceiros/guarda`.
- Cliente: `lib/clients.ts` (`listPeople`, `listClientsOnly`, `countClients`,
  `searchPeople`, `getPerson`, `grantClientRole`, `endClientRole`).
- Menu **Parceiros** (D8) é do frontend; busca global já linka
  `/parceiros/:id` pós-F1 e rotula o papel.

## Contrato para Documentos (outro agente)

- Capacidade: `deriveCapacity` de `lib/parceiros/capacity.ts` (não toquei
  `lib/documents/*`). Bandas impúbere/púbere/emancipado/curatelado +
  `requiresGuardian` + avisos de divergência.
- Guarda compartilhada (D5): `evaluateSharedCustody` de
  `lib/parceiros/custody.ts`, ou `GET /api/parceiros/guarda?client_id=&scope=procuracao`,
  ou SQL `parceiros_shared_custody_check`. `blocked=true` = pendência
  daquele cliente na matriz do lote.
- Histórico: vínculos encerrados têm `valid_until` + `end_reason` +
  `proof_document_id` (view `v_client_guardians` expõe); documento com
  data passada usa o responsável vigente na data.

## Inventário de 41 pontos — disposição

Aplicados aqui: #3 stats, #6 clientes-v2, #7 GuardianPicker (busca no
servidor), #8 view/org, #10 picker processos, #12 picker contratos,
#24 DashboardExtraCards, #25 lib/birthdays, #26 check-birthdays,
#27 relatório aniversários, #34 busca global rotulada, #36 backup
(tabelas novas), #39 lead→cliente concede papel.
Sem filtro por desenho (controle na origem): #11, #13–#18, #28–#33,
#35, #37, #38, #41 — joins/lookup por id de contrato/processo já criado.
Do frontend Parceiros/Documentos: #1, #2, #4, #5, #9, #19–#23, #40
(clientes/documentos/dashboard). RPCs #1/#34 ganharam papel+org no SQL F1.

## Pendências honestas

- SQLs não executados (sem acesso ao banco): sintaxe revisada à mão;
  definições vivas podem divergir do repo (ex.: `contracts.client_id` ×
  `"clientId"`, NOT NULL de `clients`, tipo de `birthDate`) — os VERIFY
  conferem antes.
- D4 (quem recebe `clients.minor.read`, prazos de retenção) e D7 (quem
  aprova mesclagem) seguem para o Al definir.
- Sem cron de alertas (F5 calcula na leitura); agendar é passo posterior.
- Reclassificação do legado (D3) é manual pelo relatório do VERIFY F1.
