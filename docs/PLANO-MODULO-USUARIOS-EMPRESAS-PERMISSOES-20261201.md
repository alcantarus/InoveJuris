# Plano técnico — Módulo Unificado de Usuários, Empresas, Perfis e Permissões CRUD

**Data:** 01/12/2026
**Status:** aprovado pelo usuário em 01/12/2026 para execução em fases.
**Protótipos aprovados:**
- `docs/MOCKUP-USUARIOS-EMPRESAS-PERFIS-UNIFICADO-20261201.html`
- `docs/MOCKUP-PERMISSOES-CRUD-20261201.html`
- `docs/MOCKUP-UNIFICADO-CADASTRO-CRUD-20261201.html`

**Medição da Fase 0:** `docs/VERIFY-MODULO-UNIFICADO-FASE0-20261201.sql` (somente leitura).

## 1. Problema de raiz

Hoje existem **três mecanismos** que decidem acesso e dois cadastros que parecem o mesmo:

| Mecanismo | Onde vive | Escopo |
|---|---|---|
| Flags `canAccess*` (**24 colunas** no banco; `canAccessFinance` é o nome antigo de `receivables.read`) | colunas em `users` | Global, qualquer empresa |
| Perfil RBAC (`roles`, `user_roles`, `role_permissions`) | tabelas legadas | Catálogo de perfis, hoje só molde para as flags |
| Chaves `p1..p12` (`demo_permissions`) | tabela própria | Por pessoa, só na homologação |

Consequência observada pelo usuário: ele habilita algo em `/usuarios`, ajusta em "Definir acesso", cadastra a pessoa em um lugar e a coloca na empresa em outro — sem saber qual dos três manda. Na homologação o `Sidebar.tsx:192-197` ainda exige **flag global E chave** (AND), então marcar só um dos dois não funciona.

**Objetivo:** uma pessoa, uma empresa, um perfil, uma matriz `módulo × CRUD`, uma prévia. Um único helper decidindo acesso em Sidebar, rotas e RLS.

## 2. Modelo alvo

| Objeto | Papel | Estado |
|---|---|---|
| `users` | identidade (nome, e-mail, senha, validade) | já existe; flags passam a ser derivadas, não fonte de verdade |
| `organizations` | empresa (nome, CNPJ, `environment`) | já existe; falta UI de criação/edição |
| `user_organizations` | vínculo pessoa ↔ empresa (`role_id`, `role_key`, `is_active`) | já existe; `role_id` NOT NULL |
| `roles` + `role_permissions` | **perfis** editáveis e reutilizáveis | já existem; passam a conter as chaves CRUD |
| `permissions` | catálogo (`slug`, `description`) | já existe; ganha as chaves `modulo.acao` |
| `permission_aliases` (novo) | mapa `slug antigo → nova chave` | novo, aditivo |
| `user_permission_overrides` (novo) | exceções por pessoa/empresa com `allow`, `expires_at`, `reason` | novo, aditivo; substitui semanticamente `demo_permissions` |
| `public.user_can(text)` (novo) | helper único: superadmin → role → overrides → legado (durante transição) | novo |
| `demo_permissions` | mantido na transição, aposentado na Fase 3 | já existe |

**Regra de cálculo efetiva:**
```
se superadmin -> true
senao: permissoes do role ativo na empresa (role_permissions)
       + overrides allow daquela empresa
       - overrides deny daquela empresa
       (expirados ignorados)
```
Na Fase 3, `user_can()` também passa a ser usado pelo RLS e pelo servidor, aposentando as flags.

## 3. Mapa de migração (confirmar na Fase 0)

