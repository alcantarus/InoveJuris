# Pendências — Tenant / Multi-tenant / Empresa / Organização

**Data:** 30/11/2026  
**Status:** Documentado para retomar depois; nada deste documento está sendo executado agora.  
**Contexto:** resposta honesta à pergunta "ficou algum passo esquecido lá atrás" + "Passo 8 + Passo 9 + Passo 10 seria tudo isso?"

> **Atualização 01/12/2026:** as cinco pendências operacionais de
> `system_settings`/segredo SMTP/`backup_logs`/backup/`exec_sql` foram
> corrigidas no código e têm SQL preparado (não executado). Ver
> `docs/DOC-CORRECAO-5-PENDENCIAS-20261201.md`. As pendências de produto
> (cadastro standalone de empresa, Passos 8–13, multi-destino/Google Drive)
> continuam em aberto.

---

## Resumo executivo

**Sim, ficou.**  
O novo módulo `/organizacao` ("Usuários & Empresas") tem **camada de banco/API pronta** (`app_unified_save_company`, `app_unified_link_member`, `app_unified_set_member_profile`, `app_unified_set_access`, `user_organizations`, `role_id`, `role_key`, `is_active`), mas:

- **cadastro/edição de empresa standalone na tela não foi feito**;
- `save_company` suporta `p_id`, mas `/organizacao` **não chama com `id`**;
- `+ Nova empresa` (aba Empresas) chama `openWizard()` = **Novo usuário**, não formulário só de empresa;
- `organizations` tem `slug`, **não tem CNPJ/cidade**;
- **Passos 8+9+10 NÃO são "tudo isso"**; faltam **11, 12, 13** + **Fase 3 / Fase 3D**.

---

## A) O que foi implementado no novo módulo `/organizacao`

### Base já pronta
- Abas: Pessoas / Empresas / Perfis / Catálogo / Acesso (12 chaves)
- Assistente 5 passos: Pessoa → Empresa → Perfil → Permissões CRUD → Revisão + prévia
- `app_unified_save_company`
- `app_unified_save_profile`
- `app_unified_link_member`
- `app_unified_set_member_profile`
- `app_unified_set_access`
- `app_unified_replace_access`
- `app_unified_preview`
- `app_my_permissions`
- `user_permissions_for`
- `user_can()`
- `permission_aliases`
- `user_permission_overrides`
- `user_organizations`
- `app_my_organizations`
- `app_unified_people_companies`
- `app_unified_access`
- `app_unified_companies`
- `app_unified_profiles`

### Empresa (estado real)
- `organizations` com `name`, `is_demo`, `slug`, `environment`
- `app_unified_save_company(p_session_id, p_id, p_name, p_is_demo, slug)`
- API `save_company` em `app/api/organization/unified`
- `app_unified_save_company` **suporta editar** (`p_id`), mas a **tela não expõe edição standalone**
- `app_unified_save_company` grava **só `name` + `is_demo`** (`slug` automático); **sem CNPJ/cidade**
- `organizations.environment` deriva `is_demo`: `true → test`, `false → production`
- `app_unified_save_company` valida admin da empresa / superadmin
- Na aba Empresas: lista, membros, `+ Nova empresa`, `+ Adicionar membro`, `Gerenciar/Editar` vínculo, `Revogar`
- **`+ Nova empresa`** aba Empresas → `openWizard()` (Novo usuário)
- **Criar empresa na tela** só no Passo 2 do assistente "Novo usuário" (`companyMode==='new'`, `newCompanyName`, `newCompanyDemo`)
- **Editar vínculo não move empresa.** `editingMember` fixa `editingCompanyId`; revogar + adicionar na outra
- Cadastro legado `/usuarios` + `OrganizationsTab` permanecem até Fase 3

### Usuário / acesso
- `app_admin_save_user`
- `expiration_date` restaurado no `/organizacao` Passo 1 + `/usuarios`; `null` = nunca expira; data = bloqueia login após a data
- `app_authenticate`, `app_complete_login`, `app_validate_session`, `app_switch_environment`, `app_complete_login`, `app_my_organizations`
- `app_admin_save_user`: superadmin não rebaixado; `canAccessTestEnv` liberada; flags restritas preservadas
- `app_admin_*` RPCs

---

## B) Pendência específica de cadastro de empresa no novo módulo

**Reanálise 01/12/2026 (pós-R6):** a frente foi reaberta para conferência e **já estava resolvida** no commit R1 (`3cb758f` — `feat(organizacao): cadastro e edicao standalone de escritorio`, já publicado).

