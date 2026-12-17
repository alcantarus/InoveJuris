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
      'Clientes',
      'Maria Silva (7)',
      'Documentos gerados',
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
      const chamadas = fonte.match(/(?:folderPath|tenantAcervoSegments|resolveGoogleAcervoDrive)\(\{[\s\S]*?\}\)/g) ?? []
      expect(chamadas.length, arquivo).toBeGreaterThan(0)
      // A chamada ao resolvedor tem objeto aninhado (rota); o nome da
      // organização precisa estar no gravador, não só no helper.
      expect(fonte, arquivo).toContain('organizationName:')
      expect(fonte, arquivo).not.toContain("segmentos = [ctx.environment")
      // Sem a identidade da organização, a resolução da pasta não sabe
      // reaproveitar a existente nem provar colisão: sufixo voltaria.
      // Gravador direto declara o índice; quem usa o resolvedor central
      // recebe o índice dele (0 tenant, 1 legado), conferido no helper.
      if (fonte.includes('resolveGoogleAcervoDrive')) {
        expect(fonte, arquivo).toContain('destino.organizationSegmentIndex')
      } else {
        expect(fonte, arquivo).toContain('organizationSegmentIndex:')
      }
      expect(fonte, arquivo).toContain('organizationId:')
    }
  })

  it('resolvedor central mantém índice da organização por rota', () => {
    const helper = read('lib/google/acervo-drive.ts')
    expect(helper).toContain('segments: tenantAcervoSegments(pathParts)')
    expect(helper).toContain('segments: folderPath(pathParts)')
    expect(helper).toContain('organizationSegmentIndex: 0')
    expect(helper).toContain('organizationSegmentIndex: 1')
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

  it('tudo do cliente numa pasta só; Modelos e Marketing no ambiente', () => {
    const base = {
      organizationName: 'Alcântara Advocacia',
      organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
      environment: 'production',
      clientName: 'Maria Silva',
      clientId: 7,
    }
    expect(folderPath({ ...base, module: 'clientes' })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção', 'Clientes', 'Maria Silva (7)', 'Anexos',
    ])
    expect(folderPath({ ...base, module: 'documentos' })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção', 'Clientes', 'Maria Silva (7)', 'Documentos gerados',
    ])
    expect(folderPath({ ...base, module: 'contratos' })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção', 'Clientes', 'Maria Silva (7)', 'Contratos',
    ])
    // Modelo não é de cliente nenhum: Modelos no nível do ambiente.
    expect(folderPath({ ...base, module: 'documentos', clientName: undefined, clientId: undefined })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção', 'Modelos',
    ])
    expect(folderPath({ ...base, module: 'marketing', clientName: undefined, clientId: undefined })).toEqual([
      'Acervo', 'Alcântara Advocacia', 'Produção', 'Marketing',
    ])
  })

  it('matriz completa: produção e homologação × todos os tipos', () => {
    const esperado: Record<string, string[]> = {
      clientes: ['Clientes', 'Maria Silva (7)', 'Anexos'],
      documentos: ['Clientes', 'Maria Silva (7)', 'Documentos gerados'],
      contratos: ['Clientes', 'Maria Silva (7)', 'Contratos'],
      marketing: ['Marketing'],
    }
    for (const [environment, rotulo] of [['production', 'Produção'], ['test', 'Homologação']] as const) {
      for (const [modulo, cauda] of Object.entries(esperado)) {
        const caminho = folderPath({
          organizationName: 'InoveJuris Demonstração',
          organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
          environment,
          module: modulo,
          clientName: modulo === 'marketing' ? undefined : 'Maria Silva',
          clientId: modulo === 'marketing' ? undefined : 7,
        })
        expect(caminho).toEqual(['Acervo', 'InoveJuris Demonstração', rotulo, ...cauda])
        expect(caminho.join('/')).not.toMatch(/\b(production|test)\b/)
        expect(caminho.join('/')).not.toContain('cf4c416b')
      }
      // Modelo nos dois ambientes, fora de pasta de cliente.
      expect(folderPath({
        organizationName: 'InoveJuris Demonstração',
        organizationId: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
        environment,
        module: 'documentos',
      })).toEqual(['Acervo', 'InoveJuris Demonstração', rotulo, 'Modelos'])
    }
    // Comprovante de despesa: Clientes/<cliente>/Contratos, nos dois ambientes.
    for (const [environment, rotulo] of [['production', 'Produção'], ['test', 'Homologação']] as const) {
      expect(tenantAcervoSegments({
        organizationName: 'Alcântara Advocacia',
        organizationId: 'eaf29983-1998-40a4-bd07-03ea09b4adfa',
        environment,
        module: 'contratos',
        clientName: 'Maria Silva',
        clientId: 7,
      })).toEqual(['Alcântara Advocacia', rotulo, 'Clientes', 'Maria Silva (7)', 'Contratos'])
    }
  })

  it('modelo do fluxo antigo também cai em Modelos', () => {
    const cliente = read('lib/storage-client.ts')
    expect(cliente).toContain("templates: 'documentos'")
    expect(cliente).toContain("bucket === 'templates' ? 'modelo'")
    // Quem decide a pasta é a função central: documentos sem cliente =
    // Modelos. Nenhum gravador acrescenta Modelos por conta própria
    // (senão viraria Modelos/Modelos).
    expect(read('lib/files/path.ts')).toContain("out.push('Modelos')")
    expect(read('app/api/files/route.ts')).not.toContain("[...segmentos, 'Modelos']")
    expect(read('lib/documents/template-versions.ts')).not.toContain("'Modelos',")
  })

  it('chunk não escolhe pasta e agente local usa Backups plural', () => {
    const chunk = read('app/api/files/chunk/route.ts')
    expect(chunk).not.toContain('folderPath')
    expect(chunk).not.toContain('ensureFolder')
    expect(chunk).toContain("alvo.pathname.startsWith('/upload/drive/v3/files')")
    const agente = read('local-agent.js')
    expect(agente).toContain("process.env.GOOGLE_DRIVE_BACKUP_FOLDER || 'InoveJuris/Backups'")
    expect(agente).not.toContain("'InoveJuris/Backup'")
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
    for (const nome of ['Produção', 'Homologação', 'Clientes', 'Anexos', 'Documentos gerados', 'Contratos', 'Modelos', 'Marketing', 'Backups']) {
      expect(tela).toContain(nome)
    }
    for (const inventada of ['Artes', 'Campanhas', 'Materiais', 'Assinados', 'Documentos']) {
      expect(tela).not.toContain(`nome: '${inventada}'`)
    }
  })
})