| Origem | Destino sugerido | Observação |
|---|---|---|
| `canAccessClients`, `access_clients` | `clients.read` | — |
| `canAccessDashboard`, `access_dashboard` | `dashboard.read` | — |
| `canAccessLawyers`, `access_lawyers` | `lawyers.read` | — |
| `canAccessProcesses`, `access_processes` | `processes.read` | — |
| `canAccessContracts` | `contracts.read` | — |
| `canAccessReceivables`, `access_finance` | `receivables.read` | — |
| `canAccessCashFlow`, `access_cashflow` | `cashflow.read` | — |
| `canAccessProducts`, `access_products` | `products.read` | — |
| `canAccessIndicators`, `access_indicators` | `indicators.read` | — |
| `canAccessReports`, `access_reports` | `reports.read` | — |
| `canAccessPrazos`, `access_prazos` | `prazos.read` | — |
| `canAccessCalendario`, `access_calendario` | `calendario.read` | — |
| `canAccessPublicacoes`, `access_publicacoes` | `publicacoes.read` | — |
| `canAccessDocuments`, `access_documents` | `documents.read` | — |
| `canAccessDocTemplates`, `access_doc_templates` | `doc_templates.read` | — |
| `canAccessDocGeneration`, `access_doc_generation` | `doc_generation.create` | — |
| `canAccessLeads`, `access_leads` | `leads.read` | — |
| `canAccessUsers`, `access_users` | `users.read` | — |
| `canAccessSettings`, `access_settings` | `settings.read` | — |
| `canAccessAudit`, `access_audit` | `audit.read` | — |
| `access_prod_env`, `access_test_env` | mantidos como restrição de ambiente | fora do CRUD |
| `p1` | `dashboard.read` | — |
| `p2` (consultar contratos) | `clients.read`, `lawyers.read`, `processes.read`, `contracts.read`, `prazos.read`, `calendario.read`, `products.read` | é o mapa real de `DEMO_MENU_PERMISSION` |
| `p3` | `receivables.read`, `cashflow.read` | — |
| `p4` | `publicacoes.read`, `indicators.read`, `reports.read` | — |
| `p5` | `contracts.create`, `contracts.update` | — |
| `p6` | `receivables.create` | — |
| `p8` | `documents.read` | — |
| `p9` | `users.read`, `members.manage` | gestão de membros |
| `p10` | `settings.read`, `audit.read` | — |
| `p11` | `leads.read` | — |
| `p7`, `p12` | `reports.create`, `backup.create` | ações sem item de menu |

**Perfis de exemplo (casos do usuário):**

| Perfil | Clientes | Contratos |
|---|---|---|
| Estagiário (José) | R, C, U — sem D | R, C, U — sem D |
| Secretária (Maria) | R, U — sem C, sem D | R |
| Advogado (José) | R, C, U — sem D | R, C, U — sem D |
| Administrador (Anderson) | R, C, U, D | R, C, U, D |

## 4. Fases

### Fase 0 — Medição (1–2 h ativos)
- Rodar `VERIFY-MODULO-UNIFICADO-FASE0-20261201.sql` (somente leitura).
- Confirmar catálogo de `permissions`, flags, vinculações, chaves e inventário de policies.
- Ajustar o mapa da seção 3 com o que a medição mostrar.
- **Gate:** `situacao = OK`. **Rollback:** não se aplica (nada é alterado).

### Fase 1 — Catálogo + helper (4–8 h ativos)
- `FORWARD` aditivo: novas chaves em `permissions`, tabela `permission_aliases`, tabela `user_permission_overrides`, helper `user_can()`.
- Preencher `role_permissions` para os perfis existentes (`Administrador`, `Advogado`, `Estagiário`, `Secretária`) usando o mapa aprovado.
- **Nenhuma mudança de comportamento:** `user_can()` ainda não é usado por RLS/rotas; as flags continuam mandando.
- Backup das definições e das contagens antes; `VERIFY` com gates; `ROLLBACK` remove só objetos novos.
- **Gate:** dupla leitura estável por 1–2 dias (VERIFY mesclado).

### Fase 2 — UI unificada (8–16 h ativos)
- Nova página `app/usuarios/page.tsx` reescrita com abas (Pessoas / Empresas / Perfis / Catálogo / Extras) e assistente de 5 passos.
- Rotas: criar/editar empresa (`organizations`), salvar perfil (`roles`/`role_permissions`), salvar overrides (`user_permission_overrides`).
- Prévia "Ver como ele vê" derivada do mesmo helper.
- `/usuarios` antigo e `OrganizationsTab` continuam acessíveis até a Fase 3 (modo transição).
- Deploy próprio; rollback = redeploy do commit anterior (banco intacto).
- **Gate:** fluxo completo navegado pelo usuário com os 4 perfis de exemplo.

### Fase 3 — Aplicação real (6–12 h ativos)
- `Sidebar.tsx`, `lib/server-auth.ts`, rotas e `app/api/auth/session` passam a usar `user_can()`.
- Policies **RESTRITIVAS** adicionais nas tabelas de domínio — **não reescrevem nem removem as P0**.
- Dual-read por alguns dias; só então aposentar `canAccess*` e `demo_permissions` (sem apagar dados — manter colunas/tabelas com `deprecated`).
- pgTAP: membro com/sem permissão, não-membro, admin e `anon`, dentro e fora da demo.
- **Rollback:** desligar o uso do helper, restaurar leitura das flags, remover as novas restritivas.

