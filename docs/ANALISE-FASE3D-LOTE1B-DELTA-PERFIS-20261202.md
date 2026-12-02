# Análise — Fase 3D / Lote 1B: delta de chaves por perfil

**Data:** 02/12/2026
**Fonte da medição:** `VERIFY-FASE3D-LOTE1A-20261202.sql` (`etapa=FASE3D_LOTE1A_PREPARACAO_ESCRITA`, `medido_em=2026-12-02T04:05:56Z`)
**Status:** análise concluída, **decisão pendente** (nenhum SQL de escrita foi gerado)

---

## 1. Causa raiz confirmada

O seed de `role_permissions` em `FORWARD-MODULO-UNIFICADO-FASE1-20261201.sql` (linhas 169-207) compara com `lower(name)` em um `CASE` **sem remover acento**:

```sql
for r in select id, lower(name) as nm from public.roles loop
  v_keys := case r.nm
    when 'administrador' then ...
    when 'advogado'     then ...
    when 'estagiario'   then ...   -- name real: 'Estagiário'
    when 'secretaria'   then ...   -- name real: 'Secretária'
    else null          -- 'Financeiro' cai aqui: não existe branch
  end;
```

Resultado em produção:

| Perfil | `lower(name)` real | Casa o CASE? | Chaves CRUD |
|---|---|---|---|
| Administrador | `administrador` | sim | 78 |
| Advogado | `advogado` | sim | 40 |
| Estagiário | `estagiário` | **não** | **0** |
| Secretária | `secretária` | **não** | **0** |
| Financeiro | `financeiro` | **não** (sem branch) | **0** |

Ou seja: 3 dos 5 perfis de produção nunca receberam CRUD. Só restaram as chaves legadas `access_*`, que hoje ainda governam o acesso via dual-read.

---

## 2. Delta de paridade (flag legada → CRUD via `permission_aliases`)

Critério de paridade: para cada `access_*` que o perfil tem hoje, aplicar o alias correspondente em `permission_aliases`. É o mesmo critério usado no backfill da demo (validado por `VERIFY-FASE3`). **Não cria escrita nova.**

| Perfil | Delta | Chaves a adicionar |
|---|---|---|
| Administrador | 0 | — (todos os aliases já cobertos por 78 chaves) |
| Advogado | **+1** | `doc_templates.read` |
| Estagiário | **+11** | `dashboard.read`, `calendario.read`, `clients.read`, `doc_generation.create`, `documents.read`, `indicators.read`, `prazos.read`, `processes.read`, `products.read`, `publicacoes.read`, `reports.read` |
| Financeiro | **+4** | `cashflow.read`, `dashboard.read`, `receivables.read`, `reports.read` |
| Secretária | **+5** | `cashflow.read`, `clients.read`, `dashboard.read`, `indicators.read`, `processes.read` |

Total do Lote 1B: **21 linhas** em `role_permissions` (idempotente, `on conflict do nothing`).

### Duas observações importantes

1. **Advogado tem uma lacuna de paridade real.** Ele possui `access_doc_templates` (flag ligada) mas **não** tem `doc_templates.read` no CRUD. É um bug de seed, não de acento: o `array` de Advogado na FASE1 simplesmente omitiu `doc_templates.read`.
2. **`access_prod_env` e `access_test_env` não têm alias** (não existem em `permission_aliases`). São flags de ambiente, não de módulo. Correto mantê-las fora do CRUD.

---

## 3. Por que o "intent do seed" NÃO deve ser usado como base do Lote 1B

Se o Lote 1B gravasse a matriz original da FASE1 (a intenção do autor do seed), o switch não seria neutro — ele **revogaria** acesso hoje existente:

| Perfil | Perde no switch (tem flag hoje, seed não cobre) | Ganha além da paridade |
|---|---|---|
| Estagiário | `indicators.read`, `products.read`, `publicacoes.read`, `doc_generation.create` | `clients.create/update`, `contracts.read/create/update` |
| Secretária | `cashflow.read`, `processes.read` | `clients.update`, `prazos.read/update`, `calendario.read/update`, `documents.read` |
| Financeiro | **tudo** (seed = 0) | nada |

