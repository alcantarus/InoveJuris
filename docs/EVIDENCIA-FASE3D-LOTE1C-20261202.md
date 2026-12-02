# Evidência — Fase 3D / Lote 1C (02/12/2026)

**Status:** ✅ **Executado e verificado.**
**Arquivos:** `FORWARD`, `VERIFY` e `ROLLBACK` `-FASE3D-LOTE1C-PROCESSOS-20261202.sql`.
**Ambiente:** SQL Editor do Supabase (banco único; `production`/`test` são valores de `environment`).

## 1. O que o lote fez

Adicionou **uma linha** em `role_permissions`:

| Perfil | Chave | Efeito |
|---|---|---|
| Estagiário (production) | `processes.update` | “Editar processos” |

Não concede `processes.create` nem `processes.delete`. Nenhuma policy, flag, empresa ou usuário foi alterado. Homologação (`environment='test'`) e Administrador não foram tocados.

## 2. Resumo do FORWARD

| Perfil | Chave |
|---|---|
| Estagiário | `processes.update` |

## 3. JSON do VERIFY (somente leitura)

```json
{
  "etapa": "FASE3D_LOTE1C_VERIFY",
  "situacao": "OK",
  "medido_em": "2026-12-02T04:38:18.49489+00:00",
  "estagiario": [
    {
      "name": "Estagiário",
      "total_keys": 26,
      "processes_read": true,
      "processes_create": false,
      "processes_delete": false,
      "processes_update": true
    }
  ],
  "adicionadas": [
    { "slug": "processes.update", "perfil": "Estagiário" }
  ],
  "somente_leitura": true,
  "adicionadas_total": 1,
  "outros_perfis_tocados": 0
}
```

## 4. Gates

| Gate | Esperado | Resultado |
|---|---|---|
| `situacao` | OK | **OK** ✅ |
| `adicionadas_total` | 1 | **1** ✅ |
| `outros_perfis_tocados` | 0 | **0** ✅ |
| `estagiario[0].total_keys` | 26 (25 + 1) | **26** ✅ |
| `processes_read` | true | **true** ✅ |
| `processes_update` | true | **true** ✅ |
| `processes_create` | false | **false** ✅ |
| `processes_delete` | false | **false** ✅ |

## 5. Matriz de produção após 1B + 1C

| Perfil | Total | Ler | Criar | Editar | Excluir |
|---|---|---|---|---|---|
| Administrador | 78 | 19 | 16 | 14 | 6 |
| Advogado | 41 | 14 | 8 | 7 | 0 |
| Estagiário | **26** | 10 | 2 | **3** | 0 |
| Secretária | 13 | 5 | 0 | 3 | 0 |
| Financeiro | 8 | 4 | 0 | 0 | 0 |

## 6. Rollback

`ROLLBACK-FASE3D-LOTE1C-PROCESSOS-20261202.sql` remove **somente** a linha inserida por este lote, usando a auditoria `backup_fase3d_lote1c_added_20261202`.

## 7. Observação de runtime e limite da UI

- Em produção, `serverCan` ainda lê as flags `canAccess*` até o switch (Lote 3); o 1C **prepara o dado** que valerá nessa virada.
- A concessão é por **perfil** (todos os estagiários de produção). Para conceder a **uma pessoa**, o caminho continua sendo a matriz do assistente (override por pessoa).
- A permissão só vira tranca visível/real com **Frente 5** (`useCan`/`BtnAcao`), **Lote 2** (RLS restritiva) e **Lote 3** (switch).
