# Evidência — Lote 3: medição de produção

**Data da medição:** 03/12/2026 10:46 UTC  
**Script:** `docs/VERIFY-FASE3D-LOTE3-MEDICAO-PROD-20261203.sql`  
**Modo:** somente leitura (`begin` + `rollback`)  
**Resultado:** `situacao = OK`

---

## 1. Resultado resumido

| Item | Valor |
|---|---|
| Helpers | `user_can_for=true`, `user_permissions_for=true`, `app_my_permissions=true` |
| Organizações | total `2` (demo `1`, produção `1`) |
| Usuários | total `6`, ativos `4`, superadmins `2` |
| Membership | total `9`, ativos `8` |
| `role_id` nulo | `0` |
| `role_id` nulo em vínculo ativo | `0` |
| `role_key` inválido | `0` |
| Ativos sem membership | `0` |
| Vínculos órfãos | `org_invalida=0`, `user_invalido=0` |
| Catálogo | `81` permissões (`58` CRUD), `7` perfis, `252` vínculos perfil×permissão |
| Flag legada `canAccessFinance` | `3` usuários ainda com valor verdadeiro |

## 2. Decisão flags × CRUD em produção

```json
{
  "membros_producao": 0,
  "usuarios_producao": 0,
  "decisoes_avaliadas": 0,
  "flag_true": 0,
  "crud_true": 0,
  "perderiam": 0,
  "ganhariam": 0,
  "divergentes": 0,
  "usuarios_perderiam": 0,
  "usuarios_ganhariam": 0
}
```

Listas `por_slug`, `por_perfil`, `por_categoria` e `lista_divergentes` vieram vazias.

## 3. Gates

| Gate | Resultado |
|---|---|
| `pode_iniciar_shadow` | `true` |
| `pode_switch_crud` | `true` |
| `situacao` | `OK` |

## 4. Interpretação

- **Não há membro ativo não-superadmin na organização de produção.** Os 4 usuários ativos são 2 superadmins + 2 não-superadmins que só têm vínculo ativo na demo.
- Portanto, o switch de produção para CRUD **não bloquearia nenhum usuário comum hoje**: superadmins continuam com bypass.
- A contrapartida é que **o modo shadow não terá amostra real de produção** enquanto não existir um membro não-superadmin ativo na organização de produção.
- O gate técnico está liberado, mas a matriz de perfis de produção ainda precisa ser validada para o futuro: quando o primeiro usuário comum for criado, ele já nascerá governado pelo CRUD.
- `canAccessFinance` é legado e não é usado por `canFromFlags` (`receivables.read` usa `canAccessReceivables`). Pode ser depreciada no futuro, sem pressa.

## 5. Recomendações do próprio VERIFY

1. Validar a matriz de perfis (Lote 1B/1C) antes do switch, já que produção não tem membros para medir equivalência.
2. Confirmar se a flag legada `canAccessFinance` pode ser depreciada.

## 6. Próximos passos

1. Validar a matriz de perfis de produção (contagem por perfil × chaves esperadas) em um VERIFY read-only próprio.
2. Preparar o patch de `PERMISSIONS_MODE` com default `flags` (feito no código, não commitado).
3. Fazer a janela de shadow apenas quando houver um membro não-superadmin ativo em produção, ou aceitar a validação já feita em homologação e ir direto ao switch controlado.
4. Auditar as ressalvas de granularidade de rotas `service_role` registradas em `docs/AUDITORIA-ROTAS-SERVICE-ROLE-LOTE3-20261203.md`.

## 7. Observação operacional

Nenhum SQL foi executado pelo agente. A linha JSON foi fornecida pelo usuário após rodar o script no SQL Editor. Nenhum commit/push/deploy foi feito para esta evidência.
