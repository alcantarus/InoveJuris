# Explicação detalhada — Fase 3 e Fase 3D (permissões CRUD)

**Data:** 01/12/2026  
**Status:** Fase 3 **aplicada na homologação/demo** (VERIFY OK). Fase 3D **não iniciada**.  
**Fonte de verdade do estado geral:** `docs/ESTADO-ATUAL-20261201.md`.

> Este documento explica o que cada fase faz, o que já está pronto, o que falta,
> os riscos e o plano por lotes. Ele **não executa SQL**: todo FORWARD/VERIFY/ROLLBACK
> é rodado pelo usuário no SQL Editor do Supabase.

---

## 1. Resumo em uma frase

- **Fase 3** = colocar o modelo CRUD (`clients.read`, `clients.create`, etc.) para
  funcionar **na homologação/demo**, sem tocar em produção.
- **Fase 3D** = virar a chave **em produção**: backfill dos usuários, código deixando
  de ler flags, RLS granular por ação no banco e aposentadoria das flags/`demo_permissions`
  como `deprecated`, sem `DROP`.

A Fase 3 provou o modelo em ambiente controlado. A Fase 3D é a migração real, com
risco de bloquear usuários — por isso precisa ser em lotes, com dual-read, medição e
rollback.

---

## 2. Problema que as duas fases resolvem

Hoje existem **três mecanismos** decidindo acesso, e eles podem divergir:

| Mecanismo | Onde vive | Escopo |
|---|---|---|
| Flags `canAccess*` | colunas em `users` | Global, qualquer empresa |
| RBAC (`roles`, `user_roles`, `role_permissions`) | tabelas legadas | Catálogo de perfis |
| Chaves `p1..p12` (`demo_permissions`) | tabela própria | Por pessoa, só na homologação |

O caso do **Heitor** mostrou a consequência: ele tinha `canAccessClients = true`
(leitura), o menu mostrava Clientes, o botão “Novo Cliente” aparecia sem checar
`clients.create`, a tela chamava `insert` e o banco não tinha RLS que barrasse.

Ou seja:

- **menu** olhava uma coisa;
- **rota/API** olhava outra;
- **RLS** olhava outra;
- **botão de ação** não olhava nada.

O modelo-alvo é ter **uma única resposta** para “esta pessoa pode executar esta ação
nesta empresa?”.

---

## 3. Modelo-alvo

| Tabela/função | Papel |
|---|---|
| `users` | identidade |
| `organizations` | empresa (`environment` = production/test) |
| `user_organizations` | vínculo pessoa ↔ empresa (`role_id`, `role_key`, `is_active`) |
| `roles` + `role_permissions` | perfil reutilizável com chaves CRUD |
| `permissions` | catálogo de slugs `modulo.acao` (55 chaves) |
| `permission_aliases` | mapa `p1..p12` → slugs CRUD (43 aliases) |
| `user_permission_overrides` | exceções por pessoa/empresa (`allow`, `expires_at`, `reason`) |
| `public.user_can(slug)` | helper RLS/frontend: resolve pelo usuário/empresa da sessão |
| `public.user_can_for(user, org, slug)` | mesma regra, com usuário/empresa explícitos (servidor) |
| `public.user_permissions_for(user, org)` | conjunto efetivo de slugs |
| `public.app_my_permissions(sessão)` | payload do menu/prévia |
| `public.app_unified_replace_access(...)` | salvar acesso com semântica de substituição |
| `demo_permissions` | mantido na transição, aposentado na 3D |

**Ordem de resolução** (idêntica em `user_can` e `user_can_for`):

```
superadmin → true
senão: deny explícito → allow explícito → role_permissions
       (overrides expirados são ignorados)
```

Isso permite, por exemplo: perfil “Estagiário” dá `clients.read/create/update`, mas um
override `deny` em `clients.delete` para aquela pessoa/empresa remove só o delete.

---

## 4. Fase 3 — o que foi feito (homologação)

### 4.1 Objetivo

Provar o CRUD **somente na demo** (`organizations.is_demo = true`), alinhando menu, API
e RLS, **sem alterar produção**.

### 4.2 O que foi executado no banco

