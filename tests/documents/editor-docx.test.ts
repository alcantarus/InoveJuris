import { describe, expect, it } from 'vitest'
import PizZip from 'pizzip'

import {
  buildDocxFromEditorDoc,
  clampEditorFontSizePt,
  editorDocTags,
  normalizeEditorFontFamily,
  SIGNATURE_TAGS,
  validateEditorDoc,
} from '@/lib/documents/editor-docx'
import { DOCUMENT_CATALOG } from '@/lib/documents/catalog'
import { analyzeTemplate } from '@/lib/documents/analyze'
import { renderTemplate } from '@/lib/documents/render'

function parts(buffer: Buffer): Record<string, string> {
  const zip = new PizZip(buffer)
  const out: Record<string, string> = {}
  for (const name of Object.keys(zip.files)) {
    if (!zip.files[name].dir) out[name] = zip.file(name)!.asText()
  }
  return out
}

function docWith(content: unknown[], page?: Record<string, unknown>) {
  return {
    type: 'doc',
    ...(page ? { attrs: { page } } : {}),
    content,
  }
}

function paragraph(text: string, attrs?: Record<string, unknown>) {
  return {
    type: 'paragraph',
    ...(attrs ? { attrs } : {}),
    content: [{ type: 'text', text }],
  }
}

describe('fonte e tamanho nos runs', () => {
  it('textStyle e variableField saem com rFonts (ascii/hAnsi/cs) e sz em meio-pontos', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Texto em Garamond ',
              marks: [
                { type: 'textStyle', attrs: { fontFamily: 'Garamond', fontSizePt: 14 } },
              ],
            },
            {
              type: 'variableField',
              attrs: {
                tag: 'clients.name',
                fontFamily: 'Times New Roman',
                fontSizePt: 12,
                bold: true,
                italic: true,
                underline: true,
              },
            },
          ],
        },
      ])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain(
      '<w:rFonts w:ascii="Garamond" w:hAnsi="Garamond" w:cs="Garamond"/><w:sz w:val="28"/>'
    )
    // A etiqueta [[tag]] herda fonte/tamanho/formatação do campo.
    expect(xml).toContain(
      '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
        '<w:b/><w:i/><w:u w:val="single"/><w:sz w:val="24"/>'
    )
    expect(xml).toContain('[[clients.name]]')
  })

  it('aceita fonte com fallback/caixa diferente e grava o nome canônico', () => {
    expect(normalizeEditorFontFamily('"times new roman", serif')).toBe('Times New Roman')
    const { buffer } = buildDocxFromEditorDoc(
      docWith([
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Oi',
              marks: [{ type: 'textStyle', attrs: { fontFamily: 'arial, sans-serif' } }],
            },
          ],
        },
      ])
    )
    expect(parts(buffer)['word/document.xml']).toContain('w:ascii="Arial"')
  })

  it('tamanho fora de 10–18 é ajustado (clamp documentado), não rejeitado', () => {
    expect(clampEditorFontSizePt(8)).toBe(10)
    expect(clampEditorFontSizePt(20)).toBe(18)
    expect(clampEditorFontSizePt(12)).toBe(12)
    const { buffer } = buildDocxFromEditorDoc(
      docWith([
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'grande',
              marks: [{ type: 'textStyle', attrs: { fontSizePt: 20 } }],
            },
            {
              type: 'variableField',
              attrs: { tag: 'clients.name', fontSizePt: 8 },
            },
          ],
        },
      ])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:sz w:val="36"/>') // 18pt
    expect(xml).toContain('<w:sz w:val="20"/>') // 10pt
  })

  it('fonte fora da lista e tamanho de tipo inválido são rejeitados com mensagem legível', () => {
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Oi',
                marks: [{ type: 'textStyle', attrs: { fontFamily: 'Comic Sans MS' } }],
              },
            ],
          },
        ])
      )
    ).toThrow(/Fonte não permitida.*Comic Sans MS.*Times New Roman/)
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([
          { type: 'paragraph', content: [{ type: 'variableField', attrs: { tag: 'x', fontFamily: 'Papyrus' } }] },
        ])
      )
    ).toThrow(/Fonte não permitida no campo inserido/)
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Oi', marks: [{ type: 'textStyle', attrs: { fontSizePt: '12' } }] },
            ],
          },
        ])
      )
    ).toThrow(/Tamanho da fonte inválido/)
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Oi', marks: [{ type: 'textStyle', attrs: { fontSizePt: 0 } }] },
            ],
          },
        ])
      )
    ).toThrow(/Tamanho da fonte inválido/)
  })
})

