import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SETTINGS,
  MARGIN_PRESETS,
  STYLE_PRESETS,
  blockingItems,
  buildChecklist,
  buildPreview,
  cleanPastedHtml,
  collectSigners,
  collectTags,
  conditionalPreviewText,
  countTextOccurrences,
  countWords,
  createPageBreakNode,
  createSignatureBlockNode,
  createTableNode,
  exampleContext,
  initialBindings,
  marginPresetFor,
  normalizePageSettings,
  pageSettingsFromDoc,
  persistableBindings,
  replaceTextInDoc,
  signaturePreview,
  withPageSettings,
  type EditorNode,
} from './editor-model'

function docWithField(tag: string, attrs: Record<string, unknown> = {}): EditorNode {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Cliente: ' },
          { type: 'variableField', attrs: { tag, ...attrs } },
        ],
      },
    ],
  }
}

describe('vínculos iniciais', () => {
  it('etiqueta oficial vincula sozinha; livre fica pendente', () => {
    const bindings = initialBindings(['clients.name', 'nome_cliente'])
    expect(bindings['clients.name']).toEqual({ kind: 'catalog', sourceKey: 'clients.name' })
    expect(bindings['nome_cliente']).toEqual({ kind: 'unbound' })
  })
})

describe('prévia Como fica', () => {
  it('mostra valor de exemplo com a formatação da etiqueta', () => {
    const doc = docWithField('clients.name', { bold: true, underline: true })
    const blocks = buildPreview(doc, initialBindings(['clients.name']), 'maior')
    const segment = blocks[0].segments.find((s) => s.kind === 'field')
    expect(segment?.text).toBe('Maria Exemplo da Silva')
    expect(segment?.bold).toBe(true)
    expect(segment?.underline).toBe(true)
  })

  it('etiqueta sem vínculo vira [FALTA: ...]', () => {
    const doc = docWithField('nome_cliente')
    const blocks = buildPreview(doc, initialBindings(['nome_cliente']), 'maior')
    expect(blocks[0].segments.some((s) => s.kind === 'missing' && s.text.includes('FALTA'))).toBe(true)
  })

  it('texto fixo e perguntar ao gerar aparecem na prévia', () => {
    const doc = docWithField('fixo.1')
    const fixed = buildPreview(doc, { 'fixo.1': { kind: 'fixed', text: 'São Paulo' } }, 'maior')
    expect(fixed[0].segments.some((s) => s.text === 'São Paulo')).toBe(true)
    const manual = buildPreview(doc, { 'fixo.1': { kind: 'manual', label: 'Valor combinado' } }, 'maior')
    expect(manual[0].segments.some((s) => s.kind === 'manual')).toBe(true)
  })
})

describe('cenários de representação do menor', () => {
  it('maior de idade: bloco condicional some', () => {
    expect(conditionalPreviewText('maior')).toBeNull()
    expect(exampleContext('maior')['representacao.frase']).toBe('')
  })

  it('impúbere representado pela mãe: só a mãe assina', () => {
    const lines = conditionalPreviewText('impubere-mae')!
    expect(lines[0]).toContain('representado por sua mãe')
    expect(lines[0]).toContain('absolutamente incapaz')
    expect(lines[1]).toContain('Ana Exemplo da Silva')
    expect(lines[1]).not.toContain('Pedro Exemplo da Silva (menor')
  })

  it('púbere assistido pelo pai: os dois assinam', () => {
    const lines = conditionalPreviewText('pubere-pai')!
    expect(lines[0]).toContain('assistido por seu pai')
    expect(lines[0]).toContain('relativamente incapaz')
    expect(lines[1]).toContain('Lucas Exemplo de Souza')
    expect(lines[1]).toContain('Carlos Exemplo de Souza')
  })

  it('troca pai/mãe muda responsável e frase', () => {
    expect(exampleContext('impubere-pai')['responsavel.nome']).toContain('Carlos')
    expect(exampleContext('pubere-mae')['representacao.frase']).toContain('assistido por sua mãe')
  })
})

