import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Trava do PADRÃO RESPONSIVO (docs/PADRAO-RESPONSIVO-20261216.md).
 *
 * Varre app/ e components/ e reprova largura fixa perigosa — o defeito que
 * faz a página rolar de lado no celular:
 *  1. w-[Npx] com N > 400 sem max-w- na mesma classe (painel/modal fixo);
 *  2. w-N (escala Tailwind) acima de w-100 (400px) sem max-w-;
 *  3. min-w-[Npx] com N > 480 fora de contêiner rolável
 *     (overflow-x-auto / .ij-table-wrap / .ij-scroll-x logo acima);
 *  4. w-screen / width:100vw (100vw inclui a barra de rolagem e estoura);
 *  5. grid-cols-N fixo com N >= 5 (grade que não colapsa no celular);
 *  6. style={{ width/minWidth: N }} com N > 400.
 *
 * Classes com prefixo de breakpoint (sm:/md:/lg:/xl:) não são avaliadas:
 * largura fixa só a partir do tablet/desktop é o padrão correto.
 * w-[min(...)] / w-[calc(...)] também passam: já nascem limitadas.
 *
 * Para liberar um caso legítimo, adicione em EXCECOES com o motivo — nunca
 * baixe o limiar nem desligue a regra. Exceção sem uso também reprova,
 * para a lista não virar depósito.
 */

const RAIZ = path.resolve(__dirname, '..', '..')
const PASTAS = ['app', 'components']

interface Excecao {
  arquivo: string
  trecho: string
  motivo: string
}

const EXCECOES: Excecao[] = [
  {
    arquivo: 'components/calendario/CalendarGrid.tsx',
    trecho: 'grid-cols-7',
    motivo: 'calendário: 7 colunas são os dias da semana; no celular os chips viram contador',
  },
  {
    arquivo: 'components/settings/BackupCenterTab.tsx',
    trecho: 'grid-cols-7',
    motivo: 'calendário de agendamento do backup: 7 colunas são os dias da semana',
  },
  {
    arquivo: 'app/calendario/page.tsx',
    trecho: 'grid-cols-7',
    motivo: 'seletor CSS do calendário (não é layout): estiliza as 7 colunas de dias',
  },
]

// Cópias legadas "* -1.tsx" não são rota nem importadas; ficam fora da trava
// até serem apagadas (não é permissão para criar tela nova assim).
const IGNORAR = /-1\.tsx$/

function listarTsx(dir: string): string[] {
  const saida: string[] = []
  for (const nome of readdirSync(dir)) {
    const completo = path.join(dir, nome)
    if (statSync(completo).isDirectory()) {
      if (nome === 'node_modules') continue
      saida.push(...listarTsx(completo))
    } else if (nome.endsWith('.tsx') && !IGNORAR.test(nome)) {
      saida.push(completo)
    }
  }
  return saida
}

interface Violacao {
  arquivo: string
  linha: number
  regra: string
  trecho: string
}

function varrer(): Violacao[] {
  const violacoes: Violacao[] = []
  for (const pasta of PASTAS) {
    for (const arquivo of listarTsx(path.join(RAIZ, pasta))) {
      const relativo = path.relative(RAIZ, arquivo).split(path.sep).join('/')
      const linhas = readFileSync(arquivo, 'utf8').split(/\r?\n/)
      linhas.forEach((linha, indice) => {
        const numero = indice + 1
        const registrar = (regra: string, trecho: string) =>
          violacoes.push({ arquivo: relativo, linha: numero, regra, trecho })

        // 1) w-[Npx] grande sem max-w-
        for (const m of linha.matchAll(/(?<![\w:-])w-\[(\d+)px\]/g)) {
          if (Number(m[1]) > 400 && !linha.includes('max-w-')) {
            registrar('largura fixa >400px sem max-w-', m[0])
          }
        }
        // 2) w-N da escala (1 unidade = 4px) acima de 400px sem max-w-
        for (const m of linha.matchAll(/(?<![\w:-])w-(\d+)\b/g)) {
          if (Number(m[1]) > 100 && !linha.includes('max-w-')) {
            registrar('largura fixa da escala >400px sem max-w-', m[0])
          }
        }
        // 3) min-w-[Npx] grande fora de contêiner rolável
        for (const m of linha.matchAll(/(?<![\w:-])min-w-\[(\d+)px\]/g)) {
          if (Number(m[1]) <= 480 || linha.includes('max-w-')) continue
          const contexto = linhas.slice(Math.max(0, indice - 6), indice + 1).join('\n')
          const rolavel =
            contexto.includes('overflow-x-auto') ||
            contexto.includes('ij-table-wrap') ||
            contexto.includes('ij-scroll-x')
          if (!rolavel) registrar('min-w grande fora de contêiner rolável', m[0])
        }
        // 4) 100vw estoura com a barra de rolagem
        if (/(?<![\w:-])w-screen\b/.test(linha)) registrar('w-screen proibido', 'w-screen')
        if (/width:\s*['"]100vw['"]/.test(linha)) registrar('width 100vw proibido', '100vw')
        // 5) grade fixa que não colapsa
        for (const m of linha.matchAll(/(?<![\w:-])grid-cols-(\d+)\b/g)) {
          if (Number(m[1]) >= 5) registrar('grid-cols fixo >=5 sem breakpoint', m[0])
        }
        // 6) largura fixa via style inline
        for (const m of linha.matchAll(/\b(?:width|minWidth):\s*(\d{3,})\b/g)) {
          if (Number(m[1]) > 400) registrar('style width/minWidth >400', m[0])
        }
      })
    }
  }
  return violacoes
}

describe('padrão responsivo', () => {
  it('nenhuma largura fixa perigosa em app/ e components/', () => {
    const violacoes = varrer()
    const naoLiberadas = violacoes.filter(
      (v) => !EXCECOES.some((e) => e.arquivo === v.arquivo && v.trecho.includes(e.trecho)),
    )
    const relatorio = naoLiberadas
      .map((v) => `${v.arquivo}:${v.linha} [${v.regra}] ${v.trecho}`)
      .join('\n')
    expect(naoLiberadas, `Violações do padrão responsivo:\n${relatorio}`).toEqual([])
  })

  it('toda exceção da allowlist ainda é usada (sem exceção morta)', () => {
    const violacoes = varrer()
    for (const excecao of EXCECOES) {
      const usada = violacoes.some(
        (v) => v.arquivo === excecao.arquivo && v.trecho.includes(excecao.trecho),
      )
      expect(usada, `Exceção morta, remova: ${excecao.arquivo} ${excecao.trecho}`).toBe(true)
    }
  })

  it('a trava pega violação nova óbvia (autoteste das regras)', () => {
    // Simula as expressões sobre trechos sintéticos, sem tocar em arquivo real.
    const casos: Array<[string, RegExp]> = [
      ['<div className="w-[900px]">', /(?<![\w:-])w-\[(\d+)px\]/],
      ['<div className="min-w-[900px]">', /(?<![\w:-])min-w-\[(\d+)px\]/],
      ['<div className="grid grid-cols-6">', /(?<![\w:-])grid-cols-(\d+)\b/],
    ]
    for (const [trecho, regex] of casos) {
      expect(regex.test(trecho), trecho).toBe(true)
    }
    // E não pega o padrão correto com breakpoint / limite.
    expect(/(?<![\w:-])w-\[(\d+)px\]/.test('<div className="sm:w-[900px]">')).toBe(false)
    expect(/(?<![\w:-])w-\[(\d+)px\]/.test('<div className="w-[min(900px,100%)]">')).toBe(false)
  })
})