describe('parágrafo: espaçamento, recuo e presets', () => {
  it('lineSpacing 1/1.5/2 vira w:line 240/360/480 e before/after em twips (pt*20)', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([
        paragraph('simples', { lineSpacing: 1, spaceBeforePt: 6, spaceAfterPt: 12 }),
        paragraph('um e meio', { lineSpacing: 1.5 }),
        paragraph('duplo', { lineSpacing: 2, spaceBeforePt: 0, spaceAfterPt: 0 }),
      ])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain(
      '<w:spacing w:before="120" w:after="240" w:line="240" w:lineRule="auto"/>'
    )
    expect(xml).toContain('<w:spacing w:after="160" w:line="360" w:lineRule="auto"/>')
    expect(xml).toContain(
      '<w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/>'
    )
  })

  it('firstLineIndent vira w:ind firstLine 709 (~1,25cm)', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('com recuo', { firstLineIndent: true }), paragraph('sem recuo')])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:ind w:firstLine="709"/>')
    expect(xml.match(/firstLine/g)).toHaveLength(1)
  })

  it('preset citação tem recuo esquerdo de 4cm e linha simples', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('citação longa', { stylePreset: 'citacao' })])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:ind w:left="2268"/>')
    expect(xml).toContain('w:line="240"')
    expect(xml).toContain('<w:jc w:val="both"/>')
  })

  it('presets título/cláusula/parágrafo aplicam padrão; attr explícito vence o preset', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([
        paragraph('CONTRATO', { stylePreset: 'titulo' }),
        paragraph('CLÁUSULA PRIMEIRA', { stylePreset: 'clausula' }),
        paragraph('Texto corrido.', { stylePreset: 'paragrafo' }),
        paragraph('Título à esquerda', { stylePreset: 'titulo', textAlign: 'left', lineSpacing: 2 }),
        paragraph('Parágrafo sem recuo', { stylePreset: 'paragrafo', firstLineIndent: false }),
      ])
    )
    const xml = parts(buffer)['word/document.xml']
    // título: centro, negrito, 14pt padrão, keepNext
    expect(xml).toContain('<w:keepNext/>')
    expect(xml).toContain('<w:jc w:val="center"/>')
    expect(xml).toContain('<w:b/><w:sz w:val="28"/>')
    // parágrafo: justificado com recuo de primeira linha
    expect(xml).toContain('<w:ind w:firstLine="709"/>')
    // explícito vence: título à esquerda com linha dupla; parágrafo sem recuo
    expect(xml).toContain('<w:jc w:val="left"/>')
    expect(xml).toContain('w:line="480"')
    expect(xml.match(/firstLine/g)).toHaveLength(1)
  })

  it('attrs de parágrafo inválidos são rejeitados com mensagem legível', () => {
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x', { lineSpacing: 1.25 })]))).toThrow(
      /Espaçamento entre linhas inválido/
    )
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x', { spaceBeforePt: -1 })]))).toThrow(
      /Espaço antes do parágrafo inválido/
    )
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x', { spaceAfterPt: '6' })]))).toThrow(
      /Espaço depois do parágrafo inválido/
    )
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x', { stylePreset: 'rodape' })]))).toThrow(
      /Estilo de parágrafo inválido/
    )
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x', { textAlign: 'middle' })]))).toThrow(
      /Alinhamento do parágrafo inválido/
    )
    expect(() =>
      buildDocxFromEditorDoc(docWith([paragraph('x', { firstLineIndent: 'sim' })]))
    ).toThrow(/Recuo de primeira linha inválido/)
    // null do Tiptap conta como ausente, não como inválido.
    expect(() =>
      buildDocxFromEditorDoc(docWith([paragraph('x', { textAlign: null, stylePreset: null })]))
    ).not.toThrow()
  })
})