| Ordem | Arquivo | O que faz |
|---|---|---|
| 1 | `VERIFY-FASE3-MEDICAO-20261201.sql` | Somente leitura: flags, divergências demo, produção, inventário de policies |
| 2 | `FORWARD-FASE3-HELPERS-20261201.sql` | Cria `user_can_for`, `user_can_any_for`, `user_permissions_for`, `user_alias_slugs`, `app_my_permissions`, `app_unified_replace_access` |
| 3 | `FORWARD-FASE3-BACKFILL-DEMO-20261201.sql` | Para cada membro demo: grava overrides `allow = aliases das chaves pN concedidas`; `deny = o que o perfil concede e não está nas chaves`; guarda backup integral |
| 4 | `FORWARD-FASE3-RLS-DEMO-20261201.sql` | Troca **somente o corpo** de `_rls_demo_allowed(text)`: `pN` passa a perguntar se o usuário tem **qualquer alias CRUD** daquela chave |
| 5 | `VERIFY-FASE3-20261201.sql` | Gate: `membros_divergentes = 0`, backup presente, helper usando CRUD, produção intacta |

**Ponto crucial:** a Fase 3 **não reescreveu nenhuma policy**. As ~40 policies
`D demo ...` continuam chamando `_rls_demo_allowed('p2')`, `('p5')` etc. Só a
implementação do helper mudou. Fora da demo, o helper continua devolvendo `true`,
então **produção não muda**.

Depois houve uma correção específica da demo
(`FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql`): Demonstração/Júllya/Heitor
ficaram com 28 slugs, o snapshot do Marcos com 70 foi mantido, e o `VERIFY` final
fechou `situacao=OK`.

### 4.3 O que mudou no código

| Arquivo | Mudança |
|---|---|
| `lib/permissions.ts` | Mapas `MENU_PERMISSION` (rota → slug), `FLAG_PERMISSION` (flag → slug), `PERMISSION_FLAG` (inverso), `canFromFlags()` |
| `lib/auth.tsx` | Busca `/api/organization/permissions` (`app_my_permissions`). Se `is_demo`, `can(slug)` usa CRUD; se produção, usa flags |
| `components/Sidebar.tsx` | Na demo, o item de menu é decidido por `can()` (CRUD), não pela flag |
| `lib/server-auth.ts` | `serverCan(ctx, slug)`: se `environment !== 'test'`, usa flags; se `test`, usa `user_can_for`. Se a função ainda não existir, cai nas flags (fail-open controlado para não quebrar deploy antes do SQL) |
| `app/api/organization/permissions/route.ts` | Expõe `app_my_permissions` para a sessão |
| `app/api/organization/unified/route.ts` | Ação `replace_access` |
| `app/organizacao/page.tsx` | “Salvar acesso” usa `replace_access`: desmarcar uma chave **remove de verdade** |

### 4.4 O que a Fase 3 já resolve na demo

- O menu mostra **exatamente** os módulos das chaves `pN` marcadas, mesmo que a flag
  global esteja desligada.
- Desmarcar `p2` e salvar remove os itens do menu de verdade (antes, desmarcar não removia).
- Conceder `clients.update` sem `clients.delete` já é respeitado pelo menu e pelas rotas
  que usam `serverCan`.
- Superadmin continua irrestrito.
- A mesma pessoa pode ter conjuntos diferentes em empresas diferentes (overrides têm
  `organization_id`).

### 4.5 O que a Fase 3 **não** resolve (limites documentados)

1. **Produção continua 100% nas flags** `canAccess*`. `serverCan` só consulta CRUD
   quando `environment = 'test'`.
2. **RLS da demo ainda é por chave legada**: conceder `clients.update` sozinho libera
   menu/rota, mas a escrita de clientes no banco ainda depende de `p5`. Policies
   granulares por ação são da 3D.
3. **Botões por ação** (“Novo”, “Editar”, “Excluir”) ainda não usam `useCan`/`BtnAcao`
   em todas as páginas. Isso é a **Frente 5**, não a Fase 3. O caso Heitor só fecha
   completamente com 3D + Frente 5.
4. **Cards do dashboard** (`DashboardCharts`, `DashboardExtraCards`) ainda leem
   `canAccess*` diretamente. Entram na 3D.
5. **Flags e `demo_permissions` não foram removidas** — nem devem ser agora. Ficam
   `deprecated` ao fim da 3D.

