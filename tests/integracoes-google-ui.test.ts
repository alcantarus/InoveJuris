import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Trava da UI Configurações › Integrações › Google (somente UI).
 * A seção consome as rotas do servidor, respeita RBAC
 * (read vê sem mexer; sem permissão não vê a seção; histórico só admin)
 * e nasce Synapse responsiva: cartão 18px, gradiente azul→ciano,
 * toque >= 44px, modal bottom sheet no celular (Modal compartilhado).
 */
const root = path.resolve(__dirname, '..')
const secao = readFileSync(
  path.join(root, 'components', 'settings', 'GoogleIntegrationSection.tsx'),
  'utf8',
)
const aba = readFileSync(
  path.join(root, 'components', 'settings', 'IntegrationsApiTab.tsx'),
  'utf8',
)
const pagina = readFileSync(path.join(root, 'app', 'configuracoes', 'page.tsx'), 'utf8')

describe('integrações Google — UI', () => {
  it('consome somente as rotas combinadas do servidor', () => {
    expect(secao).toContain("const API = '/api/integrations/google'")
    for (const rota of ['/status', '/auth-url', '/test', '/disconnect', '/folders']) {
      expect(secao, `falta consumir ${rota}`).toContain(rota)
    }
    // UI não cria rota, não fala com o Google direto e não guarda token.
    expect(secao).not.toContain('googleapis.com')
    expect(secao).not.toContain('refresh_token')
    expect(secao).not.toContain('access_token')
    expect(secao).not.toContain('localStorage')
  })

  it('RBAC: read vê sem mexer, sem permissão não vê a seção', () => {
    expect(secao).toContain("can('integrations.google.read')")
    expect(secao).toContain("can('integrations.google.connect')")
    expect(secao).toContain('if (!podeVer || semPermissao) return null')
    expect(secao).toContain('Você pode ver esta conexão, mas não mexer nela')
    // Botões de mexer só dentro do bloco podeMexer.
    expect(secao).toContain('{podeMexer && (')
  })

  it('histórico de auditoria só para administrador', () => {
    expect(secao).toContain("organizacaoAtiva?.role_key === 'admin'")
    expect(secao).toContain('{ehAdmin && (')
    expect(secao).toContain('Histórico desta conexão')
  })

  it('card da conta com os três status e ações do mockup', () => {
    for (const texto of [
      'Conectado',
      'Não conectado',
      'Precisa reconectar',
      'Conectar conta Google',
      'Trocar conta',
      'Testar conexão',
      'Desconectar',
      'Conectada em',
      'Último teste',
    ]) {
      expect(secao, `falta "${texto}"`).toContain(texto)
    }
  })

  it('desconectar confirma nomeando a conta e explicando a revogação', () => {
    expect(secao).toContain('Desconectar conta Google?')
    expect(secao).toContain('revogado também no Google')
    expect(secao).toContain('Desconectar e revogar')
    expect(secao).toContain('estado?.email')
  })

  it('pastas Acervo e Backup com caminho, link no Drive, padrão e alterar', () => {
    for (const texto of [
      'Acervo dos clientes',
      'Backup do sistema',
      'Meu Drive › InoveJuris › Acervo',
      'Meu Drive › InoveJuris › Backups',
      'Abrir no Drive',
      'Usar pasta padrão',
      'Alterar pasta',
    ]) {
      expect(secao, `falta "${texto}"`).toContain(texto)
    }
    expect(secao).toContain('rel="noopener noreferrer"')
  })

  it('explica a permissão e o que acontece sem conexão', () => {
    expect(secao).toContain('Não lê o resto do Drive')
    expect(secao).toContain('nunca gravam na conta de outro escritório')
    expect(secao).toContain('Nenhuma conta Google conectada')
    expect(secao).toContain('Não deu para carregar a conexão com o Google')
  })

  it('Synapse: cartão 18px, gradiente azul→ciano, sem violeta decorativo', () => {
    expect(secao).toContain('rounded-[18px]')
    expect(secao).toContain('border-[#e3e8f2]')
    expect(secao).toContain('from-blue-600 to-cyan-500')
    expect(secao).not.toContain('violet')
    expect(secao).not.toContain('purple')
  })

  it('responsivo: toque >= 44px, sem corte e modal bottom sheet', () => {
    expect(secao).toContain("const TOQUE = 'min-h-[44px]'")
    expect(secao).toContain('break-all')
    expect(secao).toContain('min-w-0')
    // Modal compartilhado é bottom sheet no celular (tests/modal-responsivo).
    expect(secao).toContain("from '@/components/Modal'")
    expect(secao).not.toContain('md:min-h-0')
  })

  it('finalização: conferir é preview e o objetivo é a pasta exata do ambiente', () => {
    expect(secao).toContain('finalize_environment_folder: true')
    expect(secao).toContain('dry_run: true')
    expect(secao).toContain('uma única pasta com o nome exato do ambiente')
    expect(secao).toContain('nunca com sufixo como')
    expect(secao).toContain('só é arquivada (renomeada) depois da migração')
    expect(secao).toContain('nada é apagado definitivamente')
    // Preview mostra canônica, legadas, contagens e rotinas.
    for (const texto of [
      'Pasta que fica',
      'Pastas legadas',
      'Arquivos na pasta legada',
      'Rotinas na pasta legada',
      'pastaCanonicaExiste',
      'arquivosSemIndice',
      'arquivosTenantNaLegada',
      'rotinasTenant',
      'nomeArquivoLegado',
    ]) {
      expect(secao, `falta "${texto}"`).toContain(texto)
    }
  })

  it('finalização: botão nomeia o ambiente da sessão, com genérico sem saber', () => {
    expect(secao).toContain("user?.environment === 'production'")
    expect(secao).toContain("user?.environment === 'test'")
    expect(secao).toContain('`Deixar só a pasta ${nomeAmbiente}`')
    expect(secao).toContain("'Deixar só a pasta do ambiente'")
    expect(secao).toContain('`Pronto: ficou só a pasta ${nomeFinal}.`')
  })

  it('finalização: confirmação em modal acessível, sem window.confirm', () => {
    expect(secao).not.toContain('window.confirm')
    expect(secao).toContain('isOpen={confirmarFinalizar}')
    expect(secao).toContain('autoFocus')
    expect(secao).toContain("e.key === 'Escape'")
    expect(secao).toContain('Cada original só vai para a lixeira do Drive')
    expect(secao).toContain('a pasta legada é renomeada para arquivo')
    expect(secao).toContain('`Sim, deixar só a pasta ${nomeAmbiente}`')
    // Fechar sem executar: cancelar só fecha o modal.
    expect(secao).toContain('onClick={() => setConfirmarFinalizar(false)}')
  })

  it('finalização: sem índice exige caixa marcada e envia confirm_archive_remaining', () => {
    expect(secao).toContain(
      'Arquivar também os arquivos sem índice na pasta legada, sem apagar',
    )
    expect(secao).toContain('type="checkbox"')
    expect(secao).toContain('!arquivarSemIndice')
    expect(secao).toContain('confirm_archive_remaining: true')
    expect(secao).toContain('confirm_finalize: true')
  })

  it('finalização: executa em lotes de 20 com teto de 25 e para em falha/pulado/bloqueada', () => {
    expect(secao).toContain('const MAX_LOTES_FINALIZACAO = 25')
    expect(secao).toContain('lote <= MAX_LOTES_FINALIZACAO')
    expect(secao).toContain('dry_run: false')
    expect(secao).toContain('limit: 20')
    expect(secao).toContain('resultado.falhas > 0 || resultado.pulados > 0')
    expect(secao).toContain("resultado.finalizacao.estado === 'bloqueada'")
    expect(secao).toContain("resultado.finalizacao.estado === 'concluida'")
    // Progresso migrados/restantes anunciado para leitor de tela.
    expect(secao).toContain('aria-live="polite"')
    expect(secao).toContain('Migrando em lotes…')
  })

  it('finalização: bloqueada traduz o motivo para providência legível', () => {
    expect(secao).toContain('motivoFinalizacaoLegivel')
    expect(secao).toContain('Reconecte a conta Google do escritório')
    expect(secao).toContain('Confira se você está no ambiente certo')
    expect(secao).toContain('role="alert"')
  })

  it('preserva a aba Integrações & API existente (SMTP continua)', () => {
    expect(aba).toContain('<GoogleIntegrationSection />')
    expect(aba).toContain('Configuração de E-mail (SMTP)')
    expect(aba).toContain('/api/settings/smtp/test')
  })

  it('preserva as abas de Configurações e aceita deep-link ?tab=', () => {
    for (const id of [
      'general',
      'appearance',
      'environment',
      'areas',
      'goals',
      'marketing',
      'data',
      'storage',
      'vault',
      'security',
      'trusted_devices',
      'integrations',
      'audit',
      'compliance',
      'system',
    ]) {
      expect(pagina, `aba ${id} sumiu`).toContain(`id: '${id}'`)
    }
    expect(pagina).toContain("get('tab')")
  })
})