## 5. Riscos

| Risco | Severidade | Mitigação |
|---|---|---|
| Trocar as P0 em vez de somar policies restritivas | Alta | Usar `AS RESTRICTIVE` (AND), como nos lotes 1–3 |
| Migration map errado (p2 vale por 7 itens) | Alta | Fase 0 + validação com os 4 perfis antes de aplicar |
| `role_id` nulo em vínculo | Alta | RPC corrigida (`FORWARD-CORRECAO-CONVITE-20261201.sql`) executada **antes** desta frente |
| Divergência entre Sidebar/rota/RLS | Alta | Helper único `user_can()` |
| Multi-tenant quebrado (uma empresa por pessoa) | Média | Overrides sempre com `organization_id` |
| Perda de permissão legada | Média | `permission_aliases` + colunas/tabelas mantidas, nunca `DROP` antes da validação |

## 6. Critérios de aceite

1. Um único assistente cria pessoa + empresa + perfil + CRUD + auditoria.
2. Os quatro exemplos do usuário funcionam exatamente como descritos.
3. A prévia mostra o menu antes de salvar.
4. A mesma pessoa tem conjuntos diferentes em empresas diferentes.
5. `user_can()` é a única fonte de verdade em Sidebar, rotas e RLS ao fim da Fase 3.
6. Nenhuma P0 removida; todas as policies novas são restritivas.
7. pgTAP verde; VERIFY de cada fase `OK`.
8. Nenhuma credencial em chat/docs/commit/histórico.

## 7. Decisões em aberto

1. Nomes finais dos módulos e ações da matriz (confirmar no protótipo).
2. Perfis legados viram perfis do novo modelo ou criamos novos? (recomendação: reaproveitar `roles`).
3. Exceções com validade (solicitação com expiração) entra na Fase 2 ou 3?
4. Aprovação de solicitações fica dentro do módulo ou em Configurações?

## 8. Pré-requisito imediato — CONCLUÍDO em 01/12

- Fase 0 (somente leitura): **OK**.
- Correção do convite (`FORWARD-CORRECAO-CONVITE-20261201.sql`): executada;
  `VERIFY-CORRECAO-CONVITE-20261201.sql` retornou **situacao = OK**.
- Blocos 1 e 2 dos testes funcionais: OK (login/cargo e troca de empresa).
- Bloco 3: pendente apenas do reteste do convite na UI agora que a RPC foi
  corrigida; alterar cargo e revogar não tinham o bug.

**Gate para a Fase 1 aberto.**

### Fase 1 — CONCLUÍDA em 01/12

- `FORWARD-MODULO-UNIFICADO-FASE1-20261201.sql` executado pelo usuário.
- `VERIFY-MODULO-UNIFICADO-FASE1-20261201.sql` → **situacao = OK**.
- Diagnóstico corrigiu a expectativa de flags: **24** (não 22) — o FORWARD estava correto.
- Catalogo CRUD: **55** chaves; aliases: **43**; helper `user_can(text)` criado com grants;
  `user_permission_overrides` criada; backup com 1 linha.
- Nenhuma policy e nenhuma flag alterada (comportamento intacto).
- `user_can()` ainda não é chamado por nada — entrará em uso na Fase 3.

**Gate para a Fase 2 aberto.**

### Fase 2 — em andamento (camada de API pronta)

- `docs/FORWARD-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql` — **preparado, não
  executado**: 7 RPCs (`app_unified_companies`, `app_unified_save_company`,
  `app_unified_profiles`, `app_unified_save_profile`, `app_unified_access`,
  `app_unified_set_access`, `app_unified_preview`) com validação de sessão,
  admin da empresa ou superadmin, backup e rollback.
- `docs/VERIFY-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql` e
  `docs/ROLLBACK-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql` prontos.
- `app/api/organization/unified/route.ts` — rota de API com as ações `companies`,
  `save_company`, `profiles`, `save_profile`, `access`, `set_access` e `preview`.
  `npx tsc --noEmit` OK.
- Empresas são gravadas apenas com `name`/`is_demo`; CNPJ/cidade dependem de
  medição das colunas reais (fase futura).
- RPCs executadas pelo usuário: `VERIFY-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql`
  → **situacao = OK** (7 RPCs com grants; backup sem linhas é correto na 1ª execução).