### 4.6 Status real

✅ **Fase 3 aplicada com correção demo; `VERIFY-FASE3` final OK.**

Evidências: `membros_divergentes=0`, `helper_usa_crud=true`, `rls_backup=1`,
`backfill_fora_da_demo=0`, `excecao_correcao_20261201.ativa=true`.

---

## 5. Fase 3D — o que é e por que é separada

### 5.1 Objetivo

Fazer o CRUD ser a **única fonte de verdade em produção**, com RLS granular por ação,
e aposentar as flags/`demo_permissions` sem apagar dados.

Ela é separada porque a Fase 3 só provou o modelo na demo. Em produção há:

- muito mais usuários e empresas;
- flags globais que podem divergir do perfil;
- vínculos com `role_id` que precisam estar íntegros;
- RLS permissiva que hoje não barra escrita;
- risco alto de bloqueio em massa se a troca for “big bang”.

### 5.2 As quatro frentes da 3D

#### A) Código: produção passa a ler CRUD

Hoje:

```ts
if (ctx.environment !== 'test') return flagAllows()
// só na demo:
return user_can_for(...)
```

Na 3D:

- `serverCan` deixa de ter o branch de ambiente e usa **sempre** `user_can_for`
  (fail-closed).
- `lib/auth.tsx` deixa de usar `canFromFlags` em produção; `can()` usa sempre o
  conjunto CRUD vindo de `app_my_permissions`.
- `Sidebar`, `dashboard-layout`, guards de rota e `DashboardCharts` passam a usar o
  mesmo `can()`.
- Rotas com `service_role` precisam de `serverCan` explícito, porque **`service_role`
  bypassa RLS**. RLS granular não substitui a checagem no servidor.
- Auditoria de todas as rotas que hoje usam `getSupabaseServer()`/
  `createServiceRoleClient()` e não checam permissão.

#### B) Dados: backfill determinístico de produção

As flags são **globais por usuário**, mas as permissões CRUD são **por empresa**. Para
não mudar comportamento, o backfill precisa replicar o conjunto efetivo das flags em
**todos os vínculos ativos** do usuário:

1. Para cada usuário de produção e cada `user_organizations` ativo:
   - calcular o conjunto desejado a partir das flags
     (`canAccessClients → clients.read`, etc.);
   - comparar com o que o `role_id` concede;
   - gravar `allow` para o que a flag permite e o perfil não dá;
   - gravar `deny` para o que o perfil dá e a flag não permite.
2. Guardar backup integral (ex.: `backup_fase3d_overrides_20261201`).
3. `VERIFY` de equivalência: para cada usuário/empresa, `efetivo CRUD == flags`.
   Gate: **divergências = 0**.
4. Rodar isso **sem mudar o código ainda**. Nenhum comportamento visível muda; é só
   preparação.

Esse é o passo mais delicado. Se o backfill errar, a 3D bloqueia ou amplia acesso.

#### C) Banco: RLS granular por ação

Aqui entra o caso Heitor de verdade:

```sql
-- Exemplo ilustrativo do padrão da 3D
create policy "clients insert com clients.create"
  on public.clients
  as restrictive
  for insert
  to authenticated
  with check (public.user_can('clients.create'));

create policy "clients update com clients.update"
  on public.clients
  as restrictive
  for update
  to authenticated
  using (public.user_can('clients.update'))
  with check (public.user_can('clients.update'));

create policy "clients delete com clients.delete"
  on public.clients
  as restrictive
  for delete
  to authenticated
  using (public.user_can('clients.delete'));
```

Regras:

- **Nunca remover nem reescrever as P0.** As novas são `AS RESTRICTIVE`, somando (AND)
  às permissivas existentes.
- Uma policy por comando: `SELECT`, `INSERT`, `UPDATE`, `DELETE` têm sintaxes diferentes.
- `UPDATE` precisa de `USING` **e** `WITH CHECK`.
- Links públicos/onboarding usam `_rls_access_token()`; precisam continuar funcionando.
- Superadmin continua com bypass.
- `service_role` continua bypassando RLS — por isso a camada A é obrigatória.
- Cuidado com recursão: as tabelas de permissão não podem ter `FORCE ROW LEVEL SECURITY`.
- Performance: `user_can()` é `stable` e `security definer`; as tabelas de permissão
  precisam de índices (`user_organizations(user_id, organization_id)`,
  `user_permission_overrides(user_id, organization_id, permission_slug)`,
  `role_permissions(role_id)`). Sem isso, RLS por linha fica caro.

