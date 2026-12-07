# Checkpoint · 07/12/2026 · RBAC/RLS fechados, segurança e padronização

> Substitui `docs/ESTADO-ATUAL-20261203.md` como checkpoint operacional.
> Histórico detalhado anterior permanece nos documentos citados.

## Entregas concluídas

| Área | Entrega | Commit |
|---|---|---|
| Recibos | Logomarca no recibo (PDF/PNG), cabeçalho aprovado, PDF sem retângulo preto e botão Compartilhar (Web Share API) | `975d365` |
| Notificações | Ações Lido + Lixeira sempre visíveis | `7020d20` |
| Convites | Tabela `member_invites`, 7 RPCs, aceite por link `/convite/<token>`, envio por e-mail/WhatsApp, migração do localStorage | `7aa0733` |
| Botões | Família única SYNAPSE (~583 botões, 90 arquivos importando `lib/button-styles`) | `efb61f5`, `4b34d8d`, `a8eae86`, `30bc5ba` |
| RBAC (UI) | 59 ações mutáveis em `BtnAcao` | `dbe14f6`, `cd7bed3` |
| RLS | Consolidação: 144/144 tabelas com RLS, 464 policies, 0 permissivas, 83 tabelas internas revogadas de anon | `edfd34c` |
| Legado | `canAccess*` removido do payload, do código e do banco (backup em `backup_users_canaccess_20261207`); flags/modos `flags`/`shadow` eliminados | `293d61c`, `6865919` |
| Multi-tenant | Inventário, revisão de IDOR, cenário de 2 tenants em homologação: 0 vulnerabilidades; limpeza verificada | `fdb00dd`, `bc91ad7` |
| Dependências | `npm audit`: 1 crítica + 3 altas de runtime corrigidas (cross-spawn, dompurify, adm-zip, nodemailer, archiver, postcss) | `056780b` |

## Verificações de referência

- `tsc --noEmit`: 0 erros.
- ESLint: sem regressões (20 erros/10 avisos pré-existentes).
- 49 scripts `VERIFY-FASE3D-*.sql`: 49/49 OK (transação revertida).
- `next build`: OK.
- Produção: https://inove-juris.vercel.app

## Pendências

| # | Item | Estado / decisão |
|---|---|---|
| 1 | **MFA configurável** | Desenho aprovado: 100% opcional (inclusive superadmin), chave “Exigir MFA” por usuário em **Usuários**, gestão da própria MFA em **Configurações → Segurança & Acessos**. A implementar. |
| 2 | **Monitoramento/alerta** | Não iniciado (Sentry/uptime/alertas de 401-403 e falha de backup). |
| 3 | **Testes automatizados** | Plano apresentado (Vitest + integração + Playwright + CI). Aguarda decisão de ferramenta/cobertura. |
| 4 | **Backup externo / DR (Passo 11)** | Adiado por decisão do usuário. |
| 5 | **Pen test externo** | Escopo pronto em `docs/PENTEST-MULTITENANT-20261207.md`; depende de contratação. |
| 6 | **Fase E (observação)** | Em andamento com uso real. Validados: troca de ambiente (incidente não reproduzido), onboarding, portal do indicador. Faltam: 403 inesperados, troca de organização, notificações, expiração de sessão. |
| 7 | **Next 16** | Planejado (elimina o `postcss` alto interno e atualiza o framework), com regressão. |
| 8 | **Limpeza das tabelas de backup do banco** | Proposta: retenção com dump externo antes de remover (83 tabelas internas). |
| 9 | **Convites (produto)** | Autocadastro opcional para convidados sem conta - decisão de produto. |
| 10 | **Script legado do setup** | Texto SQL do `setup` ainda exibe colunas `canAccess*` (cosmético, sem runtime). |
| 11 | **Polimento de botões (médio/baixo)** | Itens catalogados pelos agentes de verificação. |

## Decisões pendentes do usuário

- Ferramenta e escopo dos testes automatizados (Vitest × Jest, cobertura).
- Contratação do pen test.
- Quando retomar o Passo 11.
- Quem pode ligar a chave “Exigir MFA”: só superadmin ou qualquer administrador.
