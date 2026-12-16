# Usuários & Organizações — desenho aprovado (16/12/2026)

Implementação do mockup aprovado por Al sobre o sistema real, sem migrar
nenhum slug e sem SQL novo. Branch: `homologacao/documentos-parceiros`.

## Mapa antes → depois

| Área | Antes | Depois |
|---|---|---|
| Abas principais | Pessoas, Organizações, Acessos; Convites escondido no Avançado | Pessoas, **Convites**, Organizações, Acessos; Avançado recolhido com nomes em linguagem de gente (Perfis prontos, Quem pode o quê, Lista de acessos, Acesso antigo, Áreas de atuação) |
| Pessoas | Indicadores parados, sem avatar, perfil em texto, áreas só no título, "MFA no login", botão Gerenciar | Indicadores **clicáveis** (filtram), avatar, perfil em pill com detalhe, áreas explicadas, **"Código no celular"**, **Gerenciar acessos / Renovar / Desativar** (com confirmação) + Editar pessoa |
| Novo usuário | Assistente em 3 grupos (Quem/Onde/O que pode), e-mail duplicado só falhava ao salvar | **4 passos**: quem é → organização → perfil pronto → conferir e convidar; e-mail duplicado avisa no passo 1 e bloqueia com explicação |
| Convites | Validade fixa de 7 dias, perfis antigos | Validade escolhível **1/7/15/30 dias**, perfis prontos (Sócio/Administrador, Advogado, Assistente, Financeiro, Somente leitura), pendentes/expirados/aceitos, reenviar/copiar/cancelar como já existia |
| Organizações | Cartões e criação em passos já existiam | Mantidos; produção × homologação explicado sem `test`/`production` na superfície |
| Acessos | Só área de atuação + resumo; ajuste no assistente por pacotes que **achatavam** estado misto para o nível mais próximo | **3 passos**: pessoa → perfil pronto → ajuste por área **Não vê / Só vê / Pode mexer** com frase; estado que não cabe é **Personalizado** e fica como está; resumo ao vivo + prévia do menu; comparar perfis; aplicar a vários com conferência e relatório; histórico |
| Áreas | Pacotes genéricos | Parceiros (Clientes / Indicadores e comissões / Fornecedores / Responsáveis e menor), Documentos, Processos, Contratos, Financeiro, Agenda, Relatórios, Usuários e organizações |
| Cadeados | — | Valores, comissões, excluir (confirmação) e **cadastro de menor desligado** (D4 pendente; nunca concedido por este módulo) |
| `/parceiros` | Fora do mapa rota→permissão | `/parceiros` → `clients.read` (fornecedor/responsável usam `clients.*`, como já era); legados `/clientes` e `/indicadores` intactos |

## Como o acesso é gravado (sem perda/ganho silencioso)

- Nível → slugs existentes: Só vê = `*.read`; Pode mexer = ver+criar+editar
  (+ gerar documento, + gerenciar membros); excluir é cadeado separado.
  Parceiros: mexer é em `clients.*`; escrever comissão é o cadeado de
  comissões. Fornecedor e responsável dividem `clients.*` com clientes — a
  tela diz que são ligados, em vez de fingir controle que o banco não tem.
- Ajustar uma área só mexe nos slugs dela; o resto do acesso efetivo
  (perfil + exceções permitir/negar) é preservado slug a slug.
- Aplicar grava exceções explícitas (todo slug gerenciado vai como permitir
  ou negar via `app_unified_set_access`), relê o acesso efetivo e **confere**
  com o alvo. Perfil pronto com nome igual no banco (no ambiente da
  organização) vira o perfil base; sem correspondente, mantém o perfil atual
  e ajusta pessoa a pessoa — dito na tela.
- Aplicar a vários: tudo-ou-nada **por pessoa**. Se uma falhar, restaura
  perfil + acesso anterior dela, confere a restauração e o relatório mostra
  pessoa a pessoa. Organização e ambiente são explícitos e conferidos no
  servidor (homologação ≠ produção gera erro legível, não grava).
- Renovar (+90 dias) e Desativar conferem o retorno da atualização:
  0 linhas = erro legível, nada finge sucesso.
- Auditoria: aplicar acesso, trocar perfil, convidar, vincular/remover
  membro, renovar/desativar e enviar convite registram em `audit_logs`
  (`organization_access`, com organização + ambiente). O histórico da aba
  Acessos lê daí; se a leitura não estiver liberada na base, a tela avisa em
  vez de fingir histórico vazio.

## SQL

**Nenhum SQL novo.** Nenhum slug criado ou migrado; `clients.minor.read`
continua como o F6 deixou (sem concessão) e este módulo o remove de qualquer
alvo. Ordem de execução: nenhuma.

## Arquivos

- Novos: `lib/organizacao/acessos-logic.ts` (lógica pura),
  `components/organizacao/AcessosPanel.tsx`,
  `tests/organizacao/acessos-logic.test.ts`, este documento.
- Alterados: `app/organizacao/page.tsx`, `app/organizacao/ConvitesTab.tsx`,
  `app/api/organization/unified/route.ts` (apply_access_many, history,
  set_expiration, auditoria, menor nunca),
  `app/api/organization/invites/route.ts` (validade, auditoria, retorno
  conferido), `app/api/organization/members/route.ts` (auditoria),
  `lib/permissions.ts` (`/parceiros`), `lib/navigation.ts` (rótulo).

## Homologação sugerida

1. Em homologação: abrir Acessos, escolher uma pessoa com acesso
   personalizado e confirmar o selo sem achatamento; aplicar um perfil
   pronto, conferir ganha/perde e o relatório.
2. Aplicar a vários (2–3 pessoas) e conferir o histórico.
3. Convidar com validade de 1 dia e conferir expiração; reenviar.
4. Renovar e desativar uma pessoa de teste; conferir login.
5. Confirmar que ninguém ganhou `clients.minor.read` (cadeado desligado).