#### D) Aposentadoria das flags e `demo_permissions`

- Marcar colunas `canAccess*` e a tabela `demo_permissions` como `deprecated` via
  `COMMENT ON`, **sem `DROP`**.
- Parar de ler flags no código.
- Decidir se continua gravando nos dois lados por um período de observação.
  Recomendação: continuar gravando flags por 1 ciclo, só como espelho, e **não** usá-las
  para decidir.
- Só remover colunas/tabelas em uma fase futura, depois de semanas de estabilidade e
  backup.

### 5.3 Dual-read / shadow mode

A 3D não precisa virar a chave de uma vez. O padrão seguro é:

1. **Backfill** produção → CRUD, com equivalência 0.
2. **Shadow**: o código calcula CRUD e flags, mas **decide pelas flags**; registra
   divergências em log/auditoria. Nenhum usuário é bloqueado.
3. **Switch gradual**: uma variável de ambiente ou chave em `system_settings`
   (`permissions_mode = flags|crud`) permite trocar por ambiente/empresa **sem deploy**.
   Rollback = voltar a chave.
4. **Switch total** só depois de dias sem divergência.

### 5.4 Exemplo concreto: Heitor

| Momento | Menu | Botão “Novo Cliente” | API | Banco |
|---|---|---|---|---|
| Hoje (produção) | flag `canAccessClients` | aparece | não checa `clients.create` | RLS permissiva |
| Fase 3 (demo) | CRUD | ainda aparece (Frente 5 pendente) | `serverCan` bloqueia se rota hardened | RLS demo por `p5` |
| Fase 3D + Frente 5 | CRUD | some/desabilita com `useCan` | `serverCan('clients.create')` → 403 | policy `AS RESTRICTIVE` com `clients.create` |

---

## 6. Rollout proposto da 3D (sem big bang)

| Lote | O que fazer | Entregáveis | Gate |
|---|---|---|---|
| **0** | Medição somente leitura | `VERIFY-FASE3D-MEDICAO-20261201.sql`: usuários/empresas de produção, flags vs CRUD, `role_id` nulos, policies por tabela, rotas service_role sem guard | `medicao=OK`; nenhuma escrita |
| **1** | Backfill produção | `FORWARD-FASE3D-BACKFILL-PROD` + backup + `VERIFY` de equivalência + `ROLLBACK` | `divergencias=0`; comportamento ainda flags |
| **2** | Shadow/dual-read | Código calcula CRUD e compara com flags; loga divergência; decide por flags | 0 divergências por N dias |
| **3** | Switch do servidor | `serverCan` sempre CRUD; flag `permissions_mode`; guard em todas as rotas service_role | Piloto em 1 empresa; depois geral |
| **4** | RLS granular — grupo 1 | `clients`, `contracts` (caso Heitor) `AS RESTRICTIVE` insert/update/delete | Heitor recebe 403 ao tentar criar; leitura intacta |
| **5** | RLS granular — demais grupos | processos, documentos, financeiro, prazos, publicações, usuários, configurações, auditoria | Cada grupo com `VERIFY` e rollback próprios |
| **6** | UI por ação (Frente 5) | `useCan`, `BtnAcao`, guards em `/clientes`, `/contratos`, `/processos`, etc. | Botão some/desabilita; sem 403 inesperado |
| **7** | Depreciação | `COMMENT ON` flags/`demo_permissions`; parar leitura; manter escrita espelho | Nenhum código lendo flags; docs atualizados |

Cada lote segue o padrão já usado:

```
MEDIÇÃO (read-only) → FORWARD → VERIFY (gate) → observação → próximo lote
                         ↓
                      ROLLBACK (se gate falhar)
```

O agente **não executa SQL**; prepara os arquivos e o usuário roda no SQL Editor.

---

## 7. Riscos e mitigações