describe('página A4, margens, cabeçalho/rodapé e número de página', () => {
  it('margens em cm viram twips (567/cm) e pgSz é A4', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('Oi')], {
        marginTopCm: 2.5,
        marginRightCm: 2,
        marginBottomCm: 2.5,
        marginLeftCm: 3,
      })
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838" w:orient="portrait"/>')
    expect(xml).toContain(
      '<w:pgMar w:top="1418" w:right="1134" w:bottom="1418" w:left="1701"'
    )
  })

  it('cabeçalho e rodapé viram parts com content types, rels e referências no sectPr', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('Oi')], {
        headerText: 'Escritório Demo — Advocacia',
        footerText: 'Documento confidencial',
        showPageNumber: true,
      })
    )
    const zip = parts(buffer)
    expect(zip['word/header1.xml']).toContain('<w:hdr')
    expect(zip['word/header1.xml']).toContain('Escritório Demo — Advocacia')
    expect(zip['word/footer1.xml']).toContain('<w:ftr')
    expect(zip['word/footer1.xml']).toContain('Documento confidencial')
    expect(zip['[Content_Types].xml']).toContain(
      'PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"'
    )
    expect(zip['[Content_Types].xml']).toContain(
      'PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"'
    )
    expect(zip['word/_rels/document.xml.rels']).toContain(
      'relationships/header" Target="header1.xml"'
    )
    expect(zip['word/_rels/document.xml.rels']).toContain(
      'relationships/footer" Target="footer1.xml"'
    )
    const document = zip['word/document.xml']
    const headerRef = document.match(/<w:headerReference w:type="default" r:id="(rId\d+)"\/>/)
    const footerRef = document.match(/<w:footerReference w:type="default" r:id="(rId\d+)"\/>/)
    expect(headerRef).not.toBeNull()
    expect(footerRef).not.toBeNull()
    expect(zip['word/_rels/document.xml.rels']).toContain(`Id="${headerRef![1]}"`)
    expect(zip['word/_rels/document.xml.rels']).toContain(`Id="${footerRef![1]}"`)
    // sectPr na ordem do schema: referências antes de pgSz/pgMar.
    expect(document.indexOf('headerReference')).toBeLessThan(document.indexOf('pgSz'))
    expect(document.indexOf('pgSz')).toBeLessThan(document.indexOf('pgMar'))
  })

  it('número de página é campo PAGE (fldChar begin/instrText/separate/end) no rodapé', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('Oi')], { footerText: 'Página', showPageNumber: true })
    )
    const footer = parts(buffer)['word/footer1.xml']
    const begin = footer.indexOf('<w:fldChar w:fldCharType="begin"/>')
    const instr = footer.indexOf('<w:instrText xml:space="preserve"> PAGE </w:instrText>')
    const separate = footer.indexOf('<w:fldChar w:fldCharType="separate"/>')
    const end = footer.indexOf('<w:fldChar w:fldCharType="end"/>')
    expect(begin).toBeGreaterThan(-1)
    expect(begin).toBeLessThan(instr)
    expect(instr).toBeLessThan(separate)
    expect(separate).toBeLessThan(end)
  })

  it('só número de página cria só o rodapé; vazio e sem número não cria part nenhuma', () => {
    const onlyNumber = parts(
      buildDocxFromEditorDoc(docWith([paragraph('Oi')], { showPageNumber: true })).buffer
    )
    expect(onlyNumber['word/footer1.xml']).toContain(' PAGE ')
    expect(onlyNumber['word/header1.xml']).toBeUndefined()
    expect(onlyNumber['word/document.xml']).not.toContain('headerReference')
    expect(onlyNumber['word/document.xml']).toContain('footerReference')

    const empty = parts(
      buildDocxFromEditorDoc(
        docWith([paragraph('Oi')], { headerText: '  ', footerText: '', showPageNumber: false })
      ).buffer
    )
    expect(empty['word/header1.xml']).toBeUndefined()
    expect(empty['word/footer1.xml']).toBeUndefined()
    expect(empty['word/document.xml']).not.toContain('headerReference')
    expect(empty['word/document.xml']).not.toContain('footerReference')
    expect(empty['[Content_Types].xml']).not.toContain('header+xml')
    expect(empty['word/_rels/document.xml.rels']).not.toContain('header1.xml')
  })

  it('página inválida é rejeitada com mensagem legível', () => {
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x')], { marginLeftCm: -1 }))).toThrow(
      /Margem esquerda inválida/
    )
    expect(() => buildDocxFromEditorDoc(docWith([paragraph('x')], { marginTopCm: 11 }))).toThrow(
      /Margem superior inválida/
    )
    expect(() =>
      buildDocxFromEditorDoc(docWith([paragraph('x')], { marginLeftCm: 9.5, marginRightCm: 9.5 }))
    ).toThrow(/Margens esquerda e direita grandes demais/)
    expect(() =>
      buildDocxFromEditorDoc(docWith([paragraph('x')], { headerText: 'Oi [[clients.name]]' }))
    ).toThrow(/cabeçalho não aceita etiqueta/)
    expect(() =>
      buildDocxFromEditorDoc({ type: 'doc', attrs: { page: 'a4' }, content: [paragraph('x')] })
    ).toThrow(/Configuração de página/)
  })
})

