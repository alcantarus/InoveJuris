# Padrão Responsivo do InoveJuris — regra amarrada (2026-12-16)

Toda tela nova **já nasce** responsiva para celular, tablet e desktop.
Não é revisão no fim: é o desenho de partida. Quem descumprir a parte
mecânica (largura fixa perigosa) é barrado pelo teste
`tests/responsivo/responsivo.test.ts`, que roda na suíte oficial (`npm test`).

## 1. Breakpoints oficiais (Tailwind, mobile-first)

| Faixa | Largura | Prefixo | O que muda |
|---|---|---|---|
| Celular | 320–639px | (base, sem prefixo) | 1 coluna, cards empilhados, menu gaveta, ações em largura total ou grade 2×N |
| Celular grande / tablet retrato | 640–767px | `sm:` | formulários em 2 colunas, cabeçalho em linha |
| Tablet | 768–1023px | `md:` | grades 2–3 colunas; **sidebar ainda é gaveta** (menu no topo) |
| Desktop / tablet paisagem | ≥1024px | `lg:` | sidebar fixa (256px ou 80px recolhida), tabelas completas, cabeçalho com abas |
| Desktop largo | ≥1280px | `xl:` | painéis laterais de detalhe, grades 4+ colunas |

Regras de ouro:

- Escreva primeiro o celular (sem prefixo) e **some** colunas com `sm:/md:/lg:`.
  Nunca o contrário (`hidden md:block` só para trocar tabela↔cards, ver §3).
- A casca (sidebar + margem do conteúdo) troca em `lg:` — não invente outro
  ponto de troca para o menu. Abaixo de `lg`, o conteúdo ocupa 100% e o menu
  é gaveta de no máximo `min(16rem, 85vw)`.
- Altura de tela é `dvh` (`min-h-dvh`, `max-h-[calc(100dvh-…)]`), nunca
  `vh`/`screen`: a barra do navegador do celular entra e sai.
- Zoom do usuário nunca é bloqueado (`maximumScale` proibido no viewport).
- Campo de formulário no celular tem fonte ≥16px (já garantido no
  `globals.css`) para o iOS não dar zoom sozinho ao focar.

## 2. Larguras proibidas (o teste reprova)

- `w-[Npx]` com N > 400 sem `max-w-` na mesma classe. Painel/modal nasce
  `w-full max-w-…` ou `w-[min(380px,calc(100vw-2rem))]`.
- `w-N` da escala acima de `w-100` (400px) sem `max-w-`.
- `min-w-[Npx]` com N > 480 fora de contêiner rolável (§3).
- `w-screen` / `width: 100vw` — 100vw inclui a barra de rolagem e estoura
  a página. Use `w-full`.
- `grid-cols-N` fixo com N ≥ 5. Grade nasce `grid-cols-1` ou `grid-cols-2`
  e cresce por breakpoint (`sm:grid-cols-3 lg:grid-cols-4`).
  Única exceção permanente: calendário `grid-cols-7` (dias da semana),
  registrada na allowlist do teste.
- `style={{ width/minWidth: N }}` com N > 400.
- Largura fixa **com prefixo** (`sm:w-[520px]`, `lg:w-64`) é permitida:
  ela só vale onde cabe.

A página **nunca** rola de lado. Quem rola é o contêiner interno
(tabela, kanban, barra de abas). O `globals.css` já trava
`overflow-x: clip` em `html, body` como rede de segurança — não é desculpa
para deixar conteúdo cortado: se algo some atrás do clip, é defeito.

## 3. Tabela → cards / rolagem

- Tabela com `min-w` ≥ 720px (ou 7+ colunas): **cards empilhados abaixo de
  `lg:`** e tabela a partir de `lg:`. No tablet retrato (768px) a tabela de
  900px só rolava de lado — card lê melhor.
  ```tsx
  <div className="ij-table-wrap syn-scroll hidden overflow-x-auto lg:block">
    <table className="w-full min-w-[900px]">…</table>
  </div>
  <div className="divide-y divide-slate-100 lg:hidden">{/* cards */}</div>
  ```
- Tabela estreita (`min-w` ≤ 640px, ≤5 colunas): cards abaixo de `md:`,
  tabela de `md:` em diante, sempre dentro de `.ij-table-wrap`.
- O card mobile mostra **todos** os campos da linha (rótulo + valor,
  `break-words`/`break-all` para CNJ e e-mail), não um resumo — quem está
  no celular não pode perder informação.
- Ação de linha no card vira botão de verdade (`BTN_TILE_*`, grade 2×N),
  não ícone de 30px.
- Popover/menu dentro de tabela rolável é cortado pelo `overflow`:
  prefira modal/drawer, ou menu com `max-h` + rolagem própria.

## 4. Modal, drawer e painel

- Use o `Modal` compartilhado (`components/Modal.tsx`): ele já cabe na tela,
  respeita safe-area, rola por dentro e só aplica o `max-w-` do chamador a
  partir de `sm:`. Passe só `className="max-w-2xl"` (sem prefixo `sm:` —
  prefixo quebra a detecção de largura do componente).
- Modal próprio (raro): contêiner `fixed inset-0` com respiro
  (`p-3 sm:p-4`), caixa `w-full max-w-… max-h-[calc(100dvh-1.5rem)]`
  ou a classe `.ij-modal-safe`, corpo com `overflow-y-auto
  overscroll-contain` e rodapé fixo fora da área rolável.
- Rodapé de modal: botões `flex-1` no celular (`BTN_SECONDARY` +
  `BTN_PRIMARY_FOOTER`/`BTN_DANGER` já fazem isso), nunca dois botões
  espremidos cortando o rótulo. Rótulo longo → empilhar
  (`flex-col-reverse sm:flex-row`).