- `app/organizacao/page.tsx` — página unificada com 4 abas (Pessoas, Empresas,
  Perfis, Catálogo) e assistente de 5 passos (Pessoa → Empresa → Perfil →
  Permissões CRUD → Revisão com prévia do menu). Os 4 perfis de exemplo do
  usuário são aplicáveis com um clique. Clique alterna conceder/remover; botão
  direito nega explicitamente.
- Menu: `Sidebar.tsx` e `app/dashboard-layout.tsx` apontam "Usuários & Empresas"
  para `/organizacao`; `/usuarios` permanece acessível por URL na transição.
- `npx tsc --noEmit` OK; lint sem avisos.
- **Deploys da Fase 2 em 01/12** (alias `https://inove-juris.vercel.app`):
  - `2aec245` → `dpl_Duq8yXER3AK355prHgz3kPwWJXxw` (página unificada).
  - `1c06ae7` → `dpl_7VxhkdKt9uWYMSbU5LWbM8E275RW` (Gerenciar em modo edição
    + slug de empresa).
  - `dab72e7` → `dpl_JAC56XyFJe1sD43HywYBAo7cZCdE` (Adicionar membro escolhe
    pessoa já cadastrada).
  - `7e13eb4` → `dpl_VyBAm3iGnd7i5teaLHpFEqHEHmug` (aba Membros da Empresa
    removida de Configurações; aba Acesso 12 chaves em /organizacao).
  - `10d0703` → `dpl_Ce7RaKGM47ioTLjeS61cscyrbYUt` (visibilidade de ambiente,
    filtro e trava automática de Produção).
  - `154a83d` → `dpl_JC4SWsHS3kuAJ6PzeGrpcxEVoZt5` (vínculo de membro com um
    clique, sem assistente).
  - `1ca8a40` → (somente banco: correção de `is_demo` na RPC de vínculo).
  - `6c8baff` → `dpl_2Whf1yM1sTX4RcYGSnCiwT4VPsvj` (integração 12 chaves ×
    CRUD).
  - `ed39e90` → (somente banco: correção do alias `o.is_demo` na RPC de vínculo).
  - `41b1c47` → (pendente de deploy: ambiente derivado de vínculos ativos).
  - `08b6c61` → `dpl_FHXJBatNaYvCQB3rBke4meyVcM5n` (gravação nos dois lados).
    **Deploy atual.**
