# Evidência · Consolidação final de RLS · 07/12/2026

**Escopo:** verificação integral do schema `public` e remoção de acessos herdados em tabelas internas.
**Scripts:** `docs/FORWARD-CONSOLIDACAO-RLS-20261207.sql`, `docs/VERIFY-CONSOLIDACAO-RLS-20261207.sql`.

## Resultados

| Verificação | Resultado |
|---|---|
| Tabelas em `public` com RLS | **144 de 144 (0 sem RLS)** |
| Policies existentes | **464** |
| Policies totalmente permissivas (`USING true` / `WITH CHECK true`) | **0** |
| Tabelas internas de backup/snapshot com grants de `anon`/`authenticated` | **83 revogadas → 0 restantes** |
| Tabelas internas com RLS sem policies (deny-all) | Mantidas: backups e tabelas de apoio (`login_challenges`, `member_invites`, `permission_aliases`, `user_permission_overrides`) |
| Funções `SECURITY DEFINER` executáveis por `anon` | 46 — helpers de sessão/token (`_rls_*`, `_auth_*`, `_tenant_*`) e RPCs públicas (login, portal do indicador, onboarding, prévia de convite). Todas validam sessão/token internamente. |

## Grants de `anon` restantes (por desenho - fluxos públicos)

- Link público: `client_onboarding_tokens`, `clients` (select/update de onboarding), `indicator_tokens`, `indicators`, `commission_payments`, `contracts`, `organizations`.
- Views do portal: `vw_cash_flow_forecast`, `vw_portal_commission_details`.
- `permission_aliases`, `user_permission_overrides` (RLS deny-all; sem policies).

## Conclusão

- Nenhuma policy permissiva e nenhuma tabela exposta sem RLS.
- As tabelas internas de backup deixaram de ser alcançáveis pelo navegador.
- O acesso público remanescente é o necessário aos fluxos de login/onboarding/portal, cada um restrito por token e policies próprias.

## Pendências relacionadas

- Janela de observação da Fase E (item 4) e depreciação das flags legadas (item 3).
