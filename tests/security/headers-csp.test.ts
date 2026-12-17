import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// M2 condicional: o espelho parcial não tem next.config/middleware/
// vercel.json, e inventar um config oficial divergente é pior que não ter.
// - Se um next.config.* existir no repo, ele TEM de declarar os headers.
// - Se não existir, a especificação em docs/HEADERS-CSP-BORDA-20261216.md
//   tem de estar completa para aplicar no config oficial.
describe('M2 headers/CSP (condicional ao config oficial)', () => {
  const root = path.resolve(__dirname, '../..')
  const configCandidates = [
    'next.config.ts',
    'next.config.mts',
    'next.config.js',
    'next.config.mjs',
    'vercel.json',
  ]
  const configPath = configCandidates
    .map((name) => path.join(root, name))
    .find((candidate) => existsSync(candidate))

  const required = [
    'Content-Security-Policy',
    'frame-ancestors',
    'X-Frame-Options',
    'X-Content-Type-Options',
    'nosniff',
    'Referrer-Policy',
    'no-referrer',
    'Strict-Transport-Security',
  ]

  it('config oficial, se presente, declara os headers estaticos', () => {
    if (!configPath) return // coberto pelo teste do documento abaixo
    const source = readFileSync(configPath, 'utf8')
    for (const token of [
      'X-Frame-Options',
      'X-Content-Type-Options',
      'nosniff',
      'Referrer-Policy',
      'strict-origin-when-cross-origin',
      'Strict-Transport-Security',
      'poweredByHeader: false',
    ]) {
      expect(source, `${path.basename(configPath)} sem ${token}`).toContain(token)
    }
  })

  it('CSP e declarada no config ou no middleware, com nonce e bloqueios', () => {
    const candidates = [
      configPath,
      path.join(root, 'middleware.ts'),
    ].filter((candidate): candidate is string => Boolean(candidate && existsSync(candidate)))
    const declaresCsp = /(key:\s*['"]Content-Security-Policy['"]|set\(['"]Content-Security-Policy['"])/
    const cspPath = candidates.find((candidate) => declaresCsp.test(readFileSync(candidate, 'utf8')))
    expect(cspPath, 'nenhum arquivo declara Content-Security-Policy').toBeTruthy()
    const source = readFileSync(cspPath!, 'utf8')
    for (const token of [
      "default-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      'connect-src',
      'nonce-',
    ]) {
      expect(source, `${path.basename(cspPath!)} sem ${token}`).toContain(token)
    }
  })

  it('sem config no espelho, o documento de borda está completo', () => {
    if (configPath) return
    const doc = readFileSync(
      path.join(root, 'docs/HEADERS-CSP-BORDA-20261216.md'),
      'utf8'
    )
    for (const token of [
      ...required,
      'Content-Security-Policy-Report-Only',
      'poweredByHeader: false',
      "default-src 'self'",
      "object-src 'none'",
      'report-only',
    ]) {
      expect(doc, `documento sem ${token}`).toContain(token)
    }
  })
})
