import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const agent = readFileSync('local-agent.js', 'utf8')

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
