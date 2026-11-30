# Runbook — Admin concede homologação e superadmin não é rebaixado

**Data:** 02/12/2026
**Arquivos:** `FORWARD-ADMIN-TESTENV-20261202.sql` (nome mantido)
**Função alterada:** `public.app_admin_save_user(uuid,jsonb)`

## Dois defeitos, uma função

### 1. Admin da empresa não podia conceder homologação

`Somente superadministradores podem conceder acesso a canAccessTestEnv.`

A função restringia 5 flags a superadmin. `canAccessTestEnv` saía da lista:
homologação é o ambiente de trabalho do admin da empresa.

Continuam restritas a superadmin:
`canAccessUsers`, `canAccessSettings`, `canAccessAudit`, `canAccessProdEnv`.

### 2. "Salvar" rebaixava superadmin

O formulário do `/organizacao` envia `is_superadmin: false` em toda edição.
Ao editar Administrador ou Anderson, o `UPDATE` gravava `false` e derrubava o
acesso — foi o que aconteceu: a consulta mostrava `true` e, depois de uma
edição, o VERIFY mostrou `false`.

Agora, **se o usuário já é superadmin, `is_superadmin` permanece `true`**.
Rebaixar de fato exige comando direto no banco (não há UI para isso).

## Ordem

1. `docs/VERIFY-ADMIN-TESTENV-20261202.sql`
   - Antes: `test_env_restrita = true`, `protege_superadmin = false`,
     `medicao = PENDENTE`.
2. `docs/FORWARD-ADMIN-TESTENV-20261202.sql` → esperado `COMMIT`.
   - Aborta se a definição atual não for a esperada.
3. Mesmo VERIFY:
   - `test_env_restrita = false`, `outras_restritas = true`,
     `protege_superadmin = true`, `medicao = OK`.

**Rollback:** `docs/ROLLBACK-ADMIN-TESTENV-20261202.sql`
(devolve a versão anterior: homologação restrita e rebaixamento possível).

## Cuidado até aplicar

Enquanto este FORWARD não rodar, **não edite Administrador nem Anderson** em
`/organizacao`: a tela publicada ainda envia `is_superadmin: false` e o banco
ainda aceita. Depois do FORWARD, essa edição é inofensiva.

## Validação

1. Admin **não-superadmin** adiciona/edita membro em empresa de homologação:
   salva sem o erro de `canAccessTestEnv`.
2. Editar Administrador (nome/perfil) e salvar: continua superadmin; produção e
   homologação seguem liberadas.
3. Admin tentando ligar produção para alguém: banco recusa (regra mantida).

## Interação com o trigger de ambiente

`trg_enforce_superadmin_env` (do FORWARD-ACESSO-IRRESTRITO) força
`canAccessProdEnv`/`canAccessTestEnv = true` para qualquer superadmin. Este
FORWARD garante que ninguém deixa de ser superadmin por um "Salvar". As duas
proteções se complementam.
