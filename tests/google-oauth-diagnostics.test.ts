import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { estadoChaveMestraIntegracoes } from '@/lib/google/crypto'
import {
  exchangeGoogleCodeAndSave,
  preflightGoogleOAuth,
} from '@/lib/google/connection'
import {
  codigoDiagnosticoDoErroGoogle,
  GOOGLE_OAUTH_DIAGNOSTIC_CODES,
  googleOAuthSafeError,
  mensagemDiagnosticoGoogle,
} from '@/lib/google/oauth-diagnostics'

const CHAVE = Buffer.alloc(32, 9).toString('base64')
const envOk = {
  NODE_ENV: 'test',
  INTEGRACOES_CHAVE_MESTRA: CHAVE,
  GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-teste',
} as NodeJS.ProcessEnv
const requestUrl =
  'https://www.inovejuris.com.br/api/integrations/google/auth-url'

function codigoDe(fn: () => unknown): string {
  try {
    fn()
  } catch (err: any) {
    return err.code
  }
  throw new Error('não lançou')
}

describe('preflight do auth-url: falha antes de ir ao Google', () => {
  it('configuração completa devolve clientId e redirect deste domínio', () => {
    expect(preflightGoogleOAuth(requestUrl, envOk)).toEqual({
      clientId: '123-abc.apps.googleusercontent.com',
      redirectUri:
        'https://www.inovejuris.com.br/api/integrations/google/callback',
    })
  })

  it('chave mestra ausente e inválida têm códigos próprios', () => {
    expect(
      codigoDe(() =>
        preflightGoogleOAuth(requestUrl, {
          ...envOk,
          INTEGRACOES_CHAVE_MESTRA: '',
        } as NodeJS.ProcessEnv)
      )
    ).toBe('config_master_key_missing')
    expect(
      codigoDe(() =>
        preflightGoogleOAuth(requestUrl, {
          ...envOk,
          INTEGRACOES_CHAVE_MESTRA: 'curta',
        } as NodeJS.ProcessEnv)
      )
    ).toBe('config_master_key_invalid')
    expect(estadoChaveMestraIntegracoes(envOk)).toBe('ok')
    expect(
      estadoChaveMestraIntegracoes({
        INTEGRACOES_CHAVE_MESTRA: 'a'.repeat(64),
      } as unknown as NodeJS.ProcessEnv)
    ).toBe('ok')
  })

  it('Client ID ausente/inválido e secret ausente têm códigos próprios', () => {
    expect(
      codigoDe(() =>
        preflightGoogleOAuth(requestUrl, {
          ...envOk,
          GOOGLE_CLIENT_ID: '',
        } as NodeJS.ProcessEnv)
      )
    ).toBe('config_client_id_missing')
    expect(
      codigoDe(() =>
        preflightGoogleOAuth(requestUrl, {
          ...envOk,
          GOOGLE_CLIENT_ID: 'nao-e-client-id',
        } as NodeJS.ProcessEnv)
      )
    ).toBe('config_client_id_invalid')
    expect(
      codigoDe(() =>
        preflightGoogleOAuth(requestUrl, {
          ...envOk,
          GOOGLE_CLIENT_SECRET: ' ',
        } as NodeJS.ProcessEnv)
      )
    ).toBe('config_client_secret_missing')
  })

  it('redirect configurado de outro domínio/caminho é recusado', () => {
    for (const redirect of [
      'https://outro-dominio.com/api/integrations/google/callback',
      'https://www.inovejuris.com.br/api/backup/google/callback',
      'http://www.inovejuris.com.br/api/integrations/google/callback',
      'https://www.inovejuris.com.br/api/integrations/google/callback?x=1',
      'não é url',
    ]) {
      expect(
        codigoDe(() =>
          preflightGoogleOAuth(requestUrl, {
            ...envOk,
            GOOGLE_INTEGRATIONS_REDIRECT_URI: redirect,
          } as NodeJS.ProcessEnv)
        ),
        redirect
      ).toBe('config_redirect_uri_invalid')
    }
    // Localhost em http continua válido para desenvolvimento.
    expect(
      preflightGoogleOAuth('http://localhost:3000/api/integrations/google/auth-url', envOk)
        .redirectUri
    ).toBe('http://localhost:3000/api/integrations/google/callback')
  })

  it('auth-url roda preflight antes de cookie e redirecionamento', () => {
    const rota = readFileSync(
      join(process.cwd(), 'app/api/integrations/google/auth-url/route.ts'),
      'utf8'
    )
    expect(rota.indexOf('preflightGoogleOAuth(request.url)')).toBeGreaterThan(-1)
    expect(rota.indexOf('preflightGoogleOAuth(request.url)')).toBeLessThan(
      rota.indexOf("cookieStore.set('oauth_google_tenant_state'")
    )
    expect(rota).toContain("etapa: 'preflight'")
    expect(rota).not.toContain('process.env.GOOGLE_CLIENT_SECRET')
  })
})

