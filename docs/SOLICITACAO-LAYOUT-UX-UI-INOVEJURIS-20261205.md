# 📋 Solicitação — Nova Camada de Layout, UI e UX · InoveJuris

**Data:** 05/12/2026
**Status:** Pendente de decisão · Aguardando aprovação do trio de mockups
**Responsável pela solicitação:** Engenharia · InoveJuris
**Escopo:** Layout visual, hierarquia de informação, padrão de botões e experiência do usuário-final

---

## 1. Solicitação original (texto completo)

> Atue como se um experiente desenvolvedor de sistemas fosse, com vasto conhecimento em tecnologias, a saber: layout ui e ux. Faça uso da hierarquia visual e aperfeiçoe o que há de mais atual e interessante ao usuário-final. Abranja todas as telas do sistema InoveJuris deve ser utilizado a mesma hierarquia visual, tanto em suas telas de cadastro, consulta, relatórios e demais implementações. O sistema tem que está padronizado os botões novo, alterar, excluir, salvar, imprimir, etc, todos seguindo o mesmo layout. as telas dos módulos de clientes, documentos, advogados, configurações, usuários e organizações, login de usuários, indicadores e todas as demais telas que o sistema tiver deverão seguir o mesmo padrão de layout ui e ux e fazer uso do que foi recentemente implantado, o CRUD e RBAC, que já estão funcionais. quero um layout muito tecnológico. vou permitir que possa pensar em algumas inovações para que a experiência do usuário possa ser a mais impressionante possível. Me apresente três mockups com essas implementações, monte os mockups como se o sistema InoveJuris fosse, com a quantidade maior possível de telas para demonstrar as três melhores opções e depois eu decidirei qual layout será implementado. não altere nada no sistema no momento até minha decisão expressa. bom trabalho e me impressione! Salve essa solicitação na pasta do projeto C:\InoveTecnologia\InoveJuris\docs como documentação para proximas implementações já adote esse padrão de layout ux e ui.

---

## 2. Contexto e requisitos consolidados

1. **Hierarquia visual padronizada:** todas as telas (cadastro, consulta, relatórios, demais) devem compartilhar a mesma hierarquia visual.
2. **Padronização de ações:** botões **Novo**, **Alterar**, **Excluir**, **Salvar**, **Imprimir**, **Exportar**, etc. — todos com o mesmo layout, posicionamento, tipografia e comportamento.
3. **Cobertura de módulos:**
   - Clientes
   - Documentos
   - Advogados
   - Configurações
   - Usuários e Organizações
   - Login de usuários
   - Indicadores
   - Demais telas (relatórios, fluxo de caixa, processos, contratos, prazos, etc.)
4. **Tecnologias/UX desejadas:** layout **muito tecnológico**.
5. **Inovações:** pensadas para tornar a experiência do usuário a mais impressionante possível.
6. **Critério de entrega:** apresentar **três mockups** com as implementações; montar os mockups como se o InoveJuris fosse; **maior quantidade possível de telas** para demonstrar as três melhores opções; o usuário decide qual layout será implementado.
7. **Restrição:** não alterar nada no sistema até decisão expressa do cliente/usuário.

## 3. Mockups entregues

| # | Nome | Arquivo | Foco | Diferencial |
|---|---|---|---|---|
| 1 | **Command Center** | `docs/MOCKUP-LAYOUT-INOVEJURIS-OPCAO-1-COMMAND-CENTER.html` | Dark · Glass · Gradiente ciano/violeta | Grid de fundo, glows, painéis glass, KPIs com sparklines, radar de prazos, atividade em tempo real |
| 2 | **Glass Suite** | `docs/MOCKUP-LAYOUT-INOVEJURIS-OPCAO-2-GLASS.html` | Clara · Glassmorfismo · Aurora | Cards brancos translúcidos, gradiente aurora, paleta indigo/violeta, sidebar clara |
| 3 | **HUD Mission Control** | `docs/MOCKUP-LAYOUT-INOVEJURIS-OPCAO-3-HUD-MISSION-CONTROL.html` | Dark · Terminal legal-tech | Fundo escuro verde, acento emerald/teal, números mono, sidebar icon-only, gauge SVG, telemetria |

### 3.1. Telas contempladas em cada mockup (10 telas por mockup)

1. **Login** — split screen com marca, bullets de valor e formulário.
2. **Dashboard** — KPIs com sparklines/gráficos de barras, radar/gauge de prazos, atividade em tempo real.
3. **Clientes** — listagem com busca, filtro, tabela, ações padronizadas (visualizar/editar/excluir).
4. **Cliente** — formulário/drawer (criação e alteração).
5. **Documentos** — status e fluxo (rascunho/revisão/aprovado).
6. **Advogados** — cartões com especialidade, CRM e status.
7. **Relatórios** — filtros (período/módulo/formato), preview, ações (salvar/imprimir/exportar).
8. **Indicadores** — métricas, barras, gauge.
9. **Usuários · Organizações · RBAC** — abas: Usuários / Organizações / Matriz de permissões.
10. **Configurações** — preferências, segurança, notificações, LGPD.

Cada mockup é um arquivo HTML autocontido (Tailwind CDN + Inter + fontes), com navegação entre telas por sidebar/topbar e responsivo.

## 4. Checklist para implementação do layout escolhido

- [ ] Mesma hierarquia visual em todas as telas (cadastro, consulta, relatórios, demais).
- [ ] Botões **Novo**, **Alterar**, **Excluir**, **Salvar**, **Imprimir**, **Exportar** padronizados (mesmo layout/posição/tipografia).
- [ ] Botões condicionais por permissão RBAC (`modulo.acao`).
- [ ] Telas de login seguindo o padrão do mockup escolhido.
- [ ] Indicadores e relatórios usando os componentes do novo padrão.

## 5. Próximos passos

1. Reunião de decisão: **Qual dos três layouts será o padrão do InoveJuris?**
2. Priorização do backlog de UI/UX.
3. Implantação incremental por módulo (começando por Login + Dashboard).
4. Criação de tokens de design e componentes compartilhados (buttons, cards, tables, pills, drawers).

---

*Documentação gerada em resposta à solicitação de layout/UI/UX. Os arquivos de mockup não alteram o código-fonte do sistema.*