Para o Financeiro isso é **lockout total**. Portanto a matriz do seed é insegura como base do Lote 1B.

---

## 4. Invariante da Fase 3D

O objetivo declarado da Fase 3D é: **no momento do switch, CRUD == flags atuais**, para que o corte não altere comportamento. Logo:

- **Lote 1B = paridade estrita** (§2), 21 linhas.
- **Expansão de escrita** (ex.: dar `clients.create` a Estagiário/Second Secretária) é uma decisão de negócio separada, que deve virar um **Lote 1C** explícito, com dono e teste na demo.
- Depois do Lote 1B, `cobertura_modulos_producao` deixa de ter lacunas de leitura; módulos sem `create` passam a ser intencionais.

---

## 5. Pendências correlatas (não bloqueiam o 1B, mas andam junto)

1. **5 overrides órfãos do Heitor (user 80)** em Alcântara Advocacia, com vínculo `is_active=false`:
   `clients.read/create/update/delete` + `dashboard.read`, todos `allow=true`, `reason='concedida pela UI unificada'`.
   Causa: `user_can_for`/`user_permissions_for` aplicam overrides **sem exigir membership ativa**. Precisa de Lote 1B-OVERRIDES (backup + delete + endurecer helpers).
2. **`user_permission_overrides` com RLS e 0 policies** → deny-all para `authenticated`, embora tenha `grant select/insert/update/delete`. Confirmar que é server-only (service_role) e revogar grants de `authenticated`, ou criar policy `self-read`.
3. **4 tabelas de backup** com RLS e 0 policies → deny-all; planejar `DROP`/limpeza (backups de 29/11 e 01/12).
4. **2 usuários expirados com vínculo ativo na demo** → higiene, não bloqueia login (login barra expirado).

---

## 6. Decisão necessária

Antes de gerar `FORWARD-FASE3D-LOTE1B-PERFIS-20261202.sql`:

- **Escopo:** paridade estrita (recomendado) ou paridade + escrita definida agora?
- **`access_prod_env` / `access_test_env`:** manter só como flags (recomendado)?
- **Overrides do Heitor:** remover no mesmo lote ou em lote separado?

## 7. Decisão aplicada (Opção 1) e arquivos gerados

Decisão: **piso (paridade) + teto (escrita aprovada)**.

| Perfil | Piso | Teto | Total adicionado |
|---|---|---|---|
| Administrador | 0 | — | 0 |
| Advogado | `doc_templates.read` | — | 1 |
| Estagiário | 11 leituras + `doc_generation.create` | `clients.create`, `clients.update`, `contracts.update` | 14 |
| Financeiro | 4 leituras | — | 4 |
| Secretária | 5 leituras | `clients.update`, `prazos.update`, `calendario.update` | 8 |

**Total esperado: 27 linhas** em `role_permissions`.

Arquivos criados:
- `FORWARD-FASE3D-LOTE1B-PERFIS-20261202.sql`
- `VERIFY-FASE3D-LOTE1B-PERFIS-20261202.sql`
- `ROLLBACK-FASE3D-LOTE1B-PERFIS-20261202.sql`

## 8. Limite da UI atual (importante)

- A aba **Perfis** só lista e duplica perfis ("Usar como molde"). **Não edita** as chaves de um perfil existente.
- O RPC `app_unified_save_profile` **suporta** edição (`p_id`), mas o front só o chama ao **criar** perfil.
- A matriz módulo × CRUD do assistente (Pessoas → passo 4) grava **overrides por pessoa**, não no perfil.
- A aba **Acesso (12 chaves)** grava **somente na homologação** (`companies.find(is_demo)`).

Consequência: dar `processes.update` a **todos** os estagiários exige SQL/RPC; dar a **uma pessoa** já é possível pela matriz do assistente (override).
