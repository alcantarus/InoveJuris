#!/usr/bin/env node
/**
 * Diagnóstico: verifica por que arquivos do Storage falham no backup.
 * Não imprime segredos. Roda com as mesmas envs do local-agent.
 *
 * Uso:
 *   node scripts/diagnose-storage-backup.js
 */
require('dotenv').config({ path: '.env.local' })
require('dotenv').config()
const { createClient } = require('@supabase/supabase-js')

const url =
  process.env.NEXT_PUBLIC_SUPABASE_URL_PROD ||
  process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!url || !key) {
  console.error('Faltam NEXT_PUBLIC_SUPABASE_URL(_PROD) ou SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const targets = [
  'templates/cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd/1772932288340_confissao-de-divida.docx',
  'templates/eaf29983-1998-40a4-bd07-03ea09b4adfa/1772814327484_teste01.docx',
  'templates/eaf29983-1998-40a4-bd07-03ea09b4adfa/1775448454054_Contrato.docx',
]

async function main() {
  for (const target of targets) {
    const [bucket, ...rest] = target.split('/')
    const path = rest.join('/')
    const folder = rest.slice(0, -1).join('/')
    const name = rest[rest.length - 1]

    console.log('\n===', target)

    // 1) Lista a pasta pai
    const { data: list, error: listErr } = await supabase.storage
      .from(bucket)
      .list(folder, { limit: 100, search: name })
    if (listErr) {
      console.log('LIST_ERR', listErr.message)
    } else {
      const hit = (list || []).find((i) => i.name === name)
      console.log('LIST_HIT', Boolean(hit))
      if (hit) {
        console.log('LIST_ITEM', {
          name: hit.name,
          id: hit.id,
          hasId: Boolean(hit.id),
          metadataSize: hit.metadata?.size,
          mimetype: hit.metadata?.mimetype,
        })
      } else {
        console.log('LIST_NAMES', (list || []).map((i) => i.name))
      }
    }

    // 2) Download direto
    const { data, error } = await supabase.storage.from(bucket).download(path)
    if (error) {
      console.log('DOWNLOAD_ERR', error.message, error.statusCode || '')
    } else {
      const buf = Buffer.from(await data.arrayBuffer())
      console.log('DOWNLOAD_OK', { bytes: buf.length })
    }

    // 3) Signed URL (diagnóstico alternativo)
    const { data: signed, error: signErr } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, 60)
    if (signErr) {
      console.log('SIGNED_ERR', signErr.message)
    } else {
      const signedUrl = signed?.signedUrl || ''
      console.log('SIGNED_OK', Boolean(signedUrl))
      try {
        const u = new URL(signedUrl)
        console.log('SIGNED_HOST', u.host)
        console.log('SIGNED_PATH', u.pathname)
      } catch {
        console.log('SIGNED_URL_PARSE_FAIL')
      }
      try {
        const res = await fetch(signedUrl)
        const body = await res.text().catch(() => '')
        console.log('SIGNED_FETCH_STATUS', res.status)
        console.log('SIGNED_FETCH_BODY', body.slice(0, 200))
      } catch (e) {
        console.log('SIGNED_FETCH_ERR', e.message)
      }
    }
  }
}

main().catch((e) => {
  console.error('FATAL', e.message)
  process.exit(1)
})