- Drawer lateral: `w-full sm:max-w-md` (tela cheia no celular).
- Fechar (×) sempre com alvo de 44px e `aria-label="Fechar"`.

## 5. Barra de abas, filtros e chips

- Abas/filtros que podem não caber: contêiner `.ij-tabbar`
  (rola de lado, sem barra visível, filho não encolhe) ou `flex-wrap`.
  Nunca deixar a barra empurrar a página nem cortar a última aba sem
  indicação de rolagem.
- Chip/aba clicável: altura mínima de 40px (`min-h-[40px]`), rótulo
  `whitespace-nowrap` dentro da barra rolável.
- A aba ativa precisa estar visível ao abrir (rolar até ela, como fazem
  `WorkspaceTabs` e a navegação de Configurações).

## 6. Alvo de toque

| Uso | Mínimo |
|---|---|
| Ação primária, menu, fechar modal, aba | **44×44px** (`.ij-touch`) |
| Ação densa de linha/card (editar/excluir em lista) | 40×40px (`.ij-touch-dense`), com respiro entre vizinhos |
| Link de texto em parágrafo | altura de linha normal; se for ação, vira botão |

- `BTN_ICON` sozinho tem ~32–38px: em cabeçalho/modal some
  `grid h-11 w-11 place-items-center`. Em linha de tabela desktop pode
  ficar compacto, porque no celular a linha vira card com `BTN_TILE_*`.
- Ação que só aparece no hover **não existe** no tablet/celular:
  esconda só onde há mouse —
  `[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100`
  (ou `.ij-hover-only` no `globals.css`). `md:opacity-0`/`lg:opacity-0`
  sozinhos são defeito: tablet paisagem tem 1024px e nenhum mouse.
- Botão flutuante (FAB): respeita `env(safe-area-inset-bottom/right)` e
  não cobre o rodapé de ação da tela (conteúdo com respiro inferior).

## 7. Texto, grade e conteúdo

- Todo contêiner flex/grid que recebe texto do usuário leva `min-w-0`;
  título/nome longo: `truncate` (com `title=`) ou `break-words`.
  CNJ, e-mail, nome de arquivo: `break-all` ou `.ij-break`.
- KPI: `grid-cols-2` no celular (valor com `break-words` ou
  `text-[clamp(…)]` para moeda grande não estourar a célula).
- Calendário mensal no celular: célula mostra dia + contador
  ("3 prazos"); o chip com o texto só a partir de `sm:`.
- Kanban: coluna `w-[min(280px,82vw)]` com `snap-start` dentro de
  `.ij-scroll-x snap-x` — a próxima coluna aparece de espiada e o dedo
  encaixa. Arrastar continua funcionando; ação do card não depende de hover.
- Gráfico: `ResponsiveContainer` com `minWidth={0}` e altura menor no
  celular (`h-[260px] sm:h-[300px]`).
- Imagem/logo: `max-w-full` (já global) e caixa com largura limitada
  (`w-[120px]`), nunca largura natural empurrando o cabeçalho.

## 8. Utilitários compartilhados (`app/globals.css`)

| Classe | Para quê |
|---|---|
| `.ij-table-wrap` / `.ij-scroll-x` | contêiner rolável de tabela/kanban (inércia iOS + overscroll contido) |
| `.ij-tabbar` | barra de abas/filtros rolável sem barra visível |
| `.ij-modal-safe` | caixa de modal que sempre cabe na tela |
| `.ij-touch` / `.ij-touch-dense` | alvo de toque 44px / 40px |
| `.ij-break` | quebra texto longo sem espaço |
| `.ij-hover-only` | ação de hover que fica visível sem mouse |

## 9. Checklist de aceite — tela nova ou alterada

Testar de verdade (DevTools ou aparelho) em **360×740** (celular),
**768×1024** (tablet retrato), **1024×768** (tablet paisagem/desktop
mínimo) e **1440px** (desktop). Em cada largura:

- [ ] A página não rola de lado; nada cortado nas bordas.
- [ ] Menu abre/fecha (gaveta < `lg`, sidebar ≥ `lg`) e dá para chegar
      em outro módulo sem voltar ao Dashboard.
- [ ] Tabela virou card (ou rola só dentro do card) e o card mostra
      todos os campos da linha.
- [ ] Modal/drawer cabe inteiro, rola por dentro, rodapé alcançável,
      × com 44px.
- [ ] Abas/filtros alcançáveis (rolam ou quebram de linha), aba ativa visível.
- [ ] Toda ação dá para tocar sem mirar (44px; 40px só densa) e nenhuma
      ação depende de hover.
- [ ] Nome/CNJ/e-mail longo não empurra o layout; título não corta sem `title=`.
- [ ] Formulário: 1 coluna no celular, campo ≥16px, botão de salvar
      alcançável sem rolar de lado.
- [ ] `npm test` verde — inclusive `tests/responsivo` (a trava de largura).
- [ ] Exceção nova na allowlist do teste só com motivo escrito; exceção
      morta reprova e deve ser removida.

## 10. Histórico

- 2026-12-16 (Frente D): varredura de Publicações, Agenda/Calendário,
  Prazos, Tarefas/Kanban, Leads, Advogados, Produtos, Doenças, Relatórios,
  Configurações, Login, Portal do Indicador e casca global
  (sidebar/menu/modal/busca). Tabelas largas passaram a virar card até
  `lg:`; Configurações entrou na casca (menu mobile); zoom liberado;
  ações de hover corrigidas para tablet; alvos de toque de
  cabeçalho/modal/abas elevados; utilitários `.ij-*` e teste-trava criados.
