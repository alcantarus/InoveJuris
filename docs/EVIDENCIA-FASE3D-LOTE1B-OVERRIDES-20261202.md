# Evidência — Fase 3D / Lote 1B-OVERRIDES (02/12/2026)

**Status:** ✅ **Executado e verificado.**
**Arquivos:** `FORWARD`, `VERIFY` e `ROLLBACK` `-FASE3D-LOTE1B-OVERRIDES-20261202.sql`.
**Ambiente:** SQL Editor do Supabase (banco único; `production`/`test` são valores de `environment`).

## 1. O que o lote fez

1. **Backup** dos overrides órfãos de empresas não-demo em `backup_fase3d_lote1b_overrides_20261202`.
2. **Backup** das definições originais de `user_can`, `user_can_for` e `user_permissions_for` em `backup_fase3d_lote1b_fn_defs_20261202`.
3. **Remoção** dos overrides de empresas não-demo cujo usuário não tem vínculo ativo (`user_organizations.is_active`).
4. **Endurecimento** dos helpers: override só é considerado quando existe vínculo ativo naquela empresa.
   - `user_can_for` → só lê overrides se houver `role_id` ativo;
   - `user_permissions_for` → sem vínculo ativo retorna `{}`;
   - `user_can` → mesma regra (usado pela RLS da demo).

Nada de policy, flag, empresa, perfil ou usuário foi alterado.

## 2. Resumo do FORWARD

| Item | Resultado | Esperado |
|---|---|---|
| `overrides_orfaos_backupados` | 5 | 5 ✅ |
| `overrides_orfaos_restantes` | 0 | 0 ✅ |
| `funcoes_backupadas` | 3 | 3 ✅ |

Os 5 overrides eram do **user 80 (Heitor)** na produção (Alcântara Advocacia), que tem vínculo `is_active=false`.

## 3. JSON do VERIFY (somente leitura)

```json
{
  "etapa": "FASE3D_LOTE1B_OVERRIDES_VERIFY",
  "situacao": "OK",
  "medido_em": "2026-12-02T04:35:52.816713+00:00",
  "funcoes_ok": 3,
  "teste_orfao": {
    "user_id": 80,
    "prod_keys": [],
    "demo_keys_qtd": 28,
    "demo_clients_read": true,
    "demo_membro_ativo": true,
    "prod_clients_read": false
  },
  "somente_leitura": true,
  "backup_capturado": 5,
  "funcoes_endurecidas": [
    { "ok": true, "funcao": "user_can" },
    { "ok": true, "funcao": "user_can_for" },
    { "ok": true, "funcao": "user_permissions_for" }
  ],
  "overrides_demo_total": 272,
  "overrides_producao_total": 0,
  "orfaos_producao_restantes": 0
}
```

## 4. Gates

| Gate | Esperado | Resultado |
|---|---|---|
| `situacao` | OK | **OK** ✅ |
| `backup_capturado` | 5 | **5** ✅ |
| `orfaos_producao_restantes` | 0 | **0** ✅ |
| `overrides_producao_total` | 0 | **0** ✅ |
| `overrides_demo_total` | 272 (intacto) | **272** ✅ |
| `funcoes_ok` | 3 | **3** ✅ |
| `teste_orfao.prod_clients_read` | false | **false** ✅ |
| `teste_orfao.demo_membro_ativo` | true | **true** ✅ |
| `teste_orfao.demo_keys_qtd` | 28 | **28** ✅ |

**Leitura:** o usuário que tinha override órfão deixou de receber a chave em produção (`prod_keys=[]`, `prod_clients_read=false`), mas **continua com os 28 acessos na demo** porque lá tem vínculo ativo. A demo permaneceu com os 272 overrides.

## 5. Rollback

`ROLLBACK-FASE3D-LOTE1B-OVERRIDES-20261202.sql`:

1. restaura as 3 funções exatamente como estavam (via `pg_get_functiondef` do backup);
2. devolve os 5 overrides removidos.

## 6. Observação de runtime

Este lote **não muda o comportamento de produção hoje**: `serverCan` ainda usa as flags `canAccess*` enquanto `environment !== 'test'` (switch previsto no Lote 3). A limpeza elimina o passivo que passaria a valer no switch.
