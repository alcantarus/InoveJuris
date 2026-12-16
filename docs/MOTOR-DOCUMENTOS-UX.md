# Motor de Documentos - Proposta de Evolucao de UX

Objetivo: criar e emitir documentos juridicos com poucos cliques, sem perder controle,
versionamento e integridade.

## 1. Diagnostico do fluxo atual

Criar um modelo (`app/documentos/page.tsx`):

1. Editar o `.docx` no Word digitando tags `[[clients.name]]`.
2. Fazer upload.
3. Esperar a analise.
4. Mapear cada tag, uma a uma, num select.
5. Salvar.
6. Publicar.

Emitir:

1. Abrir Documentos > Geracao.
2. Escolher modelo.
3. Escolher cliente.
4. Escolher processo/contrato (opcionais).
5. Gerar.
6. Baixar (a previa abre depois).

Total: 6 passos para criar, 5 para emitir, sem atalhos, sem sugestao de mapeamento
e sem indicar antes o que falta no cadastro.

## 2. Principios

- Comecar pelo cliente, nao pelo modelo.
- O sistema sugere, o usuario confirma.
- Nada de erro depois do clique: mostrar o que falta antes.
- Emitir em 2 cliques; gerar em menos de 1s.
- Todo documento emitido e rastreavel (hash, versao, autor).

## 3. Experiencias propostas

### 3.1 Emitir a partir do cliente (o maior ganho)

Na tela do cliente e no drawer, botao **Emitir documento**:

- Lista instantanea de modelos publicados, ordenada por uso e area.
- Favoritos e "usados recentemente".
- Dados ja preenchidos; o checklist mostra o que falta.
- Botao unico **Emitir e anexar ao cliente**: gera, registra e salva no Acervo.

Resultado: de 5 passos para 2.

### 3.2 Paleta de campos e modelo-semente

No estudio, em vez de digitar tags no Word:

- Paleta de campos do catalogo (busca por "nacionalidade", "valor do contrato"...).
- Clicar insere a tag no cursor de um editor web (TipTap ja esta no projeto).
- Ou baixar um **modelo-semente** `.docx` com as tags escolhidas ja posicionadas.
- A analise do servidor destaca tag quebrada, desconhecida ou duplicada.

### 3.3 Mapeamento com sugestao automatica

Ao analisar:

- `[[clients.name]]` casa direto com `clients.name`.
- `[[nome_cliente]]` sugere "Cliente principal > Nome completo" por similaridade.
- O usuario confirma em massa ("aplicar todas as sugestoes").
- Variavel desconhecida aparece como aviso, nao bloqueia.

Resultado: de N selects para 0-1 cliques.

### 3.4 Estudio em 3 paineis com previa ao vivo

- Esquerda: arquivo + variaveis.
- Centro: previa do documento com dados reais ou de exemplo.
- Direita: versoes, status e publicar.
- Publicar so habilita quando todas as variaveis obrigatorias estao mapeadas.

### 3.5 Checklist de prontidao

Antes de emitir, um cartao com:

- Modelo publicado e integro (hash confere).
- Dados obrigatorios preenchidos.
- Responsavel legal vinculado (quando o cliente e menor/curatelado).
- Permissao de geracao.

Cada item pendente tem link direto para completar o cadastro.

### 3.6 Biblioteca de clausulas

Clausulas viram blocos reutilizaveis, versionados e condicionais:

- "Representacao de menor", "Honorarios solidarios", "Clausula de LGPD".
- Inseridos por clique no modelo.
- O documento final registra quais clausulas foram usadas.

### 3.7 Lote e favoritos

- Selecionar N clientes e emitir o mesmo modelo para todos (ZIP).
- Favoritar modelos por usuario/area.

### 3.8 Ficha do documento

Todo documento emitido mostra: modelo e versao, cliente, responsavel, hash, autor,
data e botao **Reemitir** (rota `GET /api/documents/[id]` ja existe).

## 4. Antes x depois

