# Organização — áreas do admin e Convites (fidelidade ao mockup, 16/12/2026)

## Áreas do admin ("0 de 6 áreas")
Causa: `app/api/organization/overview/route.ts` não tratava
`users.is_superadmin` nem `role_key='admin'`; o modo caía em `selected`
com 0 grants. Agora superadmin e admin recebem `access_mode='all_enabled'`,
`areas_granted` = total habilitado e `areas_granted_names` com os nomes,
sempre com `environment` (production/test) + `organization_id` explícitos.

Para o admin, a exibição **pressupõe o backfill aplicado** (é o banco que
as demais telas leem). Sem ele, o payload traz `warnings` e
`areas_pending_backfill=true` por vínculo. Ordem para Al executar:

1. `SQL-ORGANIZACAO-AREAS-ADMIN-VERIFY-20261216.sql` (só leitura)
2. `SQL-ORGANIZACAO-AREAS-ADMIN-FORWARD-20261216.sql` (idempotente; só
   vínculos admin ativos existentes, nos dois ambientes; salva o modo
   anterior em `_organizacao_areas_admin_backup_20261216`)
3. VERIFY de novo — esperado `admin_sem_all_enabled = 0` em production e test.
Rollback: `SQL-ORGANIZACAO-AREAS-ADMIN-ROLLBACK-20261216.sql`.

## Convites
- Indicadores: Aguardando aceite / Expirados / Aceitos (+ Total).
- Cartões também no desktop (tabela antiga removida); ações com rótulo.
- Copiar link, WhatsApp e e-mail só enquanto aguarda aceite; convite
  expirado ganha **Renovar** (tenta reenvio; se a RPC recusar, cria novo
  reaproveitando e-mail/perfil/organização/telefone, validade 15 dias).
- Validade padrão mudou de 7 para **15 dias (o usual)**; opções 1/7/15/30.
- Perfil vem dos perfis reais (`roles`, pelo ambiente da organização);
  sem leitura, cai nos perfis prontos. Financeiro e Somente leitura ainda
  compartilham o cargo legado `viewer` — a tela avisa, não é silencioso.
- Rótulo "Organização"; cargo sem perfil aparece traduzido, nunca o
  `role_key` cru. Revogar/excluir já confirmavam em modal Synapse (mantido).
