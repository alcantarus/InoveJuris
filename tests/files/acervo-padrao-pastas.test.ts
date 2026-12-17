import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { folderPath, tenantAcervoSegments } from '@/lib/files/path'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('padrão único de gravação no Acervo', () => {
  it('conta legada e conta do escritório usam a mesma árvore legível', () => {
    const base = {
      organizationName: 'Alcântara Advocacia',
      organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
      environment: 'test',
      module: 'documentos',
      clientName: 'Maria Silva',
      clientId: 7,
    }
    expect(folderPath(base)).toEqual(['Acervo', ...tenantAcervoSegments(base)])
    expect(folderPath(base)).toEqual([
      'Acervo',
      'Alcântara Advocacia',
      'Homologação',
      'Documentos',
      'Maria Silva (7)',
    ])
  })

  it('todos os gravadores do Acervo passam o nome da organização', () => {
    const gravadores = [
      'app/api/files/route.ts',
      'lib/documents/acervo-save.ts',
      'lib/documents/template-versions.ts',
    ]
    for (const arquivo of gravadores) {
      const fonte = read(arquivo)
      const chamadas = fonte.match(/folderPath\(\{[\s\S]*?\}\)/g) ?? []
      expect(chamadas.length, arquivo).toBeGreaterThan(0)
      for (const chamada of chamadas) {
        expect(chamada, arquivo).toContain('organizationName:')
      }
      expect(fonte, arquivo).not.toContain("segmentos = [ctx.environment")
      // Sem a identidade da organização, a resolução da pasta não sabe
      // reaproveitar a existente nem provar colisão: sufixo voltaria.
      expect(fonte, arquivo).toContain('organizationSegmentIndex:')
      expect(fonte, arquivo).toContain('organizationId:')
    }
  })

  it('download legado continua pelo índice, sem depender do caminho', () => {
    const download = read('app/api/files/[id]/route.ts')
    const modelo = read('lib/documents/acervo.ts')
    expect(download).toContain('downloadFromDrive(row.drive_file_id, token, range)')
    expect(download).toContain('row.organization_id !== ctx.organizationId')
    expect(download).toContain('row.environment !== ctx.environment')
    expect(modelo).toContain('downloadFromDrive(file.drive_file_id, token)')
    expect(modelo).toContain('file.organization_id !== input.organizationId')
    expect(modelo).toContain('file.environment !== input.environment')
  })
})

describe('árvore completa do Drive: Acervo e Backups', () => {
  it('Backups é plural em integração, Backup web, agente local e tela', () => {
    const fontes = [
      'lib/google/connection.ts',
      'lib/google-drive.ts',
      'components/settings/GoogleIntegrationSection.tsx',
      'components/settings/BackupCenterTab.tsx',
    ]
    for (const arquivo of fontes) {
      const fonte = read(arquivo)
      expect(fonte, arquivo).toContain('InoveJuris/Backups')
      expect(fonte, arquivo).not.toContain("findOrCreateFolder(scope, 'Backup'")
    }
    // O singular só pode aparecer como reconhecimento do padrão antigo
    // a migrar, nunca como pasta nova criada.
    const conexao = read('lib/google/connection.ts')
    expect(conexao).toContain("escolhida.name === 'InoveJuris/Backup'")
    expect(conexao).toContain("nome: 'Backups'")
  })

  it('módulos do Acervo têm nome legível e Documentos tem Modelos', () => {
    for (const modulo of ['clientes', 'documentos', 'marketing', 'contratos']) {
      const caminho = folderPath({
        organizationName: 'Alcântara Advocacia',
        organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
        environment: 'production',
        module: modulo,
      })
      expect(caminho.slice(0, 3)).toEqual([
        'Acervo',
        'Alcântara Advocacia',
        'Produção',
      ])
      expect(caminho[3]).toBe(modulo[0].toUpperCase() + modulo.slice(1))
    }
    expect(read('lib/documents/template-versions.ts')).toContain("'Modelos'")
  })

  it('templates de Marketing gravam no Acervo, Supabase só é reserva', () => {
    // MarketingTab sobe a arte com uploadStorageFile('marketing'); o
    // storage-client manda ao Acervo (módulo marketing) e só cai no
    // Supabase Storage quando o Drive não está configurado (503).
    const cliente = read('lib/storage-client.ts')
    expect(cliente).toContain("marketing: 'marketing'")
    expect(cliente).toContain('uploadAoAcervo')
    expect(cliente).toContain('Acervo primeiro; Supabase quando o Drive não está configurado')
    expect(read('components/settings/MarketingTab.tsx')).toContain("uploadStorageFile('marketing'")
    // Sem cliente: a arte cai direto na pasta Marketing do ambiente.
    expect(folderPath({
      organizationName: 'Alcântara Advocacia',
      organizationId: 'eaf29983-1998-40a4-bd07-03ea09b4adfa',
      environment: 'production',
      module: 'marketing',
    })).toEqual(['Acervo', 'Alcântara Advocacia', 'Produção', 'Marketing'])
    // A tela de Armazenamento mostra a árvore canônica, sem subpastas inventadas.
    const tela = read('components/settings/StorageTab.tsx')
    for (const nome of ['Produção', 'Homologação', 'Marketing', 'Backups']) {
      expect(tela).toContain(nome)
    }
    for (const inventada of ['Artes', 'Campanhas', 'Materiais', 'Gerados', 'Assinados']) {
      expect(tela).not.toContain(`nome: '${inventada}'`)
    }
  })
})