1. Tela **própria de cadastrar empresa** (sem criar usuário) — ✅ **RESOLVIDO** (R1): `openOfficeForm()` + modal "Novo escritório" + `saveOffice()` criam via `save_company` sem pessoa.
2. Tela **própria de editar empresa** (nome, homologação/produção) usando `save_company` **com `id`** — ✅ **RESOLVIDO** (R1): `openOfficeForm(company)` + `saveOffice()` enviam `id` → `p_id` → UPDATE.
3. `app_unified_save_company` já aceita `p_id`; **não exposto na UI** — ✅ **RESOLVIDO** (R1): a UI chama `save_company` com `id` (editar) ou sem (criar).
4. `+ Nova empresa` → `openWizard()` em vez de abrir só empresa — ✅ **RESOLVIDO POR REDECISÃO** (R1): o botão na aba Escritórios agora abre `openOfficeForm()` (fluxo só-de-empresa); o wizard continua para criar pessoa+empresa.
5. `CNPJ` / `cidade` empresa — ✅ **RESOLVIDO**: colunas `documento` (CPF/CNPJ), `cidade` e `uf` adicionadas à tabela `organizations`; RPC `app_unified_save_company` e UI actualizadas e testadas.
6. `app_unified_save_company` só `name` + `is_demo` → falta gravar slug/outros campos — ✅ **RESOLVIDO**: RPC grava `name`+`slug`+`is_demo`+`documento`+`cidade`+`uf`; função `normalize_slug` + trigger `trg_fill_slug_on_organization` geram o slug automaticamente; testado.

---

## C) Roadmap multi-tenant (`docs/ROADMAP-MULTITENANT-20261127.md`)

**Atualização 01/12/2026:** o estado real está em `docs/ESTADO-ATUAL-20261201.md`. A Fase 3 foi **aplicada na homologação/demo** (`VERIFY-FASE3` OK); a Fase 3D **não iniciou** — plano detalhado em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`.

**Respondendo:** Passo 8 + Passo 9 + Passo 10 **não é tudo**. São próximos, mas ainda faltam **11, 12, 13** + **Fase 3D**.

### Pendentes
| Passo | Nome | Estado |
|-------|------|--------|
| **8** | `organization_id` em auditoria, views `security_invoker`, Storage por tenant | ✅ **Concluído e verificado.** `VERIFY-PASSO-8-ESTADO` retornou `situacao=OK`, `sem_org=0`, `audit_tem_org=1`, `buckets_publicos=0`, `views_sem_security_invoker=0`. Não reexecutar `FORWARD-AUDIT-ORG-EXCLUSAO` (guard 704 vs 316). |
| **9** | Membership usuário↔organização + superadmin/break-glass por tenant | **Parcial.** 9.1-9.4 aplicados/verificados; 9.5 código A1-A5 + fallback com `tsc`/`build` OK. E2E 9.5 positivo executado em 02/12: timeline/refresh/DJEN/storage OK; 2 bugs de runtime (`check-deadlines` 500, `client_documents` 400) corrigidos no working tree, **pendentes de commit/deploy**; falta E2E negativo (403 read-only). |
| **10** | Onboarding de nova organização | Não implementado. Depende do **9**. `app/setup` existe, não é onboarding completo por tenant. |
| **11** | Restore 100% em banco novo + desbloqueio standby | Pendente. |
| **12** | RLS restritiva ~56 tabelas / 62 policies | Não iniciada plenamente. Braço `test` + restritivas parciais. **`AS RESTRICTIVE`, sem remover P0.** |
| **13** | Multi-tenant real para locação | Pendente. Somente depois de 8–12 + pen test + portais + config por tenant. |

### Ainda pendente (outros pontos registrados)
- **Passo 8:** ✅ concluído (VERIFY OK); não reexecutar o FORWARD de auditoria.
- **Fase 3:** ✅ aplicada na demo (HELPERS/BACKFILL/RLS-DEMO + correção demo; `VERIFY-FASE3` OK). Produção intocada.
- **Fase 3D:** ⏳ não iniciada — CRUD em produção + RLS granular + `deprecated`; plano por lotes em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`.
- Produção continua dual-read `canAccess*` até 3D.
- `app_switch_environment` / `app_complete_login` comparam flag crua; trigger `trg_enforce_superadmin_env` mitiga superadmin, mas não conserta flags de não-superadmin
- `FORWARD-RECALC-AMBIENTE-REVOGACAO-20261201.sql` executado e verificado (trigger `trg_recalc_environment` ativo em `public.user_organizations`; VERIFY `OK`; Heitor: `canAccessProdEnv` = false + apenas vínculo demo ativo)
- `FORWARD-TRAVA-AMBIENTE-DEMO-20261201.sql` aplicado; triggers com `trg_enforce_superadmin_env` interação verificada
- `system_settings` `anon_select=false` + RLS `_rls_session_valid` / `_rls_can_access` — **corrigido no código**: `SettingsProvider` lê `GET /api/settings` com `service_role`; `FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql` revoga `SELECT` de `anon`/`authenticated` e mantém `service_role`. SQL preparado, não executado.
- `smtp_config` pode conter segredo em `system_settings` — **corrigido**: o navegador recebe só `has_password`; teste/salvamento leem o segredo no servidor; TLS seguro por padrão.
- backup reformulado multi-destinos + OAuth Google Drive futuro — **parcial**: geração com lista fixa, manifesto, `environment`/`organization_id` e e-mail opcional pelo servidor. Multi-destino/Google Drive continua pendente de arquitetura e credenciais.
- restauração `app/api/backup/generate/route.ts`, `backup_logs` gravação, `backup_status` — **corrigido no código** com fallback para colunas antigas; `FORWARD/VERIFY/ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql` preparados, não executados.
- Outlook descartado; OAuth Google só com Google Drive
- `organization_id` em `audit_logs`; `environment` em todas as rotas; RLS restritiva
- `security_invoker` views; Storage por tenant
- ~~`local-agent.js` / `local-agent-1.js` ainda na raiz e ainda leem `system_settings`~~ — **resolvido em 01/12/2026 (R2)**: `local-agent.js` migrado para `SUPABASE_SERVICE_ROLE_KEY` (sem fallback anon), com escopo por `environment`/`organization_id` e `onConflict` de 3 colunas; a duplicata `local-agent-1.js` foi movida para `docs/legacy/`. Ver `docs/LOCAL-AGENT-BACKUP.md`.
- ~~F4b-2c — confirmar o `kid` ECC do token em Production, Preview e Development~~ — **FECHADO em 02/12/2026**: `SUPABASE_JWT_KID` e `SUPABASE_JWT_PRIVATE_JWK` têm uma única entrada cada, com alvo `production,preview,development` (sem override); o JWKS publica apenas `6c2af4e9…`; Production já emitiu header `kid=6c2af4e9…`; `SUPABASE_JWT_SECRET` ausente; `lib/jwt.ts` sem fallback. Preview/Development verificados por equivalência de configuração (sem login). Ressalva e detalhes em `docs/PLANO-EXECUCAO-ECC-20261128.md`.
- **Senha do pooler exposta no histórico do `.env.example`** (commits `b40ae73`/`aa21718`): a credencial antiga **ainda autentica**; rotação pendente no dashboard Supabase + atualização de `local-agent.js`/`.env.local`. Runbook: `docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`.

