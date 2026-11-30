# Runbook — Fase 3 (aplicação do CRUD na homologação)

**Data:** 01/12/2026
**Escopo:** homologação (organização `is_demo = true`). **Produção não muda.**
**Regra:** todo SQL é executado pelo usuário no SQL Editor do Supabase.
Nenhum script abaixo foi executado pelo agente.

## Antes de começar

1. Faça o deploy do código junto com a execução (a UI nova espera
   `app_my_permissions`; sem a função, ela cai no fallback legado e nada quebra).
   A ordem inversa também é segura: o código publicado antes do SQL continua nas
   flags e ativa o CRUD sozinho quando `app_my_permissions` passar a existir.
2. Tenha em mãos um login **de homologação** (não superadmin) que tenha pelo
   menos `p1` e `p2` marcados.
3. O código não altera dados. Se o SQL falhar no meio, use o rollback do passo
   correspondente.

## Ordem de execução

### Passo 1 — Medição (somente leitura)

Arquivo: `docs/VERIFY-FASE3-MEDICAO-20261201.sql`

O que observar:

- **Seção 2** (`flag_sem_mapa`): deve vir **vazia**. Se aparecer uma flag, ela
  não tem equivalente CRUD. Não bloqueia esta fase (produção não muda), mas
  precisa ser resolvida antes da Fase 3D.
- **Seção 3b**: `faltando` e `sobressalente` são apenas números de partida — o
  backfill zera os dois.
- **Seção 5**: lista as policies que usam o helper. A Fase 3 **não** as altera.

Gate: `medicao = OK`.

### Passo 2 — Helpers

Arquivo: `docs/FORWARD-FASE3-HELPERS-20261201.sql`

Cria 6 funções. Nada visível muda. Esperado: `COMMIT`.

### Passo 3 — Backfill da homologação

Arquivo: `docs/FORWARD-FASE3-BACKFILL-DEMO-20261201.sql`

Para cada membro ativo da demo: apaga os overrides da demo e regrava
`allow = aliases das chaves pN concedidas`, `deny = o que o perfil concede e
não está nas chaves`. Guarda cópia integral em
`public.backup_fase3_overrides_20261201`.

Esperado: `COMMIT`.

### Passo 4 — Helper de RLS

Arquivo: `docs/FORWARD-FASE3-RLS-DEMO-20261201.sql`

Troca **somente** o corpo de `_rls_demo_allowed`. As ~40 policies continuam
chamando `('p2')`, `('p3')` etc. Aborta se alguma tabela de permissão tiver
`FORCE ROW LEVEL SECURITY` (proteção contra recursão).

Esperado: `COMMIT` + `NOTIFY`.

### Passo 5 — Verificação

Arquivo: `docs/VERIFY-FASE3-20261201.sql`

Esperado:

| Consulta | Resultado |
|---|---|
| 1 | todas as colunas `true` / `cliente_nao_le_outros = true` |
| 2 | `overrides_backfill > 0`, `rls_backup = 1`, `ovr_backup >= 0` |
| 3 | todas as linhas com `confere = true` (superadmins não entram) |
| 3b | `membros_divergentes = 0`; `superadmins_excluidos` é informativo |
| 4 | `policies_com_helper` igual ao valor anterior (a seção 5 da medição) |
| 5 | `backfill_fora_da_demo = 0` |
| 6 | `helper_usa_crud = true` |
| 8 | **`situacao = OK`** |

**Superadmins:** ficam fora da equivalência por projeto. `user_permissions_for`
devolve todas as permissões para superadmin e `_rls_demo_allowed` também os
libera antes de checar chave (`_rls_is_superadmin`). No estado atual são 2
(`admin@admin.com` e Anderson), por isso a seção 3b mostra
`superadmins_excluidos = 2`. Se aparecer mais um superadmin na demo, ele também
será excluído — confira o número antes de considerar a fase fechada.

## Validação funcional (depois do deploy)

1. Entrar na homologação com o usuário de teste.
2. O menu deve mostrar **exatamente** os módulos das chaves `pN` marcadas,
   mesmo que a flag global esteja desligada. (Era este o bug.)
3. Abrir `/organizacao` → aba **Acesso** → desmarcar `p2` → **Salvar acesso** →
   recarregar: os itens de `p2` somem do menu (antes, desmarcar não removia).
4. Marcar `p2` de novo e salvar: itens voltam.
5. Na aba **Acesso**, conceder `clients.update` sem `clients.delete`: o menu e
   as rotas respeitam; no RLS da demo a escrita de clientes ainda usa `p5`
   (ver “Limites”).

## Rollback

Ordem inversa (cada arquivo é independente):

1. `docs/ROLLBACK-FASE3-RLS-DEMO-20261201.sql` — restaura `_rls_demo_allowed`
   a partir de `backup_fase3_rls_20261201`.
2. `docs/ROLLBACK-FASE3-BACKFILL-20261201.sql` — restaura os overrides da demo
   a partir de `backup_fase3_overrides_20261201`.
3. `docs/ROLLBACK-FASE3-HELPERS-20261201.sql` — remove as 6 funções.

O código continua funcionando no fallback legado (flags + 12 chaves) depois do
rollback, sem novo deploy.

## Limites conhecidos (documentados de propósito)

- **Produção:** menu, layout e `requireAdminContext` continuam nas flags até a
  **Fase 3D**. `serverCan()` só consulta o CRUD quando `environment = 'test'`.
- **RLS da demo:** as policies são por *chave legada* (`p5`, `p9`…). Conceder
  `clients.update` sozinho libera menu/rota/página, mas a escrita de clientes no
  banco continua dependendo de `p5`. Policies granulares por ação (`clients.update`
  sem `clients.delete`) ficam para a **Fase 3D** — é onde se reescreve policy,
  não antes.
- **Aba Acesso (12 chaves) tem semântica de substituição:** "Salvar acesso" usa
  `app_unified_replace_access` e deixa o efetivo **exatamente igual** às chaves
  marcadas. Se a mesma pessoa tiver ajustes CRUD finos, salvar a aba de 12
  chaves os descarta (é o comportamento pedido: desmarcar remove de verdade).
  Para mexer em CRUD fino, use a matriz CRUD do wizard.
- **Cards do dashboard:** `DashboardCharts`/`DashboardExtraCards` ainda leem
  `canAccess*` diretamente (e usam `canAccessFinance`, que não existe no tipo).
  Não bloqueiam a fase; entram na 3D.
- **Flags:** nenhuma coluna é removida. Elas ficam `deprecated` ao fim da 3D.
