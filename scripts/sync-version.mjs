#!/usr/bin/env node
/**
 * Gera lib/version.ts a partir do package.json e do histórico do Git.
 *
 * - MAJOR.MINOR vem do package.json (ex.: "2.0.0" -> "2.0")
 * - PATCH é o número de commits (git rev-list --count HEAD)
 * - BUILD_HASH é o SHA curto do commit atual
 * - BUILD_DATE é o timestamp ISO da geração
 *
 * Este script nunca falha o build: qualquer erro cai em valores padrão.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_PATH = join(ROOT, 'package.json')
const OUTPUT_PATH = join(ROOT, 'lib', 'version.ts')

const FALLBACK_VERSION = { major: 2, minor: 0 }

function readPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync(PACKAGE_PATH, 'utf8'))
    const match = String(pkg.version || '').match(/^(\d+)\.(\d+)/)
    if (match) return { major: Number(match[1]), minor: Number(match[2]) }
  } catch (error) {
    console.warn('[version] Não foi possível ler o package.json:', error.message)
  }
  return FALLBACK_VERSION
}

function runGit(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

function getCommitCount() {
  const count = Number.parseInt(runGit(['rev-list', '--count', 'HEAD']), 10)
  if (Number.isFinite(count)) return count

  // Em CI sem histórico do Git, deriva um patch estável a partir do SHA do deploy.
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || ''
  if (sha) {
    const derived = Number.parseInt(sha.slice(0, 7), 16) % 1000
    if (Number.isFinite(derived)) return derived
  }

  return 0
}

function getBuildHash() {
  const vercelSha = process.env.VERCEL_GIT_COMMIT_SHA || ''
  if (vercelSha) return vercelSha.slice(0, 7)

  return runGit(['rev-parse', '--short', 'HEAD']) || 'dev'
}

function buildFileContent({ major, minor }, patch, hash, date) {
  const version = `${major}.${minor}.${patch}`
  return `// Arquivo gerado automaticamente por scripts/sync-version.mjs.
// Não edite manualmente: rode "npm run version:sync" para atualizar.

export const APP_VERSION = '${version}'
export const APP_MAJOR_MINOR = '${major}.${minor}'
export const BUILD_HASH = '${hash}'
export const BUILD_DATE = '${date}'
`
}

function writeVersionFile(content) {
  try {
    writeFileSync(OUTPUT_PATH, content, 'utf8')
    console.log('[version] lib/version.ts atualizado.')
  } catch (error) {
    console.warn('[version] Não foi possível gravar lib/version.ts:', error.message)
  }
}

function main() {
  const base = readPackageVersion()
  const patch = getCommitCount()
  const hash = getBuildHash()
  const date = new Date().toISOString()

  writeVersionFile(buildFileContent(base, patch, hash, date))
  console.log(`[version] v${base.major}.${base.minor}.${patch} (build ${hash})`)
}

try {
  main()
} catch (error) {
  // Nunca quebra o build: em caso de erro extremo, garante um arquivo mínimo válido.
  console.warn('[version] Falha inesperada, usando valores padrão:', error?.message || error)
  try {
    if (!existsSync(OUTPUT_PATH)) {
      writeVersionFile(buildFileContent(FALLBACK_VERSION, 0, 'dev', new Date().toISOString()))
    }
  } catch {
    // silêncio: versionamento é informativo e não deve bloquear nada
  }
}