describe('checklist e persistência', () => {
  const doc = docWithField('nome_cliente')

  it('etiqueta sem vínculo bloqueia publicar', () => {
    const items = buildChecklist({
      doc,
      bindings: initialBindings(['nome_cliente']),
      fileTags: ['nome_cliente'],
      hasSavedDraft: true,
    })
    expect(blockingItems(items).length).toBeGreaterThan(0)
  })

  it('vinculada e salva: nada bloqueia', () => {
    const items = buildChecklist({
      doc,
      bindings: { nome_cliente: { kind: 'catalog', sourceKey: 'clients.name' } },
      fileTags: ['nome_cliente'],
      hasSavedDraft: true,
    })
    expect(blockingItems(items)).toHaveLength(0)
  })

  it('campo fora do arquivo avisa; texto fixo é salvo com a versão', () => {
    const items = buildChecklist({
      doc: docWithField('fixo.1'),
      bindings: { 'fixo.1': { kind: 'fixed', text: 'X' } },
      fileTags: ['outra'],
      hasSavedDraft: true,
    })
    expect(items.some((i) => i.severity === 'warn' && i.label.includes('arquivo Word'))).toBe(true)
    expect(items.some((i) => i.severity === 'info' && i.label.includes('são salvos'))).toBe(true)
  })

  it('persiste catálogo, texto fixo e campo inserido fora do arquivo', () => {
    const doc: EditorNode = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'variableField', attrs: { tag: 'nome_cliente' } },
            { type: 'variableField', attrs: { tag: 'fixo.1' } },
            { type: 'variableField', attrs: { tag: 'fora_do_arquivo' } },
          ],
        },
        { type: 'representationBlock' },
      ],
    }
    const result = persistableBindings(
      {
        nome_cliente: { kind: 'catalog', sourceKey: 'clients.name' },
        'fixo.1': { kind: 'fixed', text: 'X' },
        fora_do_arquivo: { kind: 'catalog', sourceKey: 'clients.city' },
      },
      ['nome_cliente'],
      doc
    )
    expect(result).toContainEqual({ tag: 'nome_cliente', sourceKey: 'clients.name', kind: 'catalog' })
    expect(result).toContainEqual({ tag: 'fixo.1', sourceKey: null, kind: 'fixed', fixedText: 'X' })
    expect(result).toContainEqual({ tag: 'fora_do_arquivo', sourceKey: 'clients.city', kind: 'catalog' })
    expect(result).toContainEqual({
      tag: 'representacao.frase',
      sourceKey: 'representacao.frase',
      kind: 'catalog',
    })
  })

  it('collectTags não repete etiqueta', () => {
    const doc: EditorNode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'variableField', attrs: { tag: 'clients.name' } }] },
        { type: 'paragraph', content: [{ type: 'variableField', attrs: { tag: 'clients.name' } }] },
      ],
    }
    expect(collectTags(doc)).toEqual(['clients.name'])
  })
})

describe('página A4 (doc.attrs.page)', () => {
  it('documento antigo sem página ganha o padrão normal', () => {
    const doc: EditorNode = { type: 'doc', content: [{ type: 'paragraph' }] }
    expect(pageSettingsFromDoc(doc)).toEqual(DEFAULT_PAGE_SETTINGS)
    expect(withPageSettings(doc).attrs?.page).toEqual(DEFAULT_PAGE_SETTINGS)
    expect(marginPresetFor(DEFAULT_PAGE_SETTINGS)).toBe('normal')
  })

  it('normaliza parcial, limita margens e reconhece preset/personalizada', () => {
    const page = normalizePageSettings({
      marginTopCm: 99,
      marginLeftCm: 0.1,
      headerText: 'Escritório',
      showPageNumber: true,
    })
    expect(page.marginTopCm).toBe(6)
    expect(page.marginLeftCm).toBe(0.5)
    expect(page.marginRightCm).toBe(DEFAULT_PAGE_SETTINGS.marginRightCm)
    expect(page.headerText).toBe('Escritório')
    expect(page.showPageNumber).toBe(true)
    expect(marginPresetFor({ ...DEFAULT_PAGE_SETTINGS, ...MARGIN_PRESETS.estreita.margins })).toBe('estreita')
    expect(marginPresetFor({ ...DEFAULT_PAGE_SETTINGS, marginTopCm: 3 })).toBeNull()
  })

  it('presets de estilo têm a formatação documentada', () => {
    expect(STYLE_PRESETS.titulo.paragraph).toMatchObject({ textAlign: 'center', stylePreset: 'titulo' })
    expect(STYLE_PRESETS.titulo.inline).toEqual({ bold: true, italic: false, fontSizePt: 14 })
    expect(STYLE_PRESETS.clausula.inline.bold).toBe(true)
    expect(STYLE_PRESETS.paragrafo.paragraph).toMatchObject({
      textAlign: 'justify',
      lineSpacing: 1.5,
      firstLineIndent: true,
    })
    expect(STYLE_PRESETS.citacao.inline).toEqual({ bold: false, italic: true, fontSizePt: 11 })
    expect(STYLE_PRESETS.citacao.indentLeftCm).toBe(4)
  })
})

