# Runbook — Desempenho de "Usuários & Empresas" (`/organizacao`)

**Data:** 01/12/2026
**Escopo:** somente a tela `/organizacao` e as leituras que ela usa.
**Regra:** SQL executado pelo usuário no SQL Editor; nada foi executado pelo agente.

## Diagnóstico (o que deixava lento)

Não era falta de índice. A tela montava "quem está em qual empresa" com um laço
no navegador:

```
para cada pessoa:
  para cada empresa:
    HTTP  ->  app_unified_access(empresa)  ->  devolve TODOS os membros
```

Com **P pessoas** e **C empresas** isso custa **P × C requisições em série**.
Exemplo realista (30 pessoas, 4 empresas): ~120 requisições e ~3.600 objetos de
membro trafegados só para desenhar os selos de ambiente.

Além disso:

- `load()` dependia de `selectedCompany`: **trocar de empresa recarregava tudo**
  (as 120 requisições de novo).
- Cada "Salvar" chamava `load()` com `setLoading(true)` → tela inteira piscava.
- `loadMembers` refazia a RPC de membros a cada troca de aba/empresa.

## O que já foi corrigido no código (sem SQL)

| Antes | Depois |
|---|---|
| P × C chamadas `access` em série | 1 chamada `people_companies` (ou C chamadas em paralelo no fallback) |
| `load()` recriado ao trocar empresa | `load()` estável; trocar empresa não recarrega |
| Salvamento com tela em branco | `load({ silent: true })` (atualiza sem piscar) |
| Membros refeitos a cada aba | cache por empresa; invalidação só após escrita |
| — | dados de `users/profiles/permissions/aliases` continuam em paralelo |

## SQL (aplicar nesta ordem)

1. **Medição** — `docs/VERIFY-ORGANIZACAO-PERFORMANCE-20261201.sql`
   - Seção 1: volumes.
   - Seção 3: `pct_seq`. Se `user_organizations` tiver `pct_seq` alto **e**
     muitas linhas, o índice novo ajuda; com poucas linhas é irrelevante.
   - Seção 4: opcional (`pg_stat_statements`).
2. **Forward** — `docs/FORWARD-ORGANIZACAO-PERFORMANCE-20261201.sql`
   - Cria o índice parcial `ix_uo_user_org_active_20261201`.
   - Cria `app_unified_people_companies(uuid)`.
   - `analyze` + `notify pgrst`. Esperado: `COMMIT`.
3. **Medição de novo** (mesmo arquivo do passo 1) para comparar.
4. **Verificação funcional:** abrir `/organizacao`; os selos de ambiente por
   pessoa devem continuar iguais aos de antes.

**Rollback:** `docs/ROLLBACK-ORGANIZACAO-PERFORMANCE-20261201.sql`
(dropa a função e o índice; não toca em RPCs da Fase 2, policies, flags ou dados).

## Deploy do código

O código pode ser publicado **antes ou depois** do SQL da Fase 3:

- sem `app_unified_people_companies`, a tela usa o fallback (C chamadas em
  paralelo) — já elimina o P×C;
- sem `app_unified_replace_access`, "Salvar acesso" cai no `set_access` antigo
  e avisa que a remoção de chaves herdadas do perfil exige a Fase 3;
- sem `user_can_for`, o servidor usa as flags na homologação (comportamento
  anterior), em vez de bloquear.

Ou seja: nenhum deploy do código exige SQL novo, e nenhum SQL novo exige
deploy para continuar funcionando.

## Por que é seguro

- A RPC nova é **somente leitura** e usa a mesma regra de visibilidade de
  `app_unified_companies` (superadmin vê tudo; admin vê as empresas onde tem
  vínculo ativo). Não amplia acesso.
- O índice é **parcial** (`where is_active`) e aditivo.
- Nenhuma RPC existente é substituída; `app_unified_access` continua igual.
- Se o SQL não for aplicado, o código cai no fallback (C chamadas em paralelo
  em vez de P × C) e a tela funciona normalmente.

## Limite conhecido (próximo passo, opcional)

A lista de pessoas ainda carrega **todos** os usuários de uma vez
(`supabase.from('users').select(...)` sem paginação), igual à maioria das telas.
Com dezenas de pessoas é instantâneo; se a base chegar a milhares, o próximo
ganho é paginação + busca no servidor (como em clientes/processos), não índice.