- **Validação funcional da Fase 2 (em andamento):**
  - ✅ `/usuarios` (cadastro legado) continua abrindo normalmente — confirmado
    pelo usuário no ar em 01/12.
  - ✅ Assistente de 5 passos usado no ar: usuário **Heitor** cadastrado;
    `VERIFY-FASE2-USUARIO-HEITOR-20261201.sql` retornou **situacao = OK**
    (pessoa, vínculo com `role_id`, perfil, exceções e auditoria gravados).
  - ✅ `organizations` tem coluna `slug` (text NOT NULL); **não** tem `cnpj`
    nem `city`. `FORWARD-COMPANY-SLUG-20261201.sql` executado e
    `VERIFY-COMPANY-SLUG-20261201.sql` → **situacao = OK** (slug gerado do nome).
  - ✅ Corrigido o botão "Gerenciar" da aba Pessoas: agora abre em modo edição
    (dados e vínculo preenchidos), com ação "Revogar" na aba Empresas.
  - ✅ Corrigido "Adicionar membro": abre um **seletor de pessoas já cadastradas**
    (com busca e filtro de quem já pertence à empresa), conforme o handoff
    ("convite apenas de usuário já cadastrado"). Só há link
    "Cadastrar nova pessoa" se a pessoa não existir. A pessoa escolhida entra
    no assistente já no passo 2 (Empresa preenchida).
  - ✅ Aba "Membros da Empresa" **removida de Configurações** (import, lazy e
    entrada do array `tabs` removidos — sem link, sem redirecionamento).
  - ✅ Aba "Acesso (12 chaves)" adicionada em `/organizacao`, reaproveitando
    `/api/organization/demo-permissions`, para não perder o "Definir acesso"
    da homologação até a Fase 3.
  - ✅ **Visibilidade de ambiente:** aba Pessoas agora mostra selos de
    Ambiente (🟢 Produção / 🟡 Homologação) e as empresas de cada pessoa, com
    filtro "Somente Homologação". Assistente exige ao menos um ambiente e
    desliga "Produção" automaticamente quando a empresa escolhida é demo.
  - Medição (`VERIFY-AMBIENTE-USUARIOS`): 6 usuários — 3 podem entrar em
    produção (1 só produção, 2 ambos), 3 somente homologação.
  - **Trava no backend — decisão do usuário em 01/12: aplicar.**
    `FORWARD-TRAVA-AMBIENTE-DEMO-20261201.sql` cria trigger que força
    `canAccessProdEnv=false` para usuários com vínculo **só** em empresa demo
    (exceto superadmins). Executado pelo usuário no SQL Editor em 01/12;
    `VERIFY-TRAVA-AMBIENTE-DEMO-20261201.sql` → **situacao = OK**.
    `ROLLBACK-TRAVA-AMBIENTE-DEMO-20261201.sql` disponível.
  - ✅ **Vínculo direto:** "Adicionar membro" → "Selecionar" agora vincula a
    pessoa à empresa escolhida em **um clique**, sem abrir o assistente. Perfil
    e permissões ficam para "Gerenciar". `FORWARD/VERIFY/ROLLBACK-VINCULO-DIRETO-20261201.sql`
    cria `app_unified_link_member` (resolve `role_id`, reativa vínculo inativo,
    auditoria `member_linked`). Executado pelo usuário no SQL Editor em 01/12;
    `VERIFY-VINCULO-DIRETO-20261201.sql` → **situacao = OK**.
  - ✅ **Correção do vínculo em homologação:** a RPC lia `o.environment`, que
    não existe em `organizations` (`42703`). Reescrita para derivar o ambiente
    de `is_demo` (`true → test`, `false → production`). FORWARD reexecutado;
    `VERIFY-VINCULO-DIRETO-AMBIENTE-20261201.sql` → **situacao = OK**.
  - ✅ **Incidente 01/12 (resolvido):** novo 500 em `app_unified_link_member`
    com `404` via REST. Diagnóstico mostrou que a função estava **ausente** no
    banco de produção (só os aliases existiam). Reexecutado
    `FORWARD-VINCULO-DIRETO-20261201.sql` + `FORWARD-RELOAD-SCHEMA-LINK-20261201.sql`
    (`NOTIFY pgrst, 'reload schema'`); VERIFY final → **situacao = OK**.
    Lição: após `create/replace` de RPC, sempre rodar o reload e conferir a
    função com uma consulta que mostre a assinatura, não só um VERIFY booleano.
  - ✅ **Causa raiz final do 500 (01/12):** a RPC corrigida ainda continha
    `o.is_demo` dentro de `SELECT FROM roles`, `UPDATE` e `INSERT`, onde o alias
    `o` não existe (`42P01`). Trocar por variável `v_is_demo` capturada no
    `SELECT FROM organizations o`. Correção executada pelo usuário em 01/12;
    `DIAGNOSTICO-LINK-ERRO-AUTO-20261201.sql` → `success:true`, `user_id=80`,
    `organization_id=cf4c416b…` (demo). **Vínculo direto fechado.**
  - ✅ **Correção da coluna Ambiente (01/12):** a tela lia `canAccessProdEnv`
    (flag global) e mostrava "Produção" para o Heitor mesmo após revogar o
    vínculo com Alcântara (`is_active=false`). Passou a derivar o selo dos
    **vínculos ativos**. No banco, `FORWARD-RECALC-AMBIENTE-REVOGACAO-20261201.sql`
    cria trigger em `user_organizations` que recalcula as flags ao vincular/
    revogar e corrige o estado atual. **Preparado, não executado.**
  - ✅ **Integração 12 chaves × CRUD:** aba "Acesso" agora busca
    `permission_aliases`, mostra para cada chave legada as chaves CRUD que ela
    acende, marca as **30 chaves CRUD sem origem legada** como "novo" e oferece
    sincronização nos dois sentidos. Medição: `VERIFY-ALIASES-COMPLETUDE`
    confirmou 30 chaves exclusivas do CRUD (C/U/D que as 12 chaves não
    expressavam). Fonte de verdade continua sendo `user_can()` na Fase 3.
  - ✅ **Gravação nos dois lados (01/12):** `saveLegacy()` agora grava primeiro
    as equivalências CRUD em `user_permission_overrides` via `unified('set_access')`
    na empresa demo — funciona para cliente **só da homologação** — e depois
    tenta `app_set_demo_permissions` para manter as 12 chaves legadas. Se a RPC
    legada negar (exige vínculo de produção), o acesso efetivo já está gravado
    e o fluxo segue sem erro. Corrigiu-se também a explicação anterior: a RPC
    legada **não** depende da tarja ativa (linhas 224–229 do FORWARD), mas sim
    de vínculos ativos de produção do admin e do usuário (linhas 239–255).
  - `docs/VERIFY-GRAVACAO-DUPLA-20261201.sql` criado para conferir: overrides
    CRUD, chaves legadas, equivalência por alias, auditoria e situação final.
  - ✅ **Critério do VERIFY corrigido (01/12):** o primeiro critério exigia
    linha em `user_permission_overrides` para cada chave legada e acusava
    `FALHA` para Administrador e Anderson Alcântara. Diagnóstico: ambos são
    superadmin / perfil Administrador — `user_can()` resolve
    **superadmin → role_permissions → overrides**, então o acesso existe sem
    override. O critério passou a medir **acesso efetivo** (mesma ordem do
    helper) e a listar apenas lacunas reais em
    `docs/VERIFY-GRAVACAO-DUPLA-EFETIVA-20261201.sql`. Não foi necessário
    backfill: não havia permissão faltando, apenas leitura errada.
  - ✅ **GRAVAÇÃO DUPLA VALIDADA (01/12):** `VERIFY-GRAVACAO-DUPLA-EFETIVA`
    retornou `situacao = OK`, `lacunas = 0`. Nenhum backfill necessário. A
    integração 12 chaves × CRUD está fechada: as chaves legadas acendem as
    CRUD na tela e o salvamento grava nos dois lados.
  - ⬜ Menu lateral mostra "Usuários & Empresas". *(validar visualmente)*
  - ⬜ `/organizacao` abre com as 4 abas. *(validar visualmente)*