| Risco | Severidade | Mitigação |
|---|---|---|
| Backfill errado bloquear/ampliar produção | Alta | Medição + backup + equivalência 0 + shadow antes do switch |
| RLS recursiva ou lenta | Alta | `security definer`, `stable`, índices, proibição de `FORCE RLS` nas tabelas de permissão |
| `service_role` bypassar RLS | Alta | Toda rota sensível com `serverCan`; auditoria de rotas |
| Menu/rota/RLS divergirem de novo | Alta | Um único helper (`user_can`/`user_can_for`) em todas as camadas |
| `role_id` nulo em vínculo | Alta | Medição bloqueia lote 1 se houver nulo; corrigir antes |
| Flags globais vs permissões por empresa | Média | Backfill replica o conjunto global em todos os vínculos ativos |
| Perda de acesso legado | Média | `permission_aliases` + flags mantidas + rollback por lote |
| Botão visível que a API bloqueia | Média | Frente 5 junto da 3D, não depois |
| Deploy sem SQL / SQL sem deploy | Média | Ordem documentada e fallback de função ausente |

---

## 8. Critérios de aceite da 3D

1. Todo usuário de produção tem `efetivo CRUD == flags` antes do switch
   (`divergencias=0`).
2. `serverCan` não tem mais branch de ambiente; produção decide por CRUD.
3. Nenhuma P0 removida; todas as policies novas são `AS RESTRICTIVE`.
4. `clients.update` sem `clients.delete` funciona no menu, na rota **e** no banco.
5. Heitor (leitura em Clientes) recebe 403 ao tentar criar/editar/excluir, em qualquer
   camada.
6. Link público/onboarding continua funcionando.
7. Superadmin continua irrestrito.
8. Rollback de cada lote restaura o comportamento anterior sem novo deploy.
9. Flags e `demo_permissions` marcadas `deprecated`, sem `DROP`.
10. pgTAP/VERIFY por lote `OK`; documentação atualizada.

---

## 9. Onde estamos e próximo passo

- **Fase 3:** aplicada na demo, `VERIFY-FASE3` final `OK`. Produção intocada.
- **Fase 3D:** **não iniciada**. Não existe SQL de backfill de produção, nem policies
  granulares, nem código sem o branch de ambiente.
- **Frente 5 (UI por ação):** pendente; `useCan`/`BtnAcao` ainda não existem no repo.
  É complementar à 3D, não opcional para fechar o caso Heitor.
- **E2E 9.5:** ✅ validado em 02/12 (positivo com superadmin e negativo com Heitor → 403); correções `check-deadlines`/`storage-policy` deployadas em `db7d1cb`.

Sequência recomendada:

1. **Frente 5** mínima em Clientes/Contratos (para o usuário não ver botão que vai dar 403).
2. **3D Lote 0** (medição read-only de produção), depois backfill e shadow.

Primeiro artefato seguro da 3D: `VERIFY-FASE3D-MEDICAO-20261201.sql` — só leitura,
sem alterar nada. Ele responde: quantos usuários/empresas de produção existem, quais
flags cada um tem, onde o CRUD divergiria, quais `role_id` estão nulos, quais tabelas
têm RLS permissiva e quais rotas service_role estão sem `serverCan`.

---

## 10. Referências

- `docs/ESTADO-ATUAL-20261201.md` — fonte de verdade geral.
- `docs/PLANO-MODULO-USUARIOS-EMPRESAS-PERMISSOES-20261201.md` — plano original.
- `docs/RUNBOOK-FASE3-20261201.md` — o que a Fase 3 fez e limites.
- `docs/DOC-CORRECAO-PERMISSOES-CRUD-SISTEMA.md` — justificativa de RLS granular.
- `docs/FORWARD-FASE3-HELPERS-20261201.sql` — helpers.
- `docs/FORWARD-FASE3-BACKFILL-DEMO-20261201.sql` — backfill demo.
- `docs/FORWARD-FASE3-RLS-DEMO-20261201.sql` — helper de RLS da demo.
- `docs/VERIFY-FASE3-20261201.sql` — gates.
- `docs/FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` — correção demo.
- `lib/permissions.ts`, `lib/auth.tsx`, `lib/server-auth.ts` — código da Fase 3.
- `app/api/organization/permissions/route.ts` — `app_my_permissions`.
- `app/organizacao/page.tsx` — aba Acesso com `replace_access`.