describe('tabela', () => {
  const table = {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', attrs: { header: true }, content: [paragraph('Parcela')] },
          { type: 'tableCell', attrs: { header: true }, content: [paragraph('Valor')] },
        ],
      },
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', content: [paragraph('1')] },
          {
            type: 'tableCell',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'variableField', attrs: { tag: 'contract.contractValue' } }],
              },
            ],
          },
        ],
      },
    ],
  }

  it('gera w:tbl com bordas simples, larguras iguais, cabeçalho negrito/sombreado e [[tag]] na célula', () => {
    const { buffer, tags } = buildDocxFromEditorDoc(
      docWith([table], { marginLeftCm: 3, marginRightCm: 2 })
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('<w:tblBorders>')
    for (const edge of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
      expect(xml).toContain(`<w:${edge} w:val="single"`)
    }
    // Largura útil = 11906 - 1701 - 1134 = 9071; 2 colunas iguais = 4535.
    expect(xml.match(/<w:gridCol w:w="4535"\/>/g)).toHaveLength(2)
    expect(xml.match(/<w:tcW w:w="4535" w:type="dxa"\/>/g)).toHaveLength(4)
    // Cabeçalho: sombreamento leve, negrito e repetição da linha.
    expect(xml).toContain('<w:shd w:val="clear" w:color="auto" w:fill="F2F4F7"/>')
    expect(xml).toContain('<w:tblHeader/>')
    expect(xml).toMatch(/<w:b\/>[\s\S]*Parcela/)
    // Campo dentro da célula vira etiqueta e entra nas tags do modelo.
    expect(xml).toContain('[[contract.contractValue]]')
    expect(tags).toContain('contract.contractValue')
    expect(analyzeTemplate(buffer).tags).toContain('contract.contractValue')
  })

  it('aceita tableHeader do Tiptap e attrs de célula padrão (colspan 1/colwidth null)', () => {
    const tiptapTable = {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('Nome')],
            },
            {
              type: 'tableCell',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('Maria')],
            },
          ],
        },
      ],
    }
    const { buffer } = buildDocxFromEditorDoc(docWith([tiptapTable]))
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('w:fill="F2F4F7"')
    expect(xml).toContain('Maria')
  })

  it('limites e estrutura inválida são rejeitados com mensagem legível', () => {
    const row = (cells: number) => ({
      type: 'tableRow',
      content: Array.from({ length: cells }, () => ({
        type: 'tableCell',
        content: [paragraph('x')],
      })),
    })
    expect(() =>
      buildDocxFromEditorDoc(docWith([{ type: 'table', content: [row(11)] }]))
    ).toThrow(/no máximo 10 colunas/)
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([{ type: 'table', content: Array.from({ length: 101 }, () => row(1)) }])
      )
    ).toThrow(/no máximo 100 linhas/)
    expect(() => buildDocxFromEditorDoc(docWith([{ type: 'table', content: [] }]))).toThrow(
      /Tabela vazia/
    )
    expect(() =>
      buildDocxFromEditorDoc(docWith([{ type: 'table', content: [paragraph('x')] }]))
    ).toThrow(/só pode haver linhas/)
    expect(() =>
      buildDocxFromEditorDoc(
        docWith([
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  { type: 'tableCell', attrs: { colspan: 2 }, content: [paragraph('x')] },
                ],
              },
            ],
          },
        ])
      )
    ).toThrow(/Célula mesclada ainda não é suportada/)
  })
})

describe('bloco de assinatura', () => {
  it('etiquetas de assinatura existem no catálogo com esses nomes exatos', () => {
    const catalog = new Set(DOCUMENT_CATALOG.map((variable) => variable.sourceKey))
    for (const tags of Object.values(SIGNATURE_TAGS)) {
      for (const tag of tags) expect(catalog.has(tag)).toBe(true)
    }
  })

  it.each([
    ['cliente', ['[[clients.name]]', '[[clients.document]]']],
    ['advogado', ['[[lawyer.name]]', '[[lawyer.oab]]', '[[lawyer.ufOab]]']],
    ['responsavel', ['[[responsavel.nome]]', '[[responsavel.cpf]]']],
  ])('assinatura %s: espaço, linha, nome e documento com etiquetas reais', (signer, expected) => {
    const doc = docWith([paragraph('Assinam:'), { type: 'signatureBlock', attrs: { signer } }])
    const { buffer, tags } = buildDocxFromEditorDoc(doc)
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('_________________________________________')
    expect(xml).toContain('w:before="720"') // espaço para assinar
    for (const tag of expected) expect(xml).toContain(tag)
    expect(tags).toEqual(expect.arrayContaining([...SIGNATURE_TAGS[signer as keyof typeof SIGNATURE_TAGS]]))
    expect(editorDocTags(doc as any)).toEqual(tags)
    expect(analyzeTemplate(buffer).tags).toEqual(expect.arrayContaining(tags))
  })

  it('signer inválido ou ausente é rejeitado com mensagem legível', () => {
    expect(() =>
      buildDocxFromEditorDoc(docWith([{ type: 'signatureBlock', attrs: { signer: 'testemunha' } }]))
    ).toThrow(/Bloco de assinatura inválido/)
    expect(() => buildDocxFromEditorDoc(docWith([{ type: 'signatureBlock' }]))).toThrow(
      /Bloco de assinatura inválido/
    )
  })
})