describe('prévia com fonte, tamanho e espaçamento', () => {
  it('texto com mark textStyle e etiqueta com attrs de fonte', () => {
    const doc: EditorNode = {
      type: 'doc',
      attrs: { page: { ...DEFAULT_PAGE_SETTINGS, headerText: 'Cabeçalho', showPageNumber: true } },
      content: [
        {
          type: 'paragraph',
          attrs: {
            textAlign: 'justify',
            lineSpacing: 2,
            spaceBeforePt: 12,
            spaceAfterPt: 6,
            firstLineIndent: true,
            stylePreset: 'paragrafo',
          },
          content: [
            {
              type: 'text',
              text: 'Cliente: ',
              marks: [{ type: 'textStyle', attrs: { fontFamily: 'Arial', fontSizePt: 11 } }],
            },
            {
              type: 'variableField',
              attrs: { tag: 'clients.name', fontFamily: 'Garamond', fontSizePt: 14 },
            },
          ],
        },
        {
          type: 'paragraph',
          attrs: { stylePreset: 'citacao', lineSpacing: 1 },
          content: [{ type: 'text', text: 'Citação longa.' }],
        },
      ],
    }
    const blocks = buildPreview(doc, initialBindings(['clients.name']), 'maior')
    expect(blocks[0]).toMatchObject({
      kind: 'paragraph',
      align: 'justify',
      lineSpacing: 2,
      spaceBeforePt: 12,
      spaceAfterPt: 6,
      firstLineIndent: true,
      stylePreset: 'paragrafo',
    })
    expect(blocks[0].segments[0]).toMatchObject({ fontFamily: 'Arial', fontSizePt: 11 })
    expect(blocks[0].segments[1]).toMatchObject({
      kind: 'field',
      text: 'Maria Exemplo da Silva',
      fontFamily: 'Garamond',
      fontSizePt: 14,
    })
    expect(blocks[1].indentLeftCm).toBe(4)
    expect(pageSettingsFromDoc(doc).headerText).toBe('Cabeçalho')
    expect(pageSettingsFromDoc(doc).showPageNumber).toBe(true)
  })
})

describe('tabela, assinatura e quebra de página', () => {
  it('tabela 3x3 com cabeçalho e campo na célula entra na prévia', () => {
    const table = createTableNode(3, 3, true)
    // Campo inserido numa célula, como o usuário faria clicando nela.
    const cell = table.content![1].content![0]
    cell.content![0].content = [
      { type: 'text', text: 'Nome: ' },
      { type: 'variableField', attrs: { tag: 'clients.name', bold: true } },
    ]
    const doc: EditorNode = { type: 'doc', content: [table] }
    expect(collectTags(doc)).toEqual(['clients.name'])

    const blocks = buildPreview(doc, initialBindings(['clients.name']), 'maior')
    expect(blocks[0].kind).toBe('table')
    expect(blocks[0].table?.rows).toHaveLength(3)
    expect(blocks[0].table?.rows[0].map((c) => c.header)).toEqual([true, true, true])
    expect(blocks[0].table?.rows[0][0].blocks[0].segments[0].text).toBe('Coluna 1')
    const fieldSegment = blocks[0].table?.rows[1][0].blocks[0].segments.find((s) => s.kind === 'field')
    expect(fieldSegment?.text).toBe('Maria Exemplo da Silva')
    expect(fieldSegment?.bold).toBe(true)
  })

  it('assinatura mostra nome/CPF ou OAB de exemplo via campos', () => {
    expect(signaturePreview('cliente', 'maior')).toMatchObject({
      name: 'Maria Exemplo da Silva',
      detail: 'CPF 123.456.789-09',
      missing: false,
    })
    expect(signaturePreview('advogado', 'maior')).toMatchObject({
      name: 'Dra. Laura Exemplo Prado',
      detail: 'OAB 123.456/SP',
    })
    expect(signaturePreview('responsavel', 'impubere-mae')).toMatchObject({
      name: 'Ana Exemplo da Silva',
      detail: 'CPF 987.654.321-00',
    })
    // Maior de idade não tem responsável no cenário: prévia sinaliza falta.
    expect(signaturePreview('responsavel', 'maior').missing).toBe(true)

    const doc: EditorNode = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Fim.' }] },
        createSignatureBlockNode('advogado'),
        createPageBreakNode(),
        { type: 'paragraph', content: [{ type: 'text', text: 'Página seguinte.' }] },
      ],
    }
    const blocks = buildPreview(doc, {}, 'maior')
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'signature', 'pageBreak', 'paragraph'])
    expect(blocks[1].signature?.detail).toBe('OAB 123.456/SP')
    expect(collectSigners(doc)).toEqual(['advogado'])
  })

  it('assinatura grava vínculos das etiquetas reais do cadastro', () => {
    const doc: EditorNode = {
      type: 'doc',
      content: [createSignatureBlockNode('cliente'), createSignatureBlockNode('responsavel')],
    }
    const result = persistableBindings({}, [], doc)
    expect(result).toContainEqual({ tag: 'clients.name', sourceKey: 'clients.name', kind: 'catalog' })
    expect(result).toContainEqual({ tag: 'clients.document', sourceKey: 'clients.document', kind: 'catalog' })
    expect(result).toContainEqual({ tag: 'responsavel.nome', sourceKey: 'responsavel.nome', kind: 'catalog' })
    expect(result).toContainEqual({ tag: 'responsavel.cpf', sourceKey: 'responsavel.cpf', kind: 'catalog' })
  })
})

