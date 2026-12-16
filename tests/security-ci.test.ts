import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const workflow = readFileSync(join(root, '.github/workflows/security.yml'), 'utf8')
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const localAgent = readFileSync(join(root, 'local-agent.js'), 'utf8')
const backupKey = readFileSync(join(root, 'scripts/backup-key.js'), 'utf8')

function lockedVersion(name: string) {
  return lock.packages[`node_modules/${name}`]?.version as string | undefined
}

function atLeast(version: string | undefined, minimum: string) {
  if (!version) return false
  const current = version.split('.').map(Number)
  const floor = minimum.split('.').map(Number)
  for (let i = 0; i < floor.length; i += 1) {
    if ((current[i] ?? 0) !== floor[i]) return (current[i] ?? 0) > floor[i]
  }
  return true
}

describe('CI de segurança e dependências corrigidas', () => {
  it('roda a cada push e pull request, só com leitura do repositório', () => {
    expect(workflow).toContain('on:\n  push:')
    expect(workflow).toContain('pull_request:')
    expect(workflow).toContain('permissions:\n  contents: read')
    expect(workflow).not.toContain('contents: write')
  })

  it('mantém Gitleaks, Semgrep e OSV-Scanner como gates', () => {
    expect(workflow).toContain('gitleaks/gitleaks-action@v3')
    expect(workflow).toContain('fetch-depth: 0')
    expect(workflow).toContain('semgrep/semgrep:1.189.0')
    expect(workflow).toContain('--config p/security-audit')
    expect(workflow).toContain('--config p/secrets')
    expect(workflow).toContain('--error')
    expect(workflow).toContain('google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml@v2.7.0')
    expect(workflow).toContain('fail-on-vuln: true')
    expect(workflow).not.toContain('osv-scanner-action@v2')
    expect(workflow).toContain('--lockfile=package-lock.json')
    expect(workflow).not.toContain('continue-on-error: true')
  })

  it('declara mínimos já corrigidos e mantém o conjunto Tiptap alinhado', () => {
    for (const name of [
      '@tiptap/core',
      '@tiptap/extension-placeholder',
      '@tiptap/react',
      '@tiptap/starter-kit',
    ]) {
      expect(packageJson.dependencies[name]).toBe('^3.35.2')
      expect(lockedVersion(name)).toBe('3.35.2')
    }

    expect(packageJson.dependencies.zod).toBe('^4.6.7')
    expect(packageJson.dependencies['ua-parser-js']).toBe('^2.0.11')
    expect(packageJson.devDependencies.vite).toBe('^8.4.4')
    expect(packageJson.devDependencies['@types/node']).toBe('^24.19.5')
  })

  it('lockfile prova versões acima das correções da auditoria', () => {
    expect(atLeast(lockedVersion('@tiptap/core'), '3.30.5')).toBe(true)
    expect(atLeast(lockedVersion('zod'), '4.6.6')).toBe(true)
    expect(atLeast(lockedVersion('ua-parser-js'), '2.0.10')).toBe(true)
    expect(atLeast(lockedVersion('vite'), '8.3.7')).toBe(true)
  })
})

describe('achados Semgrep do CI corrigidos sem afrouxar gate', () => {
  it('GCM sempre com authTagLength 16 (cipher, decipher e script de restauracao)', () => {
    for (const source of [localAgent, backupKey]) {
      const calls = source.match(/create(?:Cipher|Decipher)iv\([^)]*\)/g) ?? []
      expect(calls.length).toBeGreaterThan(0)
      for (const call of calls) expect(call).toContain('authTagLength: 16')
    }
  })

  it('spawn do pg_dump resolve o binario internamente, sem shell', () => {
    expect(localAgent).toContain('spawn(resolverPgDump(), argumentos')
    expect(localAgent).toContain('shell: false')
    expect(localAgent).not.toContain('spawn(bin,')
  })
})
