import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Teste estrutural do pacote banco da auditoria (A2/A3/A5/A7/M11/M12).
// Nao executa SQL: trava o contrato dos tres arquivos para uma edicao
// futura nao reabrir escrita direta/anon sem perceber.
const docs = join(process.cwd(), 'docs')
const verify = readFileSync(join(docs, 'SQL-SEGURANCA-BANCO-VERIFY-20261216.sql'), 'utf8')
const forward = readFileSync(join(docs, 'SQL-SEGURANCA-BANCO-FORWARD-20261216.sql'), 'utf8')
const rollback = readFileSync(join(docs, 'SQL-SEGURANCA-BANCO-ROLLBACK-20261216.sql'), 'utf8')

const RPCS_21 = [
  'app_create_member_invite', 'app_list_member_invites', 'app_resend_member_invite',
  'app_org_invite_member', 'app_org_members', 'app_org_remove_member',
  'app_org_update_member_role', 'app_multiarea_catalog_create',
  'app_multiarea_catalog_deactivate', 'app_multiarea_catalog_update',
  'app_multiarea_member_access_replace', 'app_multiarea_org_area_disable',
  'app_multiarea_org_area_enable', 'app_register_commission_payment',
  'app_validate_session', 'confirm_process_deadline', 'create_process_deadline',
  'delete_process_deadline', 'update_process_deadline', 'grant_client_role',
  'end_client_role',
]

describe('VERIFY somente leitura (A8 dump)', () => {
  it('nao contem comando de escrita', () => {
    const semComentarios = verify.replace(/^--.*$/gm, '')
    expect(semComentarios).not.toMatch(
      /^\s*(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/im,
    )
  })

  it('despeja definicao das 21 RPCs e das views do portal', () => {
    for (const rpc of RPCS_21) expect(verify).toContain(`'${rpc}'`)
    expect(verify).toContain('pg_get_functiondef')
    expect(verify).toContain('vw_indicator_commission_status')
    expect(verify).toContain('vw_portal_commission_details')
    expect(verify).toContain('pg_get_viewdef')
  })

  it('lista policies/grants anon e tabelas backup', () => {
    expect(verify).toContain('pg_policies')
    expect(verify).toContain("'(^|_)(backup|bkp)(_|$)'")
    expect(verify).toContain('client_onboarding_tokens')
  })
})

describe('FORWARD com backup e guardas', () => {
  it('transacao unica, backup antes de alterar e aborta se ja aplicado', () => {
    expect(forward).toMatch(/^begin;/m)
    expect(forward.trimEnd()).toMatch(/commit;$/)
    expect(forward.indexOf('_seguranca_banco_backup_20261216'))
      .toBeLessThan(forward.indexOf("('payments',"))
    expect(forward).toContain('ja aplicado')
  })

  it('A3: financeira fechada, excecoes so com allowlist de coluna', () => {
    for (const t of ['payments', 'commission_payments', 'installment_history',
                     'contract_gps_guides', 'partner_area_values',
                     'partner_vault_audit', 'app_idempotency_keys']) {
      expect(forward).toContain(`('${t}',`)
    }
    expect(forward).toContain("('installments',              'select, update')")
    expect(forward).toContain("('contracts',                 'select, update')")
    expect(forward).toContain('_seg_guard_update')
    expect(forward).toContain("'Prorrogada'")
    expect(forward).toContain('inssPassword')
  })

  it('A2: policy restritiva de menor com slug ou superadmin, fail-closed', () => {
    expect(forward).toContain('as restrictive for select')
    expect(forward).toContain('clients.minor.read')
    expect(forward).toContain('is_superadmin')
    expect(forward).toContain('_seg_client_is_minor')
  })

  it('A5/A7/M12: revoke all de public/anon/authenticated antes do minimo', () => {
    expect(forward).toContain('revoke all on table public.%I from public, anon, authenticated')
    expect(forward).toContain("tablename in ('clients', 'client_onboarding_tokens')")
    expect(forward).toContain('security_invoker = true')
  })

  it('M11: SHA-256 com ator, TTL e limpeza, sem md5 novo', () => {
    expect(forward).toContain('_seg_sha256_hex')
    expect(forward).toContain('_seg_actor_id()')
    expect(forward).toContain("interval '30 days'")
    expect(forward).toContain('_seg_idempotency_cleanup')
    // md5( so aparece nas guardas de troca, nunca como hash novo gravado
    for (const linha of forward.split('\n')) {
      if (linha.includes('md5(')) {
        expect(linha).toMatch(/position|replace|sem md5|sobrou|md5 no|md5 e|md5\(/)
        expect(linha).not.toMatch(/v_hash\s*:=/)
      }
    }
  })

  it('conferencia final aborta se sobrar grant aberto', () => {
    expect(forward).toContain('sobrou grant anon/PUBLIC')
    expect(forward).toContain('sobrou escrita direta authenticated')
  })
})

describe('ROLLBACK restaura do backup', () => {
  it('exige marker e restaura policies/grants/funcoes', () => {
    expect(rollback).toContain("objeto = 'marker'")
    expect(rollback).toContain('as restrictive')
    expect(rollback).toContain("objeto like 'funcao:%'")
    expect(rollback).toContain('drop function if exists public._seg_can_read_minor()')
    expect(rollback).toContain('REABRE')
  })
})
