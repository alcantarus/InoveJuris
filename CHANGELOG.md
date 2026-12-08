# Changelog

Todas as mudanças notáveis neste projeto são documentadas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o versionamento adere ao [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Não lançado]

### Adicionado

- **Central de Acessos v2** (`/auditoria` → "Acessos do Sistema"): trilha append-only encadeada por hash (`access_events`), multiambiente (produção + homologação na mesma tela), multiempresa com escopo por permissão, eventos de login/logout/falha/troca de ambiente/troca de empresa/dispositivo/impersonação, localização por headers da Vercel, exportação CSV e verificação de integridade. Migração idempotente em `supabase/migrations/20261208130000_access_center_v2.sql` e documentação em `docs/ACCESS-CENTER-V2.md`.

- **Retenção de sessões de usuário**: terceiro alvo da Central de Retenção (`user_sessions`, padrão 90 dias, mínimo 30), apagando apenas sessões já encerradas/expiradas — sessões ativas nunca são tocadas. Migração `supabase/migrations/20261208200000_retention_user_sessions.sql`.

- **Central de Retenção & Expurgo (LGPD)** em Configurações → Sistema & Banco de Dados: limpeza padronizada de `audit_logs` e de `access_events`, com prévia obrigatória, escopo por empresa/ambiente, confirmação por digitação, permissão `audit.delete` e registro do próprio expurgo na trilha (`retention_purged`). Migração `supabase/migrations/20261208160000_retention_center.sql` e documentação em `docs/RETENTION-CENTER-LGPD.md`.

## [2.0.0] - 2026-12-06

### Adicionado

- Identidade visual **SYNAPSE**: gradientes azul→ciano, cards claros com borda `#e3e8f2` e acabamento mais limpo nas telas de Login e Sobre.
- Versionamento automático derivado do Git: `lib/version.ts` é gerado por `scripts/sync-version.mjs` (`MAJOR.MINOR` do `package.json`, `PATCH` = número de commits, hash curto e data do build).
- Exibição discreta da versão no rodapé do Login e na tela Sobre (versão, build e data em pt-BR).
- `CHANGELOG.md` para registrar a evolução do projeto.

### Alterado

- Tela Sobre redesenhada: cabeçalho em gradiente com logo do escritório, badge de versão, pill de ambiente (Produção/Homologação), cards de Processos, Financeiro e Clientes com ícones em chip gradiente, além dos cards de licença, desenvolvedor e suporte técnico.
- Rodapé da tela Sobre passa a mostrar versão, hash do build e data em fonte mono.
- `package.json` promovido para `2.0.0`, com os scripts `version:sync` e `prebuild` para manter a versão sincronizada antes de cada build.
