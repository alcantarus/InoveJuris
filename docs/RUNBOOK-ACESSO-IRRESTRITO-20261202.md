# Runbook — Acesso irrestrito: Administrador e Anderson

**Data:** 02/12/2026
**Sintoma:** ao entrar, `Você não tem permissão para acessar o Ambiente de Produção.`
**Pedido:** Administrador (`admin@admin.com`) e Anderson (`alcantarus@gmail.com`)
com acesso completo — todos os módulos, produção e homologação.

## Causa

`app_switch_environment` e `app_complete_login` comparam a flag **crua**:

```sql
if p_environment = 'production'
   and coalesce(v_user."canAccessProdEnv", true) = false then
  -- bloqueia, mesmo sendo superadmin
```

O `is_superadmin` não entra nessa checagem. Basta a flag estar `false` para o
superadmin ser barrado. E como `app_admin_save_user` grava **todas** as flags a
cada salvamento, um "Salvar" no `/organizacao` podia desligá-la de novo.

## O que o FORWARD faz

1. Exige exatamente os 2 e-mails; aborta se não encontrar.
2. Guarda snapshot em `public.backup_acesso_irrestrito_20261202`.
3. Marca os dois como `is_superadmin = true`.
4. Liga **todas** as colunas `canAccess*` dos dois.
5. Cria `_enforce_superadmin_env` + trigger `trg_enforce_superadmin_env`:
   qualquer superadmin, em insert/update, fica com
   `canAccessProdEnv = true` e `canAccessTestEnv = true`.
6. Confere tudo e aborta se alguma flag ficar `false`.

Nada de policies, RLS ou outros usuários é alterado.

## Ordem

1. `docs/VERIFY-ACESSO-IRRESTRITO-20261202.sql`
   - Antes: `medicao = PENDENTE`; veja `empresas` de cada um.
2. `docs/FORWARD-ACESSO-IRRESTRITO-20261202.sql` → esperado `COMMIT`.
3. `docs/VERIFY-ACESSO-IRRESTRITO-20261202.sql`
   - Depois: `superadmin = true`, `producao = true`, `homologacao = true`,
     `medicao = OK`.

**Rollback:** `docs/ROLLBACK-ACESSO-IRRESTRITO-20261202.sql`
(dropa o trigger e restaura o snapshot).

## Depois do SQL

1. **Sair e entrar de novo** — a sessão em cache guarda as flags antigas.
2. O seletor de ambiente deve permitir **Produção** e **Homologação**.
3. O menu deve mostrar todos os módulos (superadmin já passa em `can()`).

## Se "empresas" vier sem produção

A flag libera o **ambiente**, não cria vínculo com empresa. Se o VERIFY mostrar
que um dos dois não tem vínculo ativo com nenhuma organização de produção, o
seletor de empresa fica vazio naquele ambiente. Nesse caso o próximo passo é um
FORWARD de membership (vínculo com `role_id` da empresa de produção) — me avise
o que a chave `empresas` mostrar.

## Limite conhecido

- O trigger garante as duas flags de **ambiente** para superadmin. As demais
  `canAccess*` são ligadas uma vez pelo FORWARD; se alguém as desligar depois
  via `app_admin_save_user`, elas não são reimpostas automaticamente. Para
  "todos os módulos" de forma permanente, o caminho é o menu por CRUD da Fase 3
  (superadmin já passa em `can()`), não as flags.
