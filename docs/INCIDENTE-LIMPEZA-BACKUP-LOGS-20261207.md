# Incidente · limpeza das tabelas de backup · 07/12/2026

## O que aconteceu

Na limpeza das tabelas internas de backup/snapshot (83 removidas), o script
selecionou por padrão de nome (`backup_*`, `_*`) e incluiu por engano duas
tabelas operacionais:

- `backup_logs` — histórico real dos backups;
- `backup_logs_lixeira_20261205` — cópia de registros antigos movidos em 05/12.

## Como foi detectado

A rota `/api/backup/history` passou a responder **HTTP 500** (consulta a
`backup_logs` falhando), reportada pelo usuário.

## Recuperação

- Dump completo anterior à limpeza: `C:\Backups\db-antes-limpeza-backups-20261207.dump`.
- Restauração seletiva: `pg_restore -d <banco> -t backup_logs -t backup_logs_lixeira_20261205 --no-owner --no-privileges`.
- Resultado: **39 linhas** em `backup_logs` e **13** em `backup_logs_lixeira_20261205`.
- Endurecimento reaplicado: RLS habilitado nas duas e `revoke all` de `anon`/`authenticated` (0 grants restantes).

## Prevenção

1. Antes de qualquer remoção em massa: gerar dump e **manter fora do diretório de trabalho** (o dump foi movido para `C:\Backups`).
2. Excluir por **lista explícita revisada** (nunca só por prefixo) e cruzar com as tabelas referenciadas pelo código do app.
3. Verificação pós-remoção: comparar as tabelas do dump com o banco (feita aqui) e conferir as rotas que as usam.
4. O catálogo rico de backups (`system_settings.backup_catalog`) não foi afetado.
