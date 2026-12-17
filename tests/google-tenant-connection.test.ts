import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  aadDoRefreshToken,
  cifrarRefreshToken,
  decifrarRefreshToken,
  integracoesDisponivel,
} from '@/lib/google/crypto'
import {
  buildGoogleAuthUrl,
  clearGoogleAccessTokenCache,
  disconnectGoogleConnection,
  ensureDefaultGoogleFolders,
  exchangeGoogleCodeAndSave,
  getGoogleAccessToken,
  getGoogleConnectionStatus,
  GoogleConnectionError,
  scopeFromSessionContext,
  testGoogleConnection,
} from '@/lib/google/connection'

const CHAVE = Buffer.alloc(32, 9).toString('base64')
const env = {
  NODE_ENV: 'test',
  INTEGRACOES_CHAVE_MESTRA: CHAVE,
  GOOGLE_CLIENT_ID: 'client-id-teste.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'client-secret-teste',
} as NodeJS.ProcessEnv

const ORG_A = '11111111-1111-4111-8111-111111111111'
const ORG_B = '22222222-2222-4222-8222-222222222222'
const scopeA = { environment: 'test' as const, organizationId: ORG_A }
const scopeB = { environment: 'test' as const, organizationId: ORG_B }

/** Cliente Supabase falso, escopado de verdade por org+ambiente. */
function fakeClient() {
  const rows = new Map<string, any>()
  const key = (org: string, environment: string) => `${environment}:${org}`
  return {
    rows,
    from() {
      const filtros: Record<string, string> = {}
      const builder: any = {
        select: () => builder,
        eq: (col: string, val: string) => {
          filtros[col] = val
          return builder
        },
        maybeSingle: async () => ({
          data: rows.get(key(filtros.organization_id, filtros.environment)) ?? null,
          error: null,
        }),
        upsert: async (row: any) => {
          rows.set(key(row.organization_id, row.environment), { ...row })
          return { error: null }
        },
        update: (patch: any) => {
          builder._patch = patch
          return builder
        },
        then: (resolve: any) => {
          const k = key(filtros.organization_id, filtros.environment)
          const atual = rows.get(k)
          if (atual && builder._patch) rows.set(k, { ...atual, ...builder._patch })
          return Promise.resolve({ error: null }).then(resolve)
        },
      }
      return builder
    },
  }
}

function linhaConectada(scope = scopeA, sub = 'sub-a', email = 'a@exemplo.com') {
  const cifrado = cifrarRefreshToken('refresh-secreto', aadDoRefreshToken(scope), env)
  return {
    organization_id: scope.organizationId,
    environment: scope.environment,
    google_account_email: email,
    google_account_sub: sub,
    google_account_name: 'Conta A',
    google_account_picture: null,
    scopes: ['https://www.googleapis.com/auth/drive.file', 'email', 'profile'],
    refresh_token_ciphertext: cifrado.ciphertext,
    refresh_token_iv: cifrado.iv,
    refresh_token_tag: cifrado.tag,
    acervo_folder_id: 'pasta-acervo-a' as string | null,
    acervo_folder_name: 'InoveJuris/Acervo' as string | null,
    backup_folder_id: 'pasta-backup-a' as string | null,
    backup_folder_name: 'InoveJuris/Backups' as string | null,
    status: 'connected',
    connected_by: 1,
    connected_at: '2026-12-17T00:00:00.000Z',
    last_test_at: null,
    last_error: null,
  }
}

function jsonResponse(body: any, ok = true) {
  return { ok, json: async () => body } as Response
}

beforeEach(() => clearGoogleAccessTokenCache())

