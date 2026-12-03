# Evidência — Fase 3D Lote 3: corte CRUD em produção

**Data:** 03/12/2026  
**Status:** corte executado em produção com `PERMISSIONS_MODE=crud`; smoke pós-corte sem intercorrências reportadas.

## Gates SQL (executados pelo usuário no SQL Editor)

- `FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql`: executado.
- `VERIFY-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql`: OK (`catalogo` 15/15 `existe=true`, `paridade_pendente=[]`).
- `FORWARD-FASE3D-LOTE3-APERTO-DELETE-20261203.sql`: executado (9 grants `*.delete` removidos de perfis não-admin).
- `VERIFY-FASE3D-LOTE3-APERTO-DELETE-20261203.sql`: OK (`delete_fora_admin=[]`, `admin_deletes` intactos).
- `VERIFY-FASE3D-LOTE3-MATRIZ-PERFIS-PROD-20261203.sql`: `situacao=OK`, `perfis_total_ok=5`, `perfis_acoes_ok=5`, `delete_fora_admin_total=0`, `regressoes_total=0`, `membros_producao=0`.

## Deploys Vercel (produção)

- Flags inicial: `dpl_7tjYEVfThhjcYtPM7WboUXfKXiRj` — READY, https://inove-juris.vercel.app
- Shadow: `PERMISSIONS_MODE=shadow` configurado; redeploy `dpl_BUPoxfkteb6AtQr9ntkWdqQsWhD6` — READY.
- CRUD (corte): `PERMISSIONS_MODE=crud` configurado; redeploy `dpl_6QcitLbKmjy3Mahmqu4RmzLnQMP8` — READY.

## Smoke

- Smoke em `flags`: OK (reportado pelo usuário).
- Smoke pós-`crud`: OK, sem intercorrências reportadas pelo usuário.

## Observações

- `membros_producao=0` limitou sinal real de shadow em perfis não-admin.
- Rollback operacional: voltar `PERMISSIONS_MODE=flags` e redeployar.
- Rollback SQL granular: `ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` e `ROLLBACK-FASE3D-LOTE3-APERTO-DELETE-20261203.sql`.
- RLS restritiva de produção (Fase D) permanece pendente conforme plano.