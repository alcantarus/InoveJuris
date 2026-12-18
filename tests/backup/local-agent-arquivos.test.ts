import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const agent = fs.readFileSync('local-agent.js', 'utf8')

describe('conjunto de arquivos do backup do agente local', () => {
  it('completo com Storage são 4 arquivos: dump, globais, storage e manifesto', () => {
    expect(agent).toContain('expected_files: arquivosManifesto.length + 1')
    expect(agent).toContain('Completo com Storage = 4')
  })

  it('ZIP do Storage nasce .partial e só ganha o nome final fechado e não vazio', () => {
    expect(agent).toContain('const destinoTmp = `${destino}.partial`')
    expect(agent).toContain("incluidos === 0 || archive.pointer() === 0")
    expect(agent).toContain('fs.renameSync(destinoTmp, destino)')
  })

  it('reconciliação com o Drive só envia .enc e manifesto, nunca plaintext ou vazio', () => {
    expect(agent).toContain('storage\\.zip)\\.enc$')
    expect(agent).not.toContain('storage\\.zip)(\\.enc)?$')
    expect(agent).toContain('arquivo_vazio_nao_enviado')
  })

  it('completo exige globais além do dump', () => {
    expect(agent).toContain('Boolean(dumpInfo) && Boolean(globaisInfo)')
  })

  it('carimbo do conjunto é fixo do início e igual nos 4 arquivos', () => {
    expect(agent).toContain('function carimboInicioBackup(meta = {}, agora = new Date())')
    expect(agent).toContain('const carimbo = carimboInicioBackup(meta)')
    expect(agent).toContain('meta: metaComCarimbo')
    expect(agent).toContain('item.carimbo')
    expect(agent).toContain('const carimbo = carimboEntrada || carimboInicioBackup(meta)')
    expect(agent).not.toContain('const carimbo = carimboBrasilia()')
    expect(agent).toContain("nomeArquivoBackup('completo', extensao, carimbo)")
    expect(agent).toContain("nomeArquivoBackup('globais', 'sql', carimbo)")
    expect(agent).toContain("nomeArquivoBackup('storage', 'zip', carimbo)")
    expect(agent).toContain("nomeArquivoBackup('manifesto', 'json', carimbo)")
    expect(agent).toContain('validarCarimboUnicoArquivos(arquivos, carimbo)')
  })

  it('lerValorConfiguracao existe para preferências, config, pedidos e kit', () => {
    expect(agent).toContain('function lerValorConfiguracao(value) {')
    expect(agent).toContain('...lerValorConfiguracao(data[0].value)')
    expect(agent).toContain('const pedido = lerValorConfiguracao(row.value)')
  })

  it('retry reaproveita o carimbo do pedido, mesmo virando o minuto', () => {
    expect(agent).toContain('const carimboPedido = carimboInicioBackup({')
    expect(agent).toContain('carimbo_backup: carimboPedido')
    expect(agent).toContain('requested_at: requestedAt')
  })

  it('reconciliação envia o conjunto mais novo primeiro, sem ficar atrás dos atrasados', () => {
    expect(agent).toContain('Mais novo primeiro')
    expect(agent).toContain('return db - da || b.localeCompare(a)')
  })
})

describe('catálogo de backups do agente local', () => {
  it('falha antes do manifesto registra nome pretendido e nenhum destino inventado', () => {
    expect(agent).toContain('const nomePretendido =')
    expect(agent).toContain('nomeArquivoBackup(\'completo\', extensaoPretendida, carimbo, true)')
    expect(agent).toContain('const temArquivoLocal = arquivos.some')
    expect(agent).toContain("...(temArquivoLocal ? ['local'] : [])")
    expect(agent).not.toContain("destinations: ['local', ...(destinoDrive ? ['google_drive'] : [])]")
  })

  it('upload recusado fecha o stream e não vaza descritor até EMFILE', () => {
    expect(agent).toContain('corpo.destroy();')
    expect(agent).toContain('terminava em EMFILE no pg_dump seguinte')
  })
})

type ValidacaoConjunto = {
  ok: boolean
  nomes: string[]
  escopo: { environment: string; organizationId: string | null } | null
  divergencias: Array<{ motivo: string }>
}

// O agente não é importável (sobe o processo ao carregar), então o validador
// de conjunto é extraído do fonte e exercitado com arquivos reais.
function carregarValidadorConjunto() {
  const ini = agent.indexOf('const REGEX_ARTEFATO_BACKUP_ENC')
  const fim = agent.indexOf('async function sincronizarBackupsLocaisDrive')
  expect(ini).toBeGreaterThan(-1)
  expect(fim).toBeGreaterThan(ini)
  const carimboDeNomeBackup = (nome: string) =>
    nome.match(/^backup-(\d{2}-\d{2}-\d{4}-\d{2}-\d{2})-/)?.[1] ?? null
  const factory = new Function(
    'fs',
    'path',
    'carimboDeNomeBackup',
    `${agent.slice(ini, fim)}\nreturn validarConjuntoBackupLocal`
  ) as (
    fsModule: typeof fs,
    pathModule: typeof path,
    carimboFn: typeof carimboDeNomeBackup
  ) => (pasta: string, carimbo: string, nomes: string[]) => ValidacaoConjunto
  return factory(fs, path, carimboDeNomeBackup)
}