describe('crypto das integrações (AES-256-GCM, tag 16, chave própria)', () => {
  it('ida e volta; tag tem 16 bytes; texto puro não aparece', () => {
    const cifrado = cifrarRefreshToken('refresh-secreto', aadDoRefreshToken(scopeA), env)
    expect(Buffer.from(cifrado.tag, 'base64')).toHaveLength(16)
    expect(cifrado.ciphertext).not.toContain('refresh-secreto')
    expect(decifrarRefreshToken(cifrado, aadDoRefreshToken(scopeA), env)).toBe(
      'refresh-secreto'
    )
  })

  it('outro escritório, outro ambiente ou outra chave não decifra', () => {
    const cifrado = cifrarRefreshToken('refresh-secreto', aadDoRefreshToken(scopeA), env)
    expect(() =>
      decifrarRefreshToken(cifrado, aadDoRefreshToken(scopeB), env)
    ).toThrow()
    expect(() =>
      decifrarRefreshToken(
        cifrado,
        aadDoRefreshToken({ environment: 'production', organizationId: ORG_A }),
        env
      )
    ).toThrow()
    const outraChave = {
      ...env,
      INTEGRACOES_CHAVE_MESTRA: Buffer.alloc(32, 3).toString('base64'),
    } as NodeJS.ProcessEnv
    expect(() =>
      decifrarRefreshToken(cifrado, aadDoRefreshToken(scopeA), outraChave)
    ).toThrow()
  })

  it('sem INTEGRACOES_CHAVE_MESTRA, indisponível (nunca texto puro)', () => {
    expect(integracoesDisponivel(env)).toBe(true)
    expect(integracoesDisponivel({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(false)
    expect(() =>
      cifrarRefreshToken('x', 'aad', { NODE_ENV: 'test' } as NodeJS.ProcessEnv)
    ).toThrow(/INTEGRACOES_CHAVE_MESTRA/)
  })
})

describe('escopo da sessão, sem fallback', () => {
  it('exige organização e ambiente válidos', () => {
    expect(scopeFromSessionContext(scopeA)).toEqual(scopeA)
    expect(() =>
      scopeFromSessionContext({ environment: 'test', organizationId: null })
    ).toThrow(GoogleConnectionError)
    expect(() =>
      scopeFromSessionContext({ environment: 'homologacao', organizationId: ORG_A })
    ).toThrow(GoogleConnectionError)
  })

  it('sem conexão do escritório: erro legível, nunca a conta do outro', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_B}`, linhaConectada(scopeB))
    const status = await getGoogleConnectionStatus(scopeA, { client, env })
    expect(status.connected).toBe(false)
    expect(status.status).toBe('not_connected')
    await expect(
      getGoogleAccessToken(scopeA, { client, env, fetchFn: async () => jsonResponse({}) })
    ).rejects.toMatchObject({ code: 'not_connected' })
    await expect(
      getGoogleAccessToken(scopeA, { client, env, fetchFn: async () => jsonResponse({}) })
    ).rejects.toThrow(/Configurações › Integrações/)
  })

  it('status público nunca carrega token nem texto cifrado', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const status = await getGoogleConnectionStatus(scopeA, { client, env })
    expect(status.connected).toBe(true)
    const serializado = JSON.stringify(status)
    expect(serializado).not.toContain('ciphertext')
    expect(serializado).not.toContain('refresh')
    expect(serializado).not.toContain('refresh-secreto')
  })
})

describe('access token em memória', () => {
  it('renova uma vez e reaproveita o cache do escopo', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    let chamadas = 0
    const fetchFn = async () => {
      chamadas += 1
      return jsonResponse({ access_token: 'access-1', expires_in: 3600 })
    }
    await expect(getGoogleAccessToken(scopeA, { client, env, fetchFn })).resolves.toBe('access-1')
    await expect(getGoogleAccessToken(scopeA, { client, env, fetchFn })).resolves.toBe('access-1')
    expect(chamadas).toBe(1)
  })

  it('invalid_grant marca needs_reconnect e avisa em linguagem de usuário', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const fetchFn = async () => jsonResponse({ error: 'invalid_grant' }, false)
    await expect(
      getGoogleAccessToken(scopeA, { client, env, fetchFn })
    ).rejects.toMatchObject({ code: 'needs_reconnect' })
    expect(client.rows.get(`test:${ORG_A}`).status).toBe('needs_reconnect')
    expect(client.rows.get(`test:${ORG_A}`).last_error).toMatch(/Reconecte/)
  })
})

describe('conectar, trocar, testar, desconectar, pastas', () => {
  function fetchOAuth(sub: string, email: string) {
    return async (url: any) => {
      const u = String(url)
      if (u.includes('oauth2.googleapis.com/token')) {
        return jsonResponse({
          access_token: 'access-novo',
          refresh_token: 'refresh-novo',
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/drive.file email profile',
        })
      }
      if (u.includes('userinfo')) {
        return jsonResponse({ id: sub, email, name: 'Conta', picture: null })
      }
      if (u.includes('revoke')) return jsonResponse({})
      throw new Error(`fetch inesperado: ${u}`)
    }
  }

  it('conecta gravando só cifrado e auditando sem token', async () => {
    const client = fakeClient()
    const auditoria: any[] = []
    const { status, trocouConta } = await exchangeGoogleCodeAndSave(
      scopeA,
      { code: 'codigo', redirectUri: 'https://exemplo.com/api/integrations/google/callback', actorId: 1 },
      { client, env, fetchFn: fetchOAuth('sub-a', 'a@exemplo.com') as any, audit: async (i) => { auditoria.push(i) } }
    )
    expect(trocouConta).toBe(false)
    expect(status.connected).toBe(true)
    const row = client.rows.get(`test:${ORG_A}`)
    expect(row.refresh_token_ciphertext).toBeTruthy()
    expect(JSON.stringify(row)).not.toContain('refresh-novo')
    expect(
      decifrarRefreshToken(
        {
          ciphertext: row.refresh_token_ciphertext,
          iv: row.refresh_token_iv,
          tag: row.refresh_token_tag,
        },
        aadDoRefreshToken(scopeA),
        env
      )
    ).toBe('refresh-novo')
    expect(auditoria[0].action).toBe('GOOGLE_TENANT_CONNECT')
    expect(JSON.stringify(auditoria)).not.toContain('refresh-novo')
  })

  it('trocar de conta limpa as pastas; mesma conta preserva', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const troca = await exchangeGoogleCodeAndSave(
      scopeA,
      { code: 'codigo', redirectUri: 'https://exemplo.com/api/integrations/google/callback', actorId: 1 },
      { client, env, fetchFn: fetchOAuth('sub-b', 'b@exemplo.com') as any, audit: async () => undefined }
    )
    expect(troca.trocouConta).toBe(true)
    expect(troca.status.acervoFolderId).toBeNull()
    expect(troca.status.backupFolderId).toBeNull()

    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const mesma = await exchangeGoogleCodeAndSave(
      scopeA,
      { code: 'codigo', redirectUri: 'https://exemplo.com/api/integrations/google/callback', actorId: 1 },
      { client, env, fetchFn: fetchOAuth('sub-a', 'a@exemplo.com') as any, audit: async () => undefined }
    )
    expect(mesma.trocouConta).toBe(false)
    expect(mesma.status.acervoFolderId).toBe('pasta-acervo-a')
  })

  it('sem refresh token do Google, não grava nem reaproveita o antigo', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const antes = client.rows.get(`test:${ORG_A}`).refresh_token_ciphertext
    const fetchFn = async () =>
      jsonResponse({ access_token: 'access', expires_in: 3600 })
    await expect(
      exchangeGoogleCodeAndSave(
        scopeA,
        { code: 'codigo', redirectUri: 'https://exemplo.com/api/integrations/google/callback', actorId: 1 },
        { client, env, fetchFn: fetchFn as any, audit: async () => undefined }
      )
    ).rejects.toMatchObject({ code: 'missing_refresh_token' })
    expect(client.rows.get(`test:${ORG_A}`).refresh_token_ciphertext).toBe(antes)
  })

  it('testar renova, confere a conta e marca last_test_at', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    const fetchFn = async (url: any) =>
      String(url).includes('userinfo')
        ? jsonResponse({ id: 'sub-a', email: 'a@exemplo.com' })
        : jsonResponse({ access_token: 'access-1', expires_in: 3600 })
    const status = await testGoogleConnection(scopeA, 1, {
      client, env, fetchFn: fetchFn as any, audit: async () => undefined,
    })
    expect(status.connected).toBe(true)
    expect(status.lastTestAt).toBeTruthy()
  })

  it('desconectar revoga, apaga cifrado e pastas, marca revoked', async () => {
    const client = fakeClient()
    client.rows.set(`test:${ORG_A}`, linhaConectada())
    let revogou = false
    const fetchFn = async (url: any) => {
      if (String(url).includes('revoke')) revogou = true
      return jsonResponse({})
    }
    const { status, revogadoNoGoogle } = await disconnectGoogleConnection(
      scopeA, 1,
      { client, env, fetchFn: fetchFn as any, audit: async () => undefined }
    )
    expect(revogou).toBe(true)
    expect(revogadoNoGoogle).toBe(true)
    expect(status.status).toBe('revoked')
    const row = client.rows.get(`test:${ORG_A}`)
    expect(row.refresh_token_ciphertext).toBeNull()
    expect(row.acervo_folder_id).toBeNull()
  })

  it('pastas padrão InoveJuris/Acervo e InoveJuris/Backups são criadas', async () => {
    const client = fakeClient()
    const linha = linhaConectada()
    linha.acervo_folder_id = null
    linha.acervo_folder_name = null
    linha.backup_folder_id = null
    linha.backup_folder_name = null
    client.rows.set(`test:${ORG_A}`, linha)
    const criadas: string[] = []
    let seq = 0
    const fetchFn = async (url: any, init: any) => {
      const u = String(url)
      if (u.includes('oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'access-1', expires_in: 3600 })
      }
      if (u.includes('/drive/v3/files?') && (!init || !init.method || init.method === 'GET')) {
        return jsonResponse({ files: [] })
      }
      if (u.includes('/drive/v3/files')) {
        seq += 1
        criadas.push(JSON.parse(init.body).name)
        return jsonResponse({ id: `pasta-criada-${seq}`, name: 'x' })
      }
      throw new Error(`fetch inesperado: ${u}`)
    }
    const status = await ensureDefaultGoogleFolders(scopeA, 1, {
      client, env, fetchFn: fetchFn as any, audit: async () => undefined,
    })
    expect(status.acervoFolderName).toBe('InoveJuris/Acervo')
    expect(status.backupFolderName).toBe('InoveJuris/Backups')
    expect(status.acervoFolderId).toBeTruthy()
    expect(status.backupFolderId).toBeTruthy()
    expect(status.acervoFolderId).not.toBe(status.backupFolderId)
    expect(criadas).toContain('Backups')
    expect(criadas).not.toContain('Backup')
  })

  it('preserva pasta escolhida e migra só o antigo padrão singular para Backups existente', async () => {
    const client = fakeClient()
    const linha = linhaConectada()
    linha.acervo_folder_id = 'acervo-escolhido'
    linha.acervo_folder_name = 'Acervo do escritório'
    linha.backup_folder_id = 'backup-singular-antigo'
    linha.backup_folder_name = 'InoveJuris/Backup'
    client.rows.set(`test:${ORG_A}`, linha)
    const fetchFn = async (url: any, init: any) => {
      const u = decodeURIComponent(String(url))
      if (u.includes('oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'token-teste' })
      }
      if (u.includes('/drive/v3/files?') && (!init || !init.method || init.method === 'GET')) {
        if (u.includes("'root' in parents")) return jsonResponse({ files: [{ id: 'raiz', name: 'InoveJuris' }] })
        if (u.includes("'raiz' in parents")) return jsonResponse({ files: [{ id: 'backups-existente', name: 'Backups' }] })
        return jsonResponse({ files: [] })
      }
      throw new Error(`não deveria criar pasta: ${u}`)
    }
    const status = await ensureDefaultGoogleFolders(scopeA, 1, {
      client, env, fetchFn: fetchFn as any, audit: async () => undefined,
    })
    expect(status.acervoFolderId).toBe('acervo-escolhido')
    expect(status.acervoFolderName).toBe('Acervo do escritório')
    expect(status.backupFolderId).toBe('backups-existente')
    expect(status.backupFolderName).toBe('InoveJuris/Backups')
  })

  it('usar padrão numa pasta não toca a outra escolhida', async () => {
    const client = fakeClient()
    const linha = linhaConectada()
    linha.acervo_folder_id = 'acervo-escolhido'
    linha.acervo_folder_name = 'Acervo do escritório'
    linha.backup_folder_id = 'backup-escolhido'
    linha.backup_folder_name = 'Backups do escritório'
    client.rows.set(`test:${ORG_A}`, linha)
    const fetchFn = async (url: any, init: any) => {
      const u = decodeURIComponent(String(url))
      if (u.includes('oauth2.googleapis.com/token')) return jsonResponse({ access_token: 'token-teste' })
      if (u.includes('/drive/v3/files?') && (!init || !init.method || init.method === 'GET')) {
        if (u.includes("'root' in parents")) return jsonResponse({ files: [{ id: 'raiz', name: 'InoveJuris' }] })
        if (u.includes("'raiz' in parents")) return jsonResponse({ files: [{ id: 'backups-padrao', name: 'Backups' }] })
        return jsonResponse({ files: [] })
      }
      throw new Error(`não deveria criar pasta: ${u}`)
    }
    const status = await ensureDefaultGoogleFolders(scopeA, 1, {
      client, env, fetchFn: fetchFn as any, audit: async () => undefined,
    }, 'backup')
    expect(status.backupFolderId).toBe('backups-padrao')
    expect(status.acervoFolderId).toBe('acervo-escolhido')
    expect(status.acervoFolderName).toBe('Acervo do escritório')
  })

  it('URL de autorização: offline, consent e escopos mínimos', () => {
    const url = new URL(
      buildGoogleAuthUrl({
        clientId: 'cid',
        redirectUri: 'https://exemplo/api/integrations/google/callback',
        state: 'nonce:google_tenant',
      })
    )
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('prompt')).toBe('consent')
    expect(url.searchParams.get('scope')).toBe(
      'https://www.googleapis.com/auth/drive.file email profile'
    )
    expect(url.searchParams.get('scope')).not.toContain('auth/drive ')
  })
})

describe('SQL trio da fundação', () => {
  const ler = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const verify = ler('SQL-INTEGRACOES-GOOGLE-TENANT-VERIFY-20261217.sql')
  const forward = ler('SQL-INTEGRACOES-GOOGLE-TENANT-FORWARD-20261217.sql')
  const rollback = ler('SQL-INTEGRACOES-GOOGLE-TENANT-ROLLBACK-20261217.sql')

  it('VERIFY é somente leitura e a última linha é a decisiva', () => {
    expect(verify).not.toMatch(/\b(insert|update|delete|create|drop|alter)\b/i)
    const linhas = verify.trimEnd().split('\n')
    expect(linhas[linhas.length - 1]).toContain('as decisao;')
    expect(verify).toContain('PRONTO_PARA_FORWARD')
    expect(verify).toContain('APLICADO_OK')
    expect(verify).not.toMatch(/select[^;]*refresh_token_ciphertext\s+from/i)
  })

  it('FORWARD: única por org+ambiente, RLS fechada, slugs globais sem concessão', () => {
    expect(forward).toContain('unique (organization_id, environment)')
    expect(forward).toContain('enable row level security')
    expect(forward).toMatch(/revoke all on table public\.tenant_google_connections\s*\n?\s*from public, anon, authenticated/)
    expect(forward).not.toMatch(/create policy/i)
    expect(forward).toContain("'integrations.google.read'")
    expect(forward).toContain("'integrations.google.connect'")
    expect(forward).not.toMatch(/insert into public\.role_permissions/i)
    expect(forward).toContain('create table if not exists public.tenant_google_connections')
    expect(forward).toContain('on conflict (slug) do update')
    // Trigger viva aborta INSERT com origem nula: slug nasce
    // production+organização de produção e a origem é zerada na transação.
    expect(forward).toContain(
      "'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid)")
    expect(forward).not.toMatch(/'integrations\.google\.(read|connect)',\s*\n?\s*'[^']*',\s*\n?\s*null, null\)/)
    expect(verify).toContain('organizacao_producao_presente')
    expect(verify).toContain('trigger_origem_permissions')
    expect(forward).toContain('_integrations_google_tenant_backup_20261217')
    expect(forward).toMatch(/raise exception 'Abortado:/)
  })

  it('ROLLBACK aborta com token vivo ou concessão, e é idempotente', () => {
    expect(rollback).toContain('refresh_token_ciphertext is not null')
    expect(rollback).toMatch(/raise exception 'Abortado:/)
    expect(rollback).toContain('drop table if exists public.tenant_google_connections')
    expect(rollback).not.toMatch(/drop table public\.tenant_google_connections;/)
  })
})


// ------------------------------------------------------------------ PGlite --
// Fixture com a trigger viva que abortou o primeiro FORWARD:
// fn_fill_organization_id_on_insert() recusa INSERT em permissions com
// environment/organization_id nulos. O trio tem de atravessá-la nascendo
// production+organização de produção e zerando a origem na transação.
let PGliteCtor: any = null
try {
  ;({ PGlite: PGliteCtor } = await import('@electric-sql/pglite'))
} catch {
  PGliteCtor = null
}

const ORG_PRODUCAO = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'
const SCHEMA_TRIGGER = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create table public.organizations (id uuid primary key);
create table public.users (id bigint primary key);
create table public.audit_logs (id bigint primary key);
create table public.permissions (
  id bigint generated by default as identity primary key,
  slug text not null unique,
  description text,
  environment text,
  organization_id uuid references public.organizations(id));
create table public.role_permissions (
  role_id bigint,
  permission_id bigint references public.permissions(id));
insert into public.organizations (id) values ('${ORG_PRODUCAO}');
create or replace function public.fn_fill_organization_id_on_insert()
returns trigger language plpgsql as $$
begin
  if new.organization_id is null then
    if new.environment = 'production' then
      new.organization_id := '${ORG_PRODUCAO}'::uuid;
    else
      raise exception 'organization_id nao preenchido: environment=% nao mapeado e app.organization_id ausente',
        coalesce(new.environment, '<NULL>');
    end if;
  end if;
  return new;
end;
$$;
create trigger permissions_fill_organization
  before insert on public.permissions
  for each row execute function public.fn_fill_organization_id_on_insert();
`

describe.skipIf(!PGliteCtor)('SQL trio com a trigger de origem (PGlite)', () => {
  let db: any
  const lerSql = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const decisao = async () => {
    const resultados = await db.exec(
      lerSql('SQL-INTEGRACOES-GOOGLE-TENANT-VERIFY-20261217.sql'))
    return resultados[resultados.length - 1].rows[0].decisao
  }
  const slugs = async () =>
    (await db.query(
      `select slug, environment, organization_id
         from public.permissions
        where slug like 'integrations.google.%' order by slug`)).rows

  beforeAll(async () => {
    db = await PGliteCtor.create()
    await db.exec(SCHEMA_TRIGGER)
  })
  afterAll(async () => {
    await db?.close()
  })

  it('fixture reproduz o aborto: INSERT global direto é recusado', async () => {
    await expect(
      db.query(
        `insert into public.permissions (slug, description, environment, organization_id)
         values ('integrations.google.read', 'x', null, null)`)
    ).rejects.toThrow(/organization_id nao preenchido/)
  })

  it('VERIFY pronto, FORWARD atravessa a trigger e slugs ficam globais', async () => {
    expect(await decisao()).toBe('PRONTO_PARA_FORWARD')
    await db.exec(lerSql('SQL-INTEGRACOES-GOOGLE-TENANT-FORWARD-20261217.sql'))
    expect(await slugs()).toEqual([
      { slug: 'integrations.google.connect', environment: null, organization_id: null },
      { slug: 'integrations.google.read', environment: null, organization_id: null },
    ])
    expect(await decisao()).toBe('APLICADO_OK')
  })

  it('FORWARD reaplicado é idempotente mesmo com a trigger', async () => {
    await db.exec(lerSql('SQL-INTEGRACOES-GOOGLE-TENANT-FORWARD-20261217.sql'))
    expect((await slugs()).every(
      (r: any) => r.environment === null && r.organization_id === null)).toBe(true)
    expect(await decisao()).toBe('APLICADO_OK')
  })

  it('ROLLBACK remove e volta a PRONTO_PARA_FORWARD', async () => {
    await db.exec(lerSql('SQL-INTEGRACOES-GOOGLE-TENANT-ROLLBACK-20261217.sql'))
    expect(await slugs()).toEqual([])
    expect(await decisao()).toBe('PRONTO_PARA_FORWARD')
  })
})