| Tarefa | Hoje | Proposto |
|---|---|---|
| Criar modelo | 6 passos, tags digitadas | Upload + confirmar sugestoes + publicar |
| Mapear variaveis | 1 select por tag | Aplicar sugestoes em 1 clique |
| Emitir documento | 5 passos | 2 cliques a partir do cliente |
| Conferir antes de emitir | Nao existe | Checklist com links |
| Lote | Nao existe | Selecao multipla + ZIP |
| Previa | Depois de baixar | Ao vivo, antes de emitir |

## 5. O que ja existe no codigo

- Analise server-side, catalogo tipado e teste de contrato (`lib/documents`).
- APIs completas: analisar, gerar, listar, versao, revisao, publicar, historico, reemitir.
- Representacao de menor/curatelado (`representation.ts`) e responsavel legal no formulario.
- Previa do DOCX, estudio e formulario integrados.

## 6. O que falta (roadmap)

1. Emitir a partir do cliente (atalho no perfil/drawer).
2. Sugestao automatica de mapeamento.
3. Modelo-semente e editor com paleta de campos.
4. Checklist de prontidao com links para o cadastro.
5. Biblioteca de clausulas.
6. Lote e favoritos.

## 7. Metricas

- Tempo medio para emitir um documento.
- Numero de documentos por sessao.
- Taxa de geracao bloqueada por dado faltante (deve cair).
- Tempo de criacao de um modelo novo.

## 8. Detalhe: modelo-semente e paleta de campos

### 8.1 Paleta

- Fonte unica: `DOCUMENT_CATALOG` (`lib/documents/catalog.ts`), agrupada por categoria.
- Busca por rotulo ou tag, favoritos por usuario e recentes.
- Cada item mostra: rotulo, tag `[[...]]`, tipo (texto, data, moeda) e origem.
- Acoes: inserir no editor ou adicionar ao modelo-semente.

### 8.2 Modelo-semente

O usuario escolhe um preset (ex.: "Contrato de honorarios", "Procuracao ad judicia") e os
campos desejados. O servidor gera um `.docx` estruturado com:

- titulo e cabecalho;
- blocos prontos: qualificacao das partes, objeto, valor, foro, assinaturas;
- as tags do catalogo posicionadas nos lugares corretos;
- tabela de exemplo (parcelas) quando o preset pedir repeticao.

Geracao sem dependencia nova: montar o OpenXML minimo com PizZip (mesma estrutura do
fixture de testes), escapando todo texto do usuario.

### 8.3 Fluxo tecnico

1. `POST /api/documents/templates/seed` recebe `{ title, category, preset, fields[] }`.
   - Valida preset e campos contra o catalogo; limite de campos e tamanho.
2. Devolve o `.docx` para download.
3. O usuario envia ao Acervo pelo fluxo normal de upload.
4. `POST /api/documents/templates/analyze` valida e extrai as tags.
5. `POST /api/documents/templates/[id]/versions` grava a versao com os bindings sugeridos.
6. Revisao e publicacao.

### 8.4 Presets (em codigo)

| Preset | Campos tipicos |
|---|---|
| `contrato-honorarios` | cliente, documento, endereco, valor do contrato, parcelas, data |
| `procuracao-ad-judicia` | cliente, documento, qualificacao, comarca, data |
| `peticao-inicial` | cliente, processo, valor da causa, comarca, fase |

Presets sao funcoes puras que devolvem os blocos de texto com placeholders.

### 8.5 Seguranca

- Campos somente do catalogo (nada de XML arbitrario).
- Texto do usuario escapado antes de entrar no `document.xml`.
- Sem macros; apenas partes OOXML permitidas.
- Limites de campos, tamanho e tempo de geracao.
- Todo modelo criado passa pelo mesmo versionamento com hash.

### 8.6 Criterios de aceite

- Criar um modelo com 10 campos em menos de 1 minuto.
- O `.docx` gerado abre no Word e no LibreOffice.
- `analyze` detecta as tags sem necessitar normalizacao.
- Testes unitarios cobrindo cada preset e o escape de XML.
