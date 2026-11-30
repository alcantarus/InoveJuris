# Runbook — Alterar o perfil de um vínculo (`/organizacao`)

**Data:** 01/12/2026
**Sintoma:** em "Empresas → Editar", trocar o perfil e salvar não muda nada.
**Sintoma 2:** "Para mover a pessoa para outra empresa, use a aba Empresas."
aparece sem a pessoa ter mudado de empresa.

## Causa

1. **O perfil nunca era enviado.** O `saveAll` gravava nome/e-mail/flags e as
   exceções de acesso, mas não tocava em `user_organizations.role_id` — a coluna
   que a coluna "Perfil" da tabela lê (`roles.name`).
2. **A RPC antiga mexia no campo errado.** `app_org_update_member_role` altera
   só `role_key` (cargo grosso: admin/lawyer/assistant/viewer), não o `role_id`.
3. **A mensagem de "outra empresa" era um falso positivo.** O formulário
   guardava a empresa de `selectedCompany` do momento em que o assistente abria
   e depois comparava com a `selectedCompany` já atualizada (o
   `setSelectedCompany` é assíncrono). Ao abrir por "Pessoas", a comparação
   falhava sempre.

## Correções no código (já aplicadas, sem SQL)

- `saveAll` envia `set_member_profile` com o `role_id` escolhido.
- Perfil em edição vem de `member.role_id` (não do primeiro perfil da lista).
- A empresa do vínculo é fixada ao abrir (`editingCompanyId`); a etapa 2 mostra
  a empresa como leitura, sem o seletor.
- A comparação frágil que gerava a mensagem foi removida.
- Perfil recém-criado: o `id` retornado por `save_profile` passa a ser usado.
- Se o perfil não mudou, nenhuma escrita/auditoria é feita.

## SQL (aplicar nesta ordem)

1. **Medição** — `docs/VERIFY-PERFIL-VINCULO-20261201.sql`
   - Seção 2: vínculos ativos **sem perfil** (`role_id` nulo).
   - Seção 3: vínculos em que o **nome do perfil contradiz o cargo**
     (`role_key`) — resquício da RPC antiga.
   - Antes do FORWARD, `rpc_existe = false` e `medicao = PENDENTE`.
2. **Forward** — `docs/FORWARD-PERFIL-VINCULO-20261201.sql`
   - Cria `app_unified_set_member_profile(uuid,bigint,uuid,bigint)`.
   - Grava `role_id` (perfil) e `role_key` (cargo) coerentes; prefere o perfil
     do ambiente da empresa; bloqueia rebaixar o último admin; audita.
   - Esperado: `COMMIT`.
3. **Verificação** — rode o mesmo VERIFY; agora `rpc_existe = true` e
   `authenticated_executa = true`.

**Rollback:** `docs/ROLLBACK-PERFIL-VINCULO-20261201.sql`
(dropa só a função; não desfaz perfis já gravados nem auditoria).

## Validação funcional

1. Empresas → escolher a empresa → "Editar" em uma pessoa.
2. Etapa 2 deve mostrar a empresa como texto (sem seletor).
3. Etapa 3 → trocar o perfil → avançar → "Salvar".
4. A coluna "Perfil" da tabela muda, e o número de chaves acompanha o perfil.
5. Reabrir a edição: o perfil escolhido aparece selecionado.

## Limite conhecido

- A tela antiga "Membros da Empresa" (se ainda estiver acessível por URL)
  continua usando `app_org_update_member_role`, que altera só o `role_key`.
  Use `/organizacao` para trocar o perfil.
- Vínculos com `role_id` nulo (listados na seção 2) **não** são corrigidos em
  massa por este FORWARD: abra a pessoa e salve com o perfil desejado. Se
  preferir um backfill único (`role_key` → perfil do ambiente), é um passo de
  dados separado, com backup próprio.