describe('códigos traduzidos para a tela', () => {
  it('todo código conhecido tem mensagem acionável, sem cair no genérico', () => {
    for (const code of GOOGLE_OAUTH_DIAGNOSTIC_CODES) {
      const mensagem = mensagemDiagnosticoGoogle(code)
      expect(mensagem.length, code).toBeGreaterThan(30)
      if (code !== 'unknown') {
        expect(mensagem, code).not.toBe(mensagemDiagnosticoGoogle('unknown'))
      }
    }
    expect(mensagemDiagnosticoGoogle('config_master_key_invalid')).toContain(
      'INTEGRACOES_CHAVE_MESTRA'
    )
    expect(mensagemDiagnosticoGoogle('google_invalid_client')).toContain(
      'GOOGLE_CLIENT_SECRET'
    )
    expect(mensagemDiagnosticoGoogle('texto livre qualquer')).toBe(
      mensagemDiagnosticoGoogle('unknown')
    )
  })

  it('UI traduz msg do callback e code da API pelo mesmo mapa', () => {
    const secao = readFileSync(
      join(process.cwd(), 'components/settings/GoogleIntegrationSection.tsx'),
      'utf8'
    )
    expect(secao).toContain(
      "toast.error(mensagemDiagnosticoGoogle(parametros.get('msg')))"
    )
    expect(secao).toContain('isGoogleOAuthDiagnosticCode(d.code)')
    expect(secao).not.toContain(
      "toast.error('A conexão com o Google não foi concluída. Nenhuma conta foi alterada.')"
    )
  })
})

describe('auditoria com enum seguro do Google', () => {
  it('só nomes conhecidos passam; descrição livre vira unknown', () => {
    expect(googleOAuthSafeError('invalid_client')).toBe('invalid_client')
    expect(googleOAuthSafeError(' Invalid_Grant ')).toBe('invalid_grant')
    expect(googleOAuthSafeError({ error: 'redirect_uri_mismatch' })).toBe(
      'redirect_uri_mismatch'
    )
    expect(
      googleOAuthSafeError('invalid_client: segredo errado para a@exemplo.com')
    ).toBe('unknown')
    expect(googleOAuthSafeError(undefined)).toBe('unknown')
    expect(codigoDiagnosticoDoErroGoogle('invalid_client')).toBe(
      'google_invalid_client'
    )
    expect(codigoDiagnosticoDoErroGoogle('qualquer-coisa')).toBe('google_error')
  })

  it('troca de código recusada audita enum e status, sem descrição', async () => {
    const auditoria: any[] = []
    const fetchFn = async () =>
      ({
        ok: false,
        status: 401,
        json: async () => ({
          error: 'invalid_client',
          error_description: 'descricao livre que nao pode vazar',
        }),
      }) as Response
    await expect(
      exchangeGoogleCodeAndSave(
        { environment: 'test', organizationId: 'org-1' },
        {
          code: 'codigo-oauth-secreto',
          redirectUri:
            'https://www.inovejuris.com.br/api/integrations/google/callback',
          actorId: 1,
        },
        {
          env: envOk,
          fetchFn: fetchFn as any,
          audit: async (i) => {
            auditoria.push(i)
          },
        }
      )
    ).rejects.toMatchObject({
      code: 'google_invalid_client',
      googleError: 'invalid_client',
    })
    expect(auditoria).toHaveLength(1)
    expect(auditoria[0].meta).toEqual({
      etapa: 'troca_codigo',
      googleError: 'invalid_client',
      httpStatus: 401,
    })
    const serializado = JSON.stringify(auditoria)
    expect(serializado).not.toContain('descricao livre')
    expect(serializado).not.toContain('codigo-oauth-secreto')
    expect(serializado).not.toContain('segredo-teste')
  })

  it('callback audita só enum seguro e traduz erro do Google', () => {
    const callback = readFileSync(
      join(process.cwd(), 'app/api/integrations/google/callback/route.ts'),
      'utf8'
    )
    expect(callback).toContain('googleError: googleOAuthSafeError(googleError)')
    expect(callback).toContain('codigoDiagnosticoDoErroGoogle(err)')
    expect(callback).not.toContain('error_description')
    expect(callback).not.toContain('meta: { etapa: \'callback\', err')
  })
})
