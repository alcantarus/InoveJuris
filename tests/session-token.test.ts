import { afterEach, describe, expect, it, vi } from 'vitest'

const LEGACY_KEY = 'inovejuris_session_token'

type FakeStorage = {
  items: Map<string, string>
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

function installFakeWindow(initial: Record<string, string> = {}): FakeStorage {
  const items = new Map<string, string>(Object.entries(initial))
  const storage: FakeStorage = {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  }
  ;(globalThis as any).window = { sessionStorage: storage }
  return storage
}

async function importFresh() {
  vi.resetModules()
  return import('@/lib/session-token')
}

describe('session-token', () => {
  afterEach(() => {
    delete (globalThis as any).window
    vi.useRealTimers()
  })

  it('limpa o token legado do sessionStorage no boot e nunca grava de novo', async () => {
    const storage = installFakeWindow({ [LEGACY_KEY]: 'jwt-antigo' })
    const spySet = vi.spyOn(storage, 'setItem')

    const mod = await importFresh()
    expect(storage.items.has(LEGACY_KEY)).toBe(false)

    mod.setSessionToken('novo-token')
    expect(mod.getSessionToken()).toBe('novo-token')
    expect(spySet).not.toHaveBeenCalled()
  })

  it('mantém o token apenas em memória', async () => {
    installFakeWindow()
    const mod = await importFresh()

    mod.setSessionToken('abc')
    expect(mod.getSessionToken()).toBe('abc')

    mod.setSessionToken(null)
    expect(mod.getSessionToken()).toBeNull()
  })

  it('awaitSessionReady resolve quando o bootstrap termina', async () => {
    installFakeWindow()
    const mod = await importFresh()

    let resolved = false
    const waiting = mod.awaitSessionReady(1000).then(() => {
      resolved = true
    })

    expect(mod.isSessionReady()).toBe(false)
    mod.markSessionReady()
    await waiting
    expect(resolved).toBe(true)
    expect(mod.isSessionReady()).toBe(true)
  })

  it('awaitSessionReady tem timeout de segurança', async () => {
    installFakeWindow()
    const mod = await importFresh()

    const started = Date.now()
    await mod.awaitSessionReady(20)
    expect(Date.now() - started).toBeGreaterThanOrEqual(15)
    expect(mod.isSessionReady()).toBe(false)
  })
})