describe('contagem e localizar/substituir', () => {
  const doc: EditorNode = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'O contrato e o Contrato valem. ', marks: [{ type: 'bold' }] },
          { type: 'variableField', attrs: { tag: 'clients.name', label: 'contrato' } },
          { type: 'text', text: ' Assina o contrato.' },
        ],
      },
    ],
  }

  it('conta palavras e caracteres só do texto comum', () => {
    const counted = countWords(doc)
    expect(counted.words).toBe(9)
    expect(counted.characters).toBe('O contrato e o Contrato valem.  Assina o contrato.'.length)
  })

  it('localiza sem diferenciar maiúsculas e nunca dentro da etiqueta', () => {
    expect(countTextOccurrences(doc, 'contrato')).toBe(3)
    expect(countTextOccurrences(doc, 'clients.name')).toBe(0)
    expect(countTextOccurrences(doc, '  ')).toBe(0)
  })

  it('substitui tudo preservando marks e etiqueta intacta', () => {
    const { doc: replaced, replacements } = replaceTextInDoc(doc, 'contrato', 'instrumento')
    expect(replacements).toBe(3)
    const content = replaced.content![0].content!
    expect(content[0].text).toBe('O instrumento e o instrumento valem. ')
    expect(content[0].marks).toEqual([{ type: 'bold' }])
    expect(content[1]).toEqual(doc.content![0].content![1])
    expect(content[2].text).toBe(' Assina o instrumento.')
    // Documento original não é alterado.
    expect(doc.content![0].content![0].text).toContain('contrato')
  })
})

describe('colar do Word sem sujeira', () => {
  it('remove style/class/mso e preserva negrito, itálico e lista', () => {
    const wordHtml =
      '<html><head><style>.MsoNormal{font-size:12pt}</style></head><body>' +
      '<!--[if gte mso 9]><xml><o:DocumentProperties></o:DocumentProperties></xml><![endif]-->' +
      '<p class="MsoNormal" style="margin:0cm;text-align:justify"><span style="font-family:Calibri">' +
      'Texto <b>negrito</b> e <i>itálico</i><o:p></o:p></span></p>' +
      '<p class="MsoNormal"><span style="font-weight:bold">Só style bold</span> ' +
      '<span style="font-style:italic">só style italic</span></p>' +
      '<ul style="margin-top:0cm"><li class="MsoNormal">Item um</li><li>Item dois</li></ul>' +
      '</body></html>'
    const cleaned = cleanPastedHtml(wordHtml)
    expect(cleaned).not.toContain('MsoNormal')
    expect(cleaned).not.toContain('style=')
    expect(cleaned).not.toContain('class=')
    expect(cleaned).not.toContain('o:p')
    expect(cleaned).toContain('<strong>negrito</strong>')
    expect(cleaned).toContain('<em>itálico</em>')
    expect(cleaned).toContain('<strong>Só style bold</strong>')
    expect(cleaned).toContain('<em>só style italic</em>')
    expect(cleaned).toContain('<ul><li>Item um</li><li>Item dois</li></ul>')
  })

  it('colagem interna do editor passa intacta', () => {
    const internal = '<p data-pm-slice="1 1 []"><span style="font-family: Arial">x</span></p>'
    expect(cleanPastedHtml(internal)).toBe(internal)
  })
})