---

## D) Regra permanente

- **Um único banco.** `production` / `test` são valores de `environment`, não databases separados.
- **`organization_id` não é aceito do cliente** como fonte de tenant sem validação; JWT/claims + `user_organizations` resolvem empresa ativa.
- `organization_id` sempre declarado, filtrado, retornado.
- `service_role` bypassa RLS — rotas precisam validação explícita; não confiar em cliente.
- **Policies novas `AS RESTRICTIVE`.** Não remover P0.
- `role_id` não nulo.
- **`app_admin_save_user` não rebaixa superadmin.**
- Administrador e Anderson: superadmin + todas `canAccess*` + produção + homologação.
- `canAccessProdEnv` só superadmin; `canAccessTestEnv` org admin pode conceder; usuários só-homologação não produção.
- **Agente não executa SQL.** Usuário roda no SQL Editor. Medição + FORWARD + VERIFY + ROLLBACK. `notify pgrst, 'reload schema'`.
- Commit/push/deploy só com pedido explícito.
- Nunca expor credenciais/secrets/tokens.

---

## E) O que NÃO é pendência de código agora

- `1ddd080` publicado: expiração restaurada em `/organizacao`.
- `app/organizacao` + `app/clientes` pilotos funcionam; piloto CRUD revertido por pedido do usuário.
- `docs/DOC-CORRECAO-PERMISSOES-CRUD-SISTEMA.md` existe para próxima etapa de permissões CRUD por ação.
- `docs/PENDENCIAS-MULTITENANT-20261130.md` este documento.

---

## F) Ordem recomendada quando retomar

1. **Cadastro empresa standalone** no novo módulo + editar empresa via `save_company` com `id`.
2. **Passo 9 fechar** membership + break-glass + LGPD.
3. **Passo 8** org em auditoria + `security_invoker` + Storage tenant.
4. **Passo 10** onboarding por tenant.
5. **Fase 3 no banco** + **Fase 3D** produção CRUD + RLS.
6. **Passo 12** RLS restritiva em lotes; não remover P0.
7. **Passo 11** restore banco novo.
8. **Passo 13** multi-tenant real para locação + pen test.

---

## Referências

- `docs/ROADMAP-MULTITENANT-20261127.md`
- `docs/PLANO-MODULO-USUARIOS-EMPRESAS-PERMISSOES-20261201.md`
- `docs/FORWARD-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql`
- `docs/FORWARD-COMPANY-SLUG-20261201.sql`
- `docs/FORWARD-MEMBERSHIP-FUNDACAO-20261129.sql`
- `docs/PLANO-EXECUCAO-MEMBERSHIP-20261129.md`
- `docs/FORWARD-FASE3-*`, `docs/VERIFY-FASE3-*`, `docs/ROLLBACK-FASE3-*`
- `docs/FORWARD-RECALC-AMBIENTE-REVOGACAO-20261201.sql`
- `docs/FORWARD-TRAVA-AMBIENTE-DEMO-20261201.sql`
- `docs/FORWARD-ADMIN-TESTENV-20261202.sql`, `docs/FORWARD-ACESSO-IRRESTRITO-20261202.sql`
- `docs/STATUS-INOVEJURIS.md`
- `docs/DOC-CORRECAO-PERMISSOES-CRUD-SISTEMA.md`
