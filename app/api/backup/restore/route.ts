import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import AdmZip from 'adm-zip';
import { authErrorResponse, requireSuperadminContext } from '@/lib/server-auth';
import { createServiceRoleClient, ServiceRoleConfigError } from '@/lib/supabase-service';
import {
  BACKUP_NOT_RESTORED,
  BACKUP_NOT_RESTORED_NOTICE,
  RESTORE_ALLOWED_TABLES,
  RESTORE_ORDER,
  sanitizeBackupRows,
} from '@/lib/backup-tables';
import { logAccessAudit } from '@/lib/access-audit';
import { getClientIp, rateLimit } from '@/lib/rate-limit';

/**
 * Restore so aceita tabelas de dados de dominio. Identidade, permissoes,
 * configuracao e auditoria nunca sao sobrescritas por upload de backup.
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

type Manifest = {
  environment?: string;
  organization_id?: string | null;
  generated_at?: string;
};

function tableNameFromEntry(name: string): string | null {
  if (!/^[A-Za-z0-9_]+\.json$/i.test(name)) return null;
  return name.slice(0, -'.json'.length);
}

function readManifest(zip: AdmZip): Manifest | null {
  const entry = zip.getEntry('_manifest.json');
  if (!entry) return null;

  try {
    const parsed = JSON.parse(entry.getData().toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Manifest;
  } catch {
    return null;
  }
}

/**
 * Confere se as linhas pertencem ao ambiente/organizacao do restore antes de
 * gravar. Qualquer linha cruzada invalida a tabela inteira: nao fazemos upsert
 * parcial de um lote suspeito.
 */
function normalizeRows(
  rows: unknown[],
  environment: string,
  organizationId: string | null
): { rows?: Record<string, unknown>[]; error?: string; addedEnvironment: boolean; addedOrganization: boolean } {
  const objects = rows.filter(
    (row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row)
  );

  if (objects.length !== rows.length) {
    return {
      error: 'Contem linhas que nao sao objetos JSON.',
      addedEnvironment: false,
      addedOrganization: false,
    };
  }

  const hasEnvironment = objects.some((row) => 'environment' in row);
  const hasOrganization = objects.some((row) => 'organization_id' in row);

  if (hasEnvironment) {
    const divergentes = objects.filter(
      (row) => row.environment != null && row.environment !== environment
    ).length;

    if (divergentes > 0) {
      return {
        error: `${divergentes} linha(s) de outro ambiente. Esperado "${environment}".`,
        addedEnvironment: false,
        addedOrganization: false,
      };
    }
  }

  if (hasOrganization) {
    if (!organizationId) {
      // Sem organizacao ativa na sessao nao da para provar que o lote e do
      // mesmo tenant. Recusar e mais seguro que gravar no escuro.
      const comOrganizacao = objects.filter((row) => row.organization_id != null).length;

      if (comOrganizacao > 0) {
        return {
          error: `${comOrganizacao} linha(s) com organization_id, mas a sessao nao tem organizacao ativa.`,
          addedEnvironment: false,
          addedOrganization: false,
        };
      }
    } else {
      const divergentes = objects.filter(
        (row) => row.organization_id != null && row.organization_id !== organizationId
      ).length;

      if (divergentes > 0) {
        return {
          error: `${divergentes} linha(s) de outra organizacao. Restore cruzado bloqueado.`,
          addedEnvironment: false,
          addedOrganization: false,
        };
      }
    }
  }

  const normalized = objects.map((row) => {
    const copy = { ...row };
    if (hasEnvironment) copy.environment = environment;
    if (hasOrganization && organizationId) copy.organization_id = organizationId;
    return copy;
  });

  return {
    rows: normalized,
    addedEnvironment: hasEnvironment,
    addedOrganization: hasOrganization && Boolean(organizationId),
  };
}

