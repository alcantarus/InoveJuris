# Evidência — Segurança: proteção de vínculo de superadmin

**Data:** 02/12/2026  
**Ambiente:** Supabase SQL Editor (produção/homologação, banco único)  
**Bug:** usuário Marcos (homologação) conseguiu revogar vínculo de administrador/superadmin em `/organizacao`.

## Causa raiz

`app_org_remove_member` (e RPCs irmãs) autorizavam admin da organização e só protegiam “último admin da empresa” por `role_key`, sem verificar `users.is_superadmin` do alvo. A rota `POST /api/organization/members` ação `remove` também não tinha guarda de alvo superadmin.

## Correção aplicada

### SQL (aplicado pelo usuário)
- `docs/FORWARD-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` — backup + recriação de 7 funções.
- `docs/VERIFY-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` — leitura.
- `docs/ROLLBACK-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` — restaura backup.

### VERIFY (retornado pelo usuário)
```json
[
  {
    "situacao": "OK",
    "backup_rows": 7,
    "funcoes_encontradas": 7,
    "funcoes_com_guarda": 6,
    "access_expoe_superadmin": 1
  }
]
```

### Código (repo local, validado; commit/push/deploy pendentes de autorização)
- `app/api/organization/members/route.ts`: defesa em profundidade em `update_role` e `remove` (403 se alvo superadmin e chamador não-superadmin).
- `app/organizacao/page.tsx`: `Member.is_superadmin`; oculta “Editar/Revogar” para alvo superadmin quando usuário atual não é superadmin.

Validação local: `npx tsc --noEmit` exit 0; `npm run build` exit 0 (20/20).

## Funções protegidas

| Função | Guarda |
|---|---|
| `app_org_remove_member` | alvo superadmin só por superadmin |
| `app_org_update_member_role` | alvo superadmin só por superadmin |
| `app_org_invite_member` | alvo superadmin só por superadmin |
| `app_unified_set_member_profile` | alvo superadmin só por superadmin |
| `app_unified_set_access` | alvo superadmin só por superadmin |
| `app_unified_replace_access` | alvo superadmin só por superadmin |
| `app_unified_access` | expõe `is_superadmin` no payload |

## Testes pendentes

- [ ] Negativo: Marcos (homologação, não-superadmin) tenta revogar/editar Administrador ou Anderson → 403/mensagem; botão oculto.
- [ ] Positivo: superadmin revoga/edita membro normal; regra “último admin da empresa” continua funcionando.
- [ ] Pós-deploy: confirmar que UI oculta botão para alvo superadmin.