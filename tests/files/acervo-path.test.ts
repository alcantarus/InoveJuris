import { describe, expect, it } from 'vitest'
import { folderPath, legacyFolderPath } from '@/lib/files/path'

const ORG = '11111111-2222-3333-4444-555555555555'

describe('padrão legível de pastas do Acervo', () => {
  it('upload novo vai para Acervo/<Organização>/<Produção|Homologação>/...', () => {
    expect(
      folderPath({
        organizationName: 'Escritório Demo',
        organizationId: ORG,
        environment: 'production',
        module: 'documentos',
        clientName: 'Maria Silva',
        clientId: 7,
      })
    ).toEqual(['Acervo', 'Escritório Demo (11111111)', 'Produção', 'Documentos', 'Maria Silva (7)'])
    expect(
      folderPath({ organizationName: 'Escritório Demo', organizationId: ORG, environment: 'test', module: 'documentos' })
    ).toEqual(['Acervo', 'Escritório Demo (11111111)', 'Homologação', 'Documentos'])
  })

  it('produção e homologação da mesma org não dividem pasta', () => {
    const prod = folderPath({ organizationName: 'Escritório Demo', organizationId: ORG, environment: 'production' }).join('/')
    const test = folderPath({ organizationName: 'Escritório Demo', organizationId: ORG, environment: 'test' }).join('/')
    expect(prod).not.toBe(test)
    expect(prod).not.toContain(ORG)
    expect(test).not.toContain('/test')
    expect(prod).not.toContain('/production')
  })

  it('sem org/ambiente válidos o upload é recusado, nunca cai no legado', () => {
    expect(() => folderPath({ organizationId: '', environment: 'production' })).toThrow(
      /organization_id/
    )
    expect(() => folderPath({ organizationId: ORG, environment: 'staging' })).toThrow(
      /environment/
    )
    expect(() =>
      folderPath({ organizationId: '../outra-org', environment: 'production' })
    ).toThrow(/organization_id/)
  })

  it('caminho legado continua reconhecível para leitura/diagnóstico', () => {
    expect(
      legacyFolderPath({ orgName: 'Escritório Demo', module: 'documentos' })
    ).toEqual(['Acervo', 'Escritório Demo', 'Documentos'])
  })
})