export async function POST(request: Request) {
  try {
    const rl = rateLimit(`backup-restore:${getClientIp(request)}`, 10, 10 * 60 * 1000)
    if (!rl.ok) return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }, { status: 429 })
    const admin = await requireSuperadminContext();
    await logAccessAudit({
      action: 'RESTORE_ATTEMPT',
      resource: 'backup_restore',
      actorId: admin.userId,
      environment: admin.environment,
      organizationId: admin.organizationId || null,
      ok: true,
      meta: { endpoint: 'restore' },
    });

    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const fileHash = createHash('sha256').update(buffer).digest('hex');
    const zip = new AdmZip(buffer);

    // Um ZIP com manifesto de outro ambiente/organizacao e recusado antes de
    // qualquer escrita. Backups antigos (sem manifesto) seguem para a
    // validacao linha a linha.
    const manifest = readManifest(zip);
    if (manifest?.environment && manifest.environment !== admin.environment) {
      return NextResponse.json(
        {
          error: `Backup do ambiente "${manifest.environment}" nao pode ser restaurado em "${admin.environment}".`,
        },
        { status: 409 }
      );
    }
    if (manifest?.organization_id) {
      if (!admin.organizationId || manifest.organization_id !== admin.organizationId) {
        return NextResponse.json(
          { error: 'Backup de outra organizacao. Restore cruzado bloqueado.' },
          { status: 409 }
        );
      }
    }

    // Restore grava com service_role: falha explicita se a chave nao estiver
    // configurada, sem cair para anon e mascarar o problema.
    const supabase = createServiceRoleClient();

    const entries = zip
      .getEntries()
      .filter(
        (entry) =>
          !entry.isDirectory &&
          !entry.name.endsWith('_error.json') &&
          tableNameFromEntry(entry.name)
      )
      .sort((a, b) => {
        const indexA = RESTORE_ORDER.indexOf(tableNameFromEntry(a.name) as any);
        const indexB = RESTORE_ORDER.indexOf(tableNameFromEntry(b.name) as any);
        return (indexA === -1 ? 999 : indexA) - (indexB === -1 ? 999 : indexB);
      });

    const results: RestoreResult[] = [];
    const skipped: SkippedEntry[] = [];

    for (const entry of entries) {
      const tableName = tableNameFromEntry(entry.name)!;

      if (BLOCKED_TABLES.has(tableName)) {
        skipped.push({
          table: tableName,
          reason: 'Tabela protegida: nao pode ser restaurada por upload.',
        });
        continue;
      }

      if (!RESTORE_ALLOWED_TABLES.has(tableName)) {
        skipped.push({
          table: tableName,
          reason: 'Fora da allowlist de restauracao.',
        });
        continue;
      }

      try {
        const data = JSON.parse(entry.getData().toString('utf8'));

        if (!Array.isArray(data) || data.length === 0) {
          results.push({
            table: tableName,
            status: 'skipped',
            message: 'Sem linhas para restaurar.',
          });
          continue;
        }

        const normalized = normalizeRows(
          data,
          admin.environment,
          admin.organizationId
        );

        if (normalized.error || !normalized.rows) {
          results.push({
            table: tableName,
            status: 'error',
            message: normalized.error ?? 'Lote invalido.',
          });
          continue;
        }

        // ZIP antigo pode trazer segredo (ex.: clients.inssPassword de antes
        // da contenção): nunca volta para o banco pelo restore, nem
        // sobrescreve o legado já migrado/limpo pelo Cofre.
        const { rows: safeRows, removedColumns } = sanitizeBackupRows(tableName, normalized.rows);
        if (removedColumns.length) {
          skipped.push({
            table: tableName,
            reason: `Colunas sensíveis removidas antes de gravar: ${removedColumns.join(', ')}.`,
          });
        }

        const { error } = await supabase.from(tableName).upsert(safeRows);

        if (error) {
          console.error(`Error restoring ${tableName}:`, error);
          results.push({ table: tableName, status: 'error', message: error.message });
        } else {
          results.push({
            table: tableName,
            status: 'success',
            count: safeRows.length,
          });
        }
      } catch (e: any) {
        console.error(`Error parsing ${tableName}:`, e);
        results.push({ table: tableName, status: 'error', message: e.message });
      }
    }

    // Toda restauracao precisa deixar rastro, mesmo quando alguns itens falham.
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
            manifest_environment: manifest?.environment ?? null,
            manifest_organization_id: manifest?.organization_id ?? null,
            restored: results.filter((item) => item.status === 'success').length,
            failed: results.filter((item) => item.status === 'error').length,
            skipped: skipped.length,
          },
        },
      ]);

      if (auditError) throw auditError;
      auditLogged = true;
    } catch (auditError) {
      console.error('Restore: falha ao registrar auditoria:', auditError);
    }

    return NextResponse.json({
      message: 'Importacao concluida',
      // Restore de dados não recria organização nem acesso de ninguém.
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
      console.error('Restore Error:', error.message);
      return NextResponse.json(
        { error: 'Servidor sem configuracao de service role.' },
        { status: 503 }
      );
    }

    console.error('Restore Error:', error);
    return NextResponse.json(
      { error: error.message || 'Falha na importacao' },
      { status: 500 }
    );
  }
}
