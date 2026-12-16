import { NextResponse } from 'next/server';
import AdmZip from 'adm-zip';
import { authErrorResponse, requireSuperadminContext } from '@/lib/server-auth';
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service';
import { safeErrorLabel } from '@/lib/safe-log'
import {
  BACKUP_NOT_RESTORED,
  BACKUP_NOT_RESTORED_NOTICE,
  BACKUP_PARENT_SCOPED_TABLES,
  RESTORE_ALLOWED_TABLES,
  RESTORE_ORDER,
  backupTableScope,
} from '@/lib/backup-tables';
import {
  existingRowOutOfScope,
  normalizeRestoreRows,
  sha256Hex,
  tableNameFromEntry,
  validateManifestTableContent,
  validateRestoreManifest,
  validateRestoreZipStructure,
  type RestoreManifest,
} from '@/lib/backup-restore';
import { logAccessAudit } from '@/lib/access-audit';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { requireSameOrigin } from '@/lib/same-origin';

/**
 * Restore so aceita tabelas de dados de dominio. Identidade, permissoes,
 * configuracao e auditoria nunca sao sobrescritas por upload de backup.
 *
 * A6 (auditoria 16/12/2026): manifesto obrigatorio com hash por tabela,
 * limites de ZIP/entradas (zip bomb), dedupe, environment/organization
 * forcados em toda linha escopada e conferencia da linha existente antes
 * do upsert. Validacao de TODAS as tabelas acontece antes de qualquer
 * escrita (staging em memoria): lote suspeito nao grava nem parcialmente.
 * A escrita em si continua tabela a tabela (PostgREST nao expoe transacao
 * multi-tabela); erro de escrita no meio e reportado por tabela.
 */
const BLOCKED_TABLES = new Set([
  'users',
  'organizations',
  'user_organizations',
  'member_invites',
  'user_mfa_recovery_codes',
  'user_sessions',
  'login_challenges',
  'trusted_devices',
  'roles',
  'permissions',
  'role_permissions',
  'user_roles',
  'system_settings',
  'backup_settings',
  'audit_logs',
  'backup_logs',
  'client_onboarding_tokens',
  'indicator_tokens',
  'organization_member_area_access',
  'organization_member_area_grants',
  'partner_vault_audit',
  'partner_access_audit',
  'app_idempotency_keys',
]);

type RestoreResult = {
  table: string;
  status: 'success' | 'error' | 'skipped';
  count?: number;
  message?: string;
};

type SkippedEntry = {
  table: string;
  reason: string;
};

type StagedTable = {
  table: string;
  rows: Record<string, unknown>[];
  deduped: number;
};

