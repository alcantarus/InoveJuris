import { describe, expect, it, vi } from 'vitest'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import {
  base64url,
  buildAssertion,
  driveConfigFromEnv,
  ensureFolder,
  ensureFolderPath,
  escapeQueryValue,
  getAccessToken,
} from '@/lib/files/drive'

function parDeChaves() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  }
}

function respostaJson(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
}

describe('conector do Drive', () => {
  it('codifica em base64url sem padding nem caracteres reservados', () => {
    const out = base64url(Buffer.from([0xfb, 0xff, 0xfe]))
    expect(out).not.toMatch(/[+/=]/)
    expect(Buffer.from(out, 'base64url')).toEqual(Buffer.from([0xfb, 0xff, 0xfe]))
  })

  it('assina o JWT com as claims mínimas e assinatura verificável', () => {
    const { privateKey, publicKey } = parDeChaves()
    const cfg = { clientEmail: 'svc@teste.iam.gserviceaccount.com', privateKey, rootFolderId: 'raiz' }
    const jwt = buildAssertion(cfg, 1_700_000_000_000)
    const [h, c, s] = jwt.split('.')
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' })
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
    expect(claims.iss).toBe(cfg.clientEmail)
    expect(claims.aud).toBe('https://oauth2.googleapis.com/token')
    expect(claims.scope).toBe('https://www.googleapis.com/auth/drive')
    expect(claims.exp - claims.iat).toBe(3600)
    const verify = createVerify('RSA-SHA256')
    verify.update(`${h}.${c}`)
    expect(verify.verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)
  })

  it('só considera o Drive configurado com as três variáveis', () => {
    expect(driveConfigFromEnv({} as NodeJS.ProcessEnv)).toBeNull()
    const cfg = driveConfigFromEnv({
      NODE_ENV: 'test',
      GOOGLE_SERVICE_ACCOUNT_EMAIL: 'a@b.c',
      GOOGLE_PRIVATE_KEY: 'linha1\\nlinha2',
      GOOGLE_DRIVE_ROOT_FOLDER_ID: 'raiz',
    } as NodeJS.ProcessEnv)
    expect(cfg?.privateKey).toBe('linha1\nlinha2')
  })

  it('escapa aspas e barras na consulta do Drive', () => {
    expect(escapeQueryValue("O'Neil\\x")).toBe("O\\'Neil\\\\x")
  })

  it('reaproveita a pasta existente e só cria quando não encontra', async () => {
    const existente = vi.fn(async () => respostaJson({ files: [{ id: 'pasta-1', name: 'Clientes' }] }))
    await expect(ensureFolder('raiz', 'Clientes', 'tok', { fetch: existente as any })).resolves.toBe('pasta-1')
    expect(existente).toHaveBeenCalledTimes(1)

    const vazia = vi.fn(async (url: string) =>
      String(url).includes('?q=') ? respostaJson({ files: [] }) : respostaJson({ id: 'pasta-2' })
    )
    await expect(ensureFolder('raiz', 'Marketing', 'tok', { fetch: vazia as any })).resolves.toBe('pasta-2')
    expect(vazia).toHaveBeenCalledTimes(2)
  })

  it('garante a árvore inteira encadeando as pastas', async () => {
    let n = 0
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('?q=')) return respostaJson({ files: [] })
      n += 1
      return respostaJson({ id: `pasta-${n}-${JSON.parse(String(init?.body)).name}` })
    })
    const cfg = { clientEmail: 'a@b.c', privateKey: 'x', rootFolderId: 'raiz' }
    const out = await ensureFolderPath(cfg, ['InoveJuris', 'Acervo', 'Alcantara'], 'tok', { fetch: f as any })
    expect(out.path).toBe('InoveJuris/Acervo/Alcantara')
    expect(out.folderId).toBe('pasta-3-Alcantara')
  })

  it('usa o refresh_token quando o OAuth está configurado', async () => {
    const f = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(String(init?.body)).toContain('grant_type=refresh_token')
      expect(String(init?.body)).not.toContain('assertion=')
      return respostaJson({ access_token: 'tok-oauth', expires_in: 3600 })
    })
    const cfg = { clientEmail: 'a@b.c', privateKey: 'x', rootFolderId: 'raiz' }
    const out = await getAccessToken(
      cfg,
      { fetch: f as any },
      1_000_000,
      { clientId: 'cid-teste', clientSecret: 'sec', refreshToken: 'ref' }
    )
    expect(out).toBe('tok-oauth')
  })

  it('usa o JWT da conta de serviço quando não há OAuth', async () => {
    const { privateKey } = parDeChaves()
    const f = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(String(init?.body)).toContain('jwt-bearer')
      return respostaJson({ access_token: 'tok-sa', expires_in: 3600 })
    })
    const out = await getAccessToken(
      { clientEmail: 'svc@teste.iam.gserviceaccount.com', privateKey, rootFolderId: 'raiz-2' },
      { fetch: f as any },
      2_000_000,
      null
    )
    expect(out).toBe('tok-sa')
  })
})