describe('quebra de página', () => {
  it('pageBreak vira w:br w:type="page" em parágrafo', () => {
    const { buffer } = buildDocxFromEditorDoc(
      docWith([paragraph('Página 1'), { type: 'pageBreak' }, paragraph('Página 2')])
    )
    const xml = parts(buffer)['word/document.xml']
    expect(xml).toContain('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    expect(xml.indexOf('Página 1')).toBeLessThan(xml.indexOf('w:type="page"'))
    expect(xml.indexOf('w:type="page"')).toBeLessThan(xml.indexOf('Página 2'))
  })
})

describe('integração com o motor (analyze + render)', () => {
  it('documento completo (página, tabela, assinatura, quebra) analisa e renderiza sem perder parts', () => {
    const { buffer, tags } = buildDocxFromEditorDoc(
      docWith(
        [
          paragraph('CONTRATO', { stylePreset: 'titulo' }),
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    content: [
                      {
                        type: 'paragraph',
                        content: [{ type: 'variableField', attrs: { tag: 'clients.name' } }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { type: 'pageBreak' },
          { type: 'signatureBlock', attrs: { signer: 'advogado' } },
        ],
        { headerText: 'Escritório Demo', footerText: 'Confidencial', showPageNumber: true }
      )
    )
    const analysis = analyzeTemplate(buffer)
    expect(analysis.issues.filter((issue) => issue.level === 'error')).toHaveLength(0)
    expect(analysis.tags).toEqual(expect.arrayContaining(tags))

    const rendered = renderTemplate({
      template: buffer,
      data: {
        'clients.name': 'Maria Silva',
        'lawyer.name': 'Dr. João Souza',
        'lawyer.oab': '123.456',
        'lawyer.ufOab': 'SP',
      },
    })
    expect(rendered.missingTags).toHaveLength(0)
    const zip = parts(rendered.buffer)
    expect(zip['word/document.xml']).toContain('Maria Silva')
    expect(zip['word/document.xml']).toContain('Dr. João Souza')
    expect(zip['word/document.xml']).toContain('OAB ')
    expect(zip['word/document.xml']).not.toContain('[[')
    expect(zip['word/header1.xml']).toContain('Escritório Demo')
    expect(zip['word/footer1.xml']).toContain(' PAGE ')
  })
})

describe('compatibilidade com documento antigo (sem attrs.page nem attrs novos)', () => {
  it('mantém margens de 1440, espaçamento padrão e nenhum cabeçalho/rodapé', () => {
    const oldDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1, textAlign: 'center' },
          content: [{ type: 'text', text: 'PROCURAÇÃO' }],
        },
        {
          type: 'paragraph',
          attrs: { textAlign: 'justify' },
          content: [
            { type: 'text', text: 'Outorgante: ' },
            { type: 'variableField', attrs: { tag: 'clients.name', bold: true } },
            { type: 'text', text: '.' },
          ],
        },
        { type: 'representationBlock' },
      ],
    }
    const { buffer, tags } = buildDocxFromEditorDoc(oldDoc)
    const zip = parts(buffer)
    const xml = zip['word/document.xml']
    expect(xml).toContain('<w:pgSz w:w="11906" w:h="16838" w:orient="portrait"/>')
    expect(xml).toContain('<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"')
    expect(xml).toContain('<w:spacing w:after="160" w:line="360" w:lineRule="auto"/>')
    expect(xml).not.toContain('headerReference')
    expect(xml).not.toContain('footerReference')
    expect(zip['word/header1.xml']).toBeUndefined()
    expect(zip['word/footer1.xml']).toBeUndefined()
    expect(tags).toEqual(
      expect.arrayContaining(['clients.name', 'representacao.frase', 'responsavel.nome'])
    )
    expect(validateEditorDoc(oldDoc)).toBe(oldDoc)
  })
})