function readManifest(zip: AdmZip): RestoreManifest | null {
  const entry = zip.getEntry('_manifest.json');
  if (!entry) return null;
  try {
    const parsed = JSON.parse(entry.getData().toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as RestoreManifest;
  } catch {
    return null;
  }
}

type Supabase = ReturnType<typeof createServiceRoleClient>;

/**
 * Confere as linhas que JA existem no banco para os ids do lote: PK de
 * outro environment/organization nunca e sobrescrita pelo upsert.
 * Retorna mensagem de recusa ou null. Erro de consulta = recusa
 * (fail-closed), exceto organization_id ainda inexistente em tabela
 * 'environment-pending-organization', onde a conferencia cai para
 * environment (a coluna nao existe para divergir).
 */
async function checkExistingRowsScope(
  supabase: Supabase,
  table: string,
  rows: Record<string, unknown>[],
  scope: { environment: string; organizationId: string }
): Promise<string | null> {
  const parent = BACKUP_PARENT_SCOPED_TABLES[table];
  if (parent) {
    // Juncao sem escopo proprio: todo pai referenciado tem de existir no
    // escopo do restore.
    const parentIds = Array.from(
      new Set(rows.map((row) => row[parent.foreignKey]).filter((v) => v != null))
    );
    if (rows.some((r) => r[parent.foreignKey] == null)) {
      return `Linha sem ${parent.foreignKey}: nao da para provar o escopo pelo pai. Tabela recusada.`;
    }
    for (let i = 0; i < parentIds.length; i += 500) {
      const chunk = parentIds.slice(i, i + 500);
      const { data, error } = await supabase
        .from(parent.parentTable)
        .select('id, environment, organization_id')
        .in('id', chunk as any[]);
      if (error) return `Nao foi possivel conferir o escopo de ${table} pelo pai. Tabela recusada.`;
      const found = new Map((data ?? []).map((row: any) => [String(row.id), row]));
      for (const id of chunk) {
        const existing = found.get(String(id));
        if (!existing) {
          return `${parent.parentTable} ${String(id)} nao existe: ${table} recusada.`;
        }
        if (existingRowOutOfScope(existing, scope)) {
          return `${table} referencia ${parent.parentTable} de outro ambiente/organizacao. Tabela recusada.`;
        }
      }
    }
    return null;
  }

  const ids = rows.map((row) => row.id).filter((v) => v != null);
  if (ids.length === 0) return null;
  const kind = backupTableScope(table);
  const selectWithOrg = 'id, environment, organization_id';
  const selectEnvOnly = 'id, environment';

  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    let { data, error } = await supabase
      .from(table)
      .select(selectWithOrg)
      .in('id', chunk as any[]);
    if (error && kind === 'environment-pending-organization') {
      const retry = await supabase
        .from(table)
        .select(selectEnvOnly)
        .in('id', chunk as any[]);
      data = retry.data as any;
      error = retry.error;
    }
    if (error) {
      return `Nao foi possivel conferir o escopo das linhas existentes de ${table}. Tabela recusada.`;
    }
    for (const existing of (data ?? []) as Array<Record<string, unknown>>) {
      if (existingRowOutOfScope(existing, scope)) {
        return `Ja existe linha de ${table} (id ${String(existing.id)}) em outro ambiente/organizacao. Restore cruzado bloqueado: tabela inteira recusada.`;
      }
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const originError = requireSameOrigin(request);
    if (originError) return originError;
    const rl = rateLimit(`backup-restore:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 });
    const admin = await requireSuperadminContext();
    if (!admin.organizationId) {
      return NextResponse.json(
        { error: 'Sessão sem organização ativa. Entre na organização para restaurar o backup dela.' },
        { status: 403 }
      );
    }
    const scope = { environment: admin.environment, organizationId: admin.organizationId };
    await logAccessAudit({
      action: 'RESTORE_ATTEMPT',
      resource: 'backup_restore',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId,
      ok: true,
      meta: { endpoint: 'restore' },
    });

    const formData = await request.formData();
    const file = formData.get('file') as File;
    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const fileHash = sha256Hex(buffer);

    let zip: AdmZip;
    try {
      zip = new AdmZip(buffer);
    } catch {
      return NextResponse.json({ error: 'Arquivo não é um ZIP válido.' }, { status: 400 });
    }

    // Limites estruturais antes de descompactar JSON (zip bomb, duplicadas).
    const structureError = validateRestoreZipStructure(
      buffer.length,
      zip.getEntries().map((entry) => ({
        entryName: entry.entryName,
        isDirectory: entry.isDirectory,
        compressedSize: entry.header.compressedSize,
        uncompressedSize: entry.header.size,
      }))
    );
    if (structureError) {
      return NextResponse.json({ error: structureError }, { status: 400 });
    }

    // Manifesto obrigatório, do mesmo environment+organization da sessão.
    const manifest = readManifest(zip);
    const manifestError = validateRestoreManifest(manifest, scope);
    if (manifestError || !manifest) {
      return NextResponse.json({ error: manifestError ?? 'Manifesto inválido.' }, { status: 409 });
    }

    const supabase = createServiceRoleClient();
    const entries = zip
      .getEntries()
      .filter(
        (entry) =>
          !entry.isDirectory &&
          !entry.entryName.endsWith('_error.json') &&
          entry.entryName !== '_manifest.json'
      )
      .sort((a, b) => {
        const indexA = RESTORE_ORDER.indexOf(tableNameFromEntry(a.entryName) as any);
        const indexB = RESTORE_ORDER.indexOf(tableNameFromEntry(b.entryName) as any);
        return (indexA === -1 ? 999 : indexA) - (indexB === -1 ? 999 : indexB);
      });

    const results: RestoreResult[] = [];
    const skipped: SkippedEntry[] = [];
    const staged: StagedTable[] = [];

    // Fase 1 — validação completa, sem escrever nada.
    for (const entry of entries) {
      const tableName = tableNameFromEntry(entry.entryName);
      if (!tableName) {
        return NextResponse.json(
          { error: `Entrada inesperada no ZIP (${entry.entryName}). Restore recusado sem gravar nada.` },
          { status: 400 }
        );
      }
      if (BLOCKED_TABLES.has(tableName)) {
        skipped.push({
          table: tableName,
          reason: 'Tabela protegida: nao pode ser restaurada por upload.',
        });
        continue;
      }
      if (!RESTORE_ALLOWED_TABLES.has(tableName)) {
        return NextResponse.json(
          { error: `Tabela ${tableName} fora da allowlist de restauração. Restore recusado sem gravar nada.` },
          { status: 400 }
        );
      }

      const content = entry.getData().toString('utf8');
      let data: unknown;
      try {
        data = JSON.parse(content);
      } catch {
        return NextResponse.json(
          { error: `Tabela ${tableName} com JSON inválido. Restore recusado sem gravar nada.` },
          { status: 400 }
        );
      }
      if (!Array.isArray(data)) {
        return NextResponse.json(
          { error: `Tabela ${tableName} não é uma lista de linhas. Restore recusado sem gravar nada.` },
          { status: 400 }
        );
      }

      const contentError = validateManifestTableContent(manifest, tableName, content, data.length);
      if (contentError) {
        return NextResponse.json({ error: contentError }, { status: 409 });
      }
      if (data.length === 0) {
        results.push({ table: tableName, status: 'skipped', message: 'Sem linhas para restaurar.' });
        continue;
      }

      const normalized = normalizeRestoreRows(tableName, data, scope);
      if (normalized.error || !normalized.rows) {
        return NextResponse.json(
          { error: `${tableName}: ${normalized.error ?? 'Lote inválido.'} Restore recusado sem gravar nada.` },
          { status: 409 }
        );
      }
      if (normalized.removedColumns.length) {
        skipped.push({
          table: tableName,
          reason: `Colunas sensíveis removidas antes de gravar: ${normalized.removedColumns.join(', ')}.`,
        });
      }
      if (normalized.deduped > 0) {
        skipped.push({
          table: tableName,
          reason: `${normalized.deduped} linha(s) duplicada(s) idêntica(s) deduplicada(s).`,
        });
      }

      const existingError = await checkExistingRowsScope(supabase, tableName, normalized.rows, scope);
      if (existingError) {
        return NextResponse.json({ error: existingError }, { status: 409 });
      }

      staged.push({ table: tableName, rows: normalized.rows, deduped: normalized.deduped });
    }

    // Tabelas do manifesto ausentes no ZIP (backup parcial): avisa, não finge.
    const presentTables = new Set(entries.map((e) => tableNameFromEntry(e.entryName)));
    for (const item of manifest.tables ?? []) {
      if (!presentTables.has(item.table)) {
        skipped.push({
          table: item.table,
          reason: 'Consta no manifesto mas não veio no ZIP (backup parcial); não restaurada.',
        });
      }
    }

    // Fase 2 — escrita, tabela a tabela, em lotes.
    for (const { table: tableName, rows } of staged) {
      let written = 0;
      let writeError: string | null = null;
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from(tableName).upsert(rows.slice(i, i + 500));
        if (error) {
          writeError = error.message;
          break;
        }
        written += Math.min(500, rows.length - i);
      }
      if (writeError) {
        console.error(`Error restoring ${tableName}: falha de escrita`);
        results.push({
          table: tableName,
          status: 'error',
          count: written,
          message: writeError,
        });
      } else {
        results.push({ table: tableName, status: 'success', count: rows.length });
      }
    }

    let auditLogged = false;
    try {
      const { error: auditError } = await supabase.from('audit_logs').insert([
        {
          table_name: 'backups',
          action: 'restore',
          performed_by: admin.userId,
          environment: admin.environment,
          new_data: {
            file_name: file.name,
            sha256: fileHash,
            session_id: admin.sessionId,
            manifest_environment: manifest.environment ?? null,
            manifest_organization_id: manifest.organization_id ?? null,
            restored: results.filter((item) => item.status === 'success').length,
            failed: results.filter((item) => item.status === 'error').length,
            skipped: skipped.length,
          },
        },
      ]);
      if (auditError) throw auditError;
      auditLogged = true;
    } catch (auditError) {
      console.error('Restore: falha ao registrar auditoria:', safeErrorLabel(auditError));
    }

    return NextResponse.json({
      message: 'Importacao concluida',
      notice: BACKUP_NOT_RESTORED_NOTICE,
      not_restored: [...BACKUP_NOT_RESTORED],
      environment: admin.environment,
      organization_id: admin.organizationId,
      results,
      skipped,
      audit: auditLogged ? 'registered' : 'failed',
    });
  } catch (error: any) {
    const unauthorized = authErrorResponse(error);
    if (unauthorized) return unauthorized;
    if (error instanceof ServiceRoleConfigError) {
      console.error('Restore Error:', safeErrorLabel(error));
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      );
    }
    console.error('Restore Error:', safeErrorLabel(error));
    return NextResponse.json(
      { error: error.message || 'Falha na importacao' },
      { status: 500 }
    );
  }
}
