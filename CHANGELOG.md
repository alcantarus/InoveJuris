# Changelog

Todas as mudanças notáveis neste projeto são documentadas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o versionamento adere ao [Semantic Versioning](https://semver.org/lang/pt-BR/).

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