- **Fase 2: FECHADA (01/12).**

### Fase 3 — PREPARADA em 01/12 (aguardando execução do usuário)

**Princípio:** a troca é só na **homologação**. Produção continua lendo as flags
`canAccess*` (dual-read) até a Fase 3D.

**Descoberta que reduziu o risco:** a RLS da homologação **já** usa somente
`demo_permissions` (`private.user_demo_permission`). Quem usava *flag E chave*
era o **Sidebar** — por isso itens apareciam marcados e não apareciam no menu.
Trocar o menu para CRUD **alinha a UI à RLS**; não amplia acesso a dados.

**Arquivos (executar SQL nesta ordem):**

| # | Arquivo | O que faz |
|---|---|---|
| 1 | `VERIFY-FASE3-MEDICAO-20261201.sql` | Somente leitura: flags, divergências demo, produção, policies. |
| 2 | `FORWARD-FASE3-HELPERS-20261201.sql` | `user_can_for`, `user_permissions_for`, `app_my_permissions`, `app_unified_replace_access`. |
| 3 | `FORWARD-FASE3-BACKFILL-DEMO-20261201.sql` | Efetivo demo := aliases de `p1..p12` (com backup integral). |
| 4 | `FORWARD-FASE3-RLS-DEMO-20261201.sql` | Troca o corpo de `_rls_demo_allowed`; **nenhuma policy** muda. |
| 5 | `VERIFY-FASE3-20261201.sql` | Gate: divergência demo = 0, backups, helper CRUD, produção intacta. |

**Rollback (ordem inversa):** `ROLLBACK-FASE3-RLS-DEMO` →
`ROLLBACK-FASE3-BACKFILL` → `ROLLBACK-FASE3-HELPERS`.

**Código (este commit, sem deploy até aprovação):**
- `lib/permissions.ts` — mapa rota→CRUD e flag→CRUD.
- `lib/auth.tsx` — `permissions`, `permissionsReady`, `can()`; demo usa CRUD,
  produção usa flags.
- `components/Sidebar.tsx` — na demo, `can()` decide o item (flag deixa de
  gatear o menu); fallback legado só enquanto o CRUD carrega.
- `lib/server-auth.ts` — `serverCan()` + `requireAdminContext` usam CRUD na demo.
- `app/api/organization/permissions/route.ts` — `app_my_permissions`.
- `app/api/organization/unified/route.ts` — ação `replace_access`.
- `app/organizacao/page.tsx` — "Salvar acesso" usa `replace_access`
  (desmarcar chave agora remove o acesso de verdade).

**Fase 3D (depois do dual-read, não incluída):** trocar produção para CRUD,
policies granulares por ação (`clients.update` sem `clients.delete` no RLS) e
marcar flags/`demo_permissions` como `deprecated` (sem `DROP`).