describe('reconciliação só considera conjunto completo e íntegro', () => {
  const validar = carregarValidadorConjunto()
  const carimbo = '18-12-2026-16-36'
  const pastas: string[] = []

  afterEach(() => {
    for (const pasta of pastas.splice(0)) {
      fs.rmSync(pasta, { recursive: true, force: true })
    }
  })

  function montarConjunto(opcoes: {
    storageBytes?: number
    storagePlaintext?: number
    expectedFiles?: number
    tamanhoDumpManifesto?: number
    omitir?: string[]
    extras?: Record<string, number>
    semManifesto?: boolean
  } = {}) {
    const pasta = fs.mkdtempSync(path.join(tmpdir(), 'inovejuris-conjunto-'))
    pastas.push(pasta)
    const artefatos = [
      { name: `backup-${carimbo}-completo.dump.enc`, size: 4096, plaintext_size: 8192 },
      { name: `backup-${carimbo}-globais.sql.enc`, size: 1024, plaintext_size: 2048 },
      {
        name: `backup-${carimbo}-storage.zip.enc`,
        size: opcoes.storageBytes ?? 8192,
        plaintext_size: opcoes.storagePlaintext ?? 16384,
      },
    ]
    for (const artefato of artefatos) {
      if (opcoes.omitir?.includes(artefato.name)) continue
      fs.writeFileSync(path.join(pasta, artefato.name), Buffer.alloc(artefato.size, 1))
    }
    for (const [nome, tamanho] of Object.entries(opcoes.extras ?? {})) {
      fs.writeFileSync(path.join(pasta, nome), Buffer.alloc(tamanho, 1))
    }
    if (!opcoes.semManifesto) {
      const files = artefatos.map((artefato) =>
        artefato.name.includes('completo') && opcoes.tamanhoDumpManifesto
          ? { ...artefato, size: opcoes.tamanhoDumpManifesto }
          : artefato
      )
      fs.writeFileSync(
        path.join(pasta, `backup-${carimbo}-manifesto.json`),
        JSON.stringify({
          environment: 'production',
          organization_id: 'org-teste',
          files,
          expected_files: opcoes.expectedFiles ?? files.length + 1,
        })
      )
    }
    return () => validar(pasta, carimbo, fs.readdirSync(pasta))
  }

  it('conjunto completo de 4 arquivos valida com escopo do manifesto', () => {
    const resultado = montarConjunto()()
    expect(resultado.ok).toBe(true)
    expect(resultado.nomes).toHaveLength(4)
    expect(resultado.escopo).toEqual({
      environment: 'production',
      organizationId: 'org-teste',
    })
  })

  it('dump órfão sem manifesto é divergente e nunca ganha escopo default', () => {
    const resultado = montarConjunto({
      semManifesto: true,
      omitir: [
        `backup-${carimbo}-globais.sql.enc`,
        `backup-${carimbo}-storage.zip.enc`,
      ],
    })()
    expect(resultado.ok).toBe(false)
    expect(resultado.nomes).toEqual([])
    expect(resultado.escopo).toBeNull()
    expect(resultado.divergencias.map((d) => d.motivo)).toContain('manifesto_ausente')
    expect(agent).not.toContain('escopoDoManifestoLocal')
  })

  it('storage placeholder de 296 bytes com plaintext 0 é divergente', () => {
    const resultado = montarConjunto({ storageBytes: 296, storagePlaintext: 0 })()
    expect(resultado.ok).toBe(false)
    expect(resultado.divergencias.map((d) => d.motivo)).toContain(
      'storage_placeholder_vazio'
    )
  })

  it('storage pequeno real com plaintext maior que zero valida', () => {
    const resultado = montarConjunto({ storageBytes: 800, storagePlaintext: 500 })()
    expect(resultado.ok).toBe(true)
  })

  it('.partial do mesmo carimbo invalida o conjunto', () => {
    const resultado = montarConjunto({
      extras: { [`backup-${carimbo}-storage.zip.partial`]: 0 },
    })()
    expect(resultado.ok).toBe(false)
    expect(resultado.divergencias.map((d) => d.motivo)).toContain(
      'arquivo_parcial_presente'
    )
  })

  it('artefato ausente, tamanho divergente e expected_files divergente barram', () => {
    const ausente = montarConjunto({
      omitir: [`backup-${carimbo}-globais.sql.enc`],
    })()
    expect(ausente.divergencias.map((d) => d.motivo)).toContain('artefato_ausente')

    const tamanho = montarConjunto({ tamanhoDumpManifesto: 9999 })()
    expect(tamanho.divergencias.map((d) => d.motivo)).toContain(
      'tamanho_divergente_do_manifesto'
    )

    const esperado = montarConjunto({ expectedFiles: 5 })()
    expect(esperado.divergencias.map((d) => d.motivo)).toContain(
      'expected_files_divergente'
    )
  })

  it('artefato solto fora do manifesto invalida o conjunto', () => {
    const resultado = montarConjunto({
      extras: { [`backup-${carimbo}-completo.sql.enc`]: 2048 },
    })()
    expect(resultado.ok).toBe(false)
    expect(resultado.divergencias.map((d) => d.motivo)).toContain(
      'artefato_fora_do_manifesto'
    )
  })
})

describe('migração LGPD e ZIP do Storage sem placeholder', () => {
  it('plaintext de 0 byte não é criptografado e placeholder é removido', () => {
    expect(agent).toContain('Placeholder vazio removido sem criptografar')
    expect(agent).toContain('plaintext_vazio_placeholder_removido')
    expect(agent).toContain('placeholder_vazio_removido')
  })

  it('manifesto só sai verificado com o conjunto íntegro', () => {
    expect(agent).toContain('verified: integroFinal')
    expect(agent).toContain('Manifesto rebaixado para nao verificado')
    expect(agent).toContain('artefato_esperado_ausente')
    expect(agent).not.toContain('verified: temArquivos')
  })

  it('falha do ZIP apaga o .partial só depois de fechar o stream', () => {
    expect(agent).toContain("output.once('close'")
    expect(agent).toContain('output.destroy()')
    expect(agent).toContain('Windows: apagar o .partial com o stream ainda aberto')
  })
})
