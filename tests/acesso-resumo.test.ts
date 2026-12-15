import { describe, expect, it } from 'vitest'
import { nivelDoModulo, resumirAcesso, ROTULO_NIVEL } from '@/lib/acesso-resumo'

const MODULOS = [
  { prefixo: 'clients', rotulo: 'Clientes' },
  { prefixo: 'processes', rotulo: 'Processos' },
  { prefixo: 'documents', rotulo: 'Documentos' },
  { prefixo: 'cashflow', rotulo: 'Fluxo de Caixa' },
]

describe('nivelDoModulo', () => {
  it('sem chaves do módulo é none', () => {
    expect(nivelDoModulo([], 'clients')).toBe('none')
    expect(nivelDoModulo(['clientsx.read'], 'clients')).toBe('none')
  })
  it('somente leitura é read', () => {
    expect(nivelDoModulo(['clients.read'], 'clients')).toBe('read')
  })
  it('qualquer escrita é operate', () => {
    expect(nivelDoModulo(['clients.read', 'clients.update'], 'clients')).toBe('operate')
    expect(nivelDoModulo(['clients.create'], 'clients')).toBe('operate')
  })
  it('criar+editar+excluir é manage', () => {
    expect(nivelDoModulo(['clients.read', 'clients.create', 'clients.update', 'clients.delete'], 'clients')).toBe('manage')
  })
  it('não mistura prefixos', () => {
    expect(nivelDoModulo(['documents.read', 'client_tokens.read'], 'clients')).toBe('none')
  })
})

describe('resumirAcesso', () => {
  it('sem acesso a nenhum módulo', () => {
    const r = resumirAcesso([], MODULOS)
    expect(r.frase).toBe('Não tem acesso a nenhum módulo.')
    expect(r.niveis.every((n) => n.nivel === 'none')).toBe(true)
  })

  it('ordena do mais amplo para o mais restrito', () => {
    const keys = [
      'clients.read', 'clients.create', 'clients.update', 'clients.delete',
      'processes.read', 'processes.update',
      'documents.read',
    ]
    const r = resumirAcesso(keys, MODULOS)
    expect(r.frase).toBe('Pode gerencia Clientes, vê e edita Processos e só consulta Documentos.')
  })

  it('um único módulo não usa "e"', () => {
    expect(resumirAcesso(['cashflow.read'], MODULOS).frase).toBe('Pode só consulta Fluxo de Caixa.')
  })

  it('preserva a ordem dos módulos recebidos', () => {
    const r = resumirAcesso(['documents.read', 'clients.read'], MODULOS)
    expect(r.niveis.filter((n) => n.nivel !== 'none').map((n) => n.rotulo)).toEqual(['Clientes', 'Documentos'])
  })

  it('expõe rótulos humanos por nível', () => {
    expect(ROTULO_NIVEL.manage).toBe('Gerenciar')
    expect(ROTULO_NIVEL.none).toBe('Sem acesso')
  })
})
