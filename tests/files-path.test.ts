import { describe, expect, it } from 'vitest'
import {
  STORAGE_FOLDER,
  clientFolder,
  folderPath,
  legacyFolderPath,
  moduleFolder,
  safeFileName,
  sanitizeSegment,
} from '@/lib/files/path'

describe('acervo do Drive · caminhos', () => {
  it('remove separadores, caracteres proibidos e travessia de diretório', () => {
    expect(sanitizeSegment('../../etc/passwd')).toBe('etc-passwd')
    expect(sanitizeSegment('a\\b:c*d?e"f<g>h|i')).toBe('a-b-c-d-e-f-g-h-i')
    expect(sanitizeSegment('nome\u0000com\u001fnulo')).toBe('nomecomnulo')
    expect(sanitizeSegment('   ')).toBe('sem-nome')
  })

  it('limita o tamanho e normaliza espaços', () => {
    expect(sanitizeSegment('x'.repeat(200), 12)).toHaveLength(12)
    expect(sanitizeSegment('  a    b  ')).toBe('a b')
  })

  it('desempata homônimos pelo id do cliente', () => {
    expect(clientFolder('João Silva', 12)).toBe('João Silva (12)')
    expect(clientFolder('João Silva', 99)).toBe('João Silva (99)')
    expect(clientFolder('João Silva', 12)).not.toBe(clientFolder('João Silva', 99))
  })

  it('monta a árvore organização legível → ambiente legível → módulo → cliente', () => {
    const organizationId = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'
    expect(folderPath({ organizationName: 'Alcântara Advocacia', organizationId, environment: 'production', module: 'clientes', clientName: 'Adriano', clientId: 123 }))
      .toEqual([STORAGE_FOLDER, 'Alcântara Advocacia (eaf29983)', 'Produção', 'Clientes', 'Adriano (123)'])
    expect(folderPath({ organizationName: 'Alcântara Advocacia', organizationId, environment: 'test' }))
      .toEqual([STORAGE_FOLDER, 'Alcântara Advocacia (eaf29983)', 'Homologação'])
    expect(() => folderPath({ organizationId: '../outra-org', environment: 'production' })).toThrow()
    expect(() => folderPath({ organizationId, environment: 'homologacao' })).toThrow()
  })

  it('mantém o caminho legado só para reconhecer pasta antiga', () => {
    expect(legacyFolderPath({ orgName: 'Alcantara Advocacia', module: 'clientes', clientName: 'Adriano', clientId: 123 }))
      .toEqual([STORAGE_FOLDER, 'Alcantara Advocacia', 'Clientes', 'Adriano (123)'])
  })

  it('rotula módulos conhecidos e sanitiza desconhecidos', () => {
    expect(moduleFolder('documentos')).toBe('Documentos')
    expect(moduleFolder('foo/bar')).toBe('foo-bar')
  })

  it('gera nome de arquivo único e sem extensão perigosa', () => {
    const d = new Date(2026, 11, 15)
    expect(safeFileName('Procuração Adriano.PDF', '7f3c', d)).toBe('7f3c-Procuração Adriano-2026-12-15.pdf')
    expect(safeFileName('../../evil.sh', 'abc', d)).toBe('abc-evil-2026-12-15.sh')
    expect(safeFileName('sem-extensao', 'abc', d)).toBe('abc-sem-extensao-2026-12-15.bin')
  })
})
