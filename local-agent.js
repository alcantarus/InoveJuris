const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();
const cron = require('node-cron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

// Agente local de backup (DR) do InoveJuris.
//
// O que ele faz:
// - le as regras de "backup_schedules" em system_settings;
// - agenda um pg_dump local (C:\Backups no Windows ou ./backups);
// - grava o resultado em "backup_status" no mesmo ambiente/empresa da regra.
//
// Importante (01/12/2026): system_settings nao tem mais SELECT para anon nem
// para authenticated. Este agente exige SUPABASE_SERVICE_ROLE_KEY. A chave anon
// nao funciona mais e nunca deve ser usada como fallback.
//
// Este e um dump COMPLETO do banco (todas as empresas/ambientes). Ele e um DR
// local e nao substitui o backup por tenant de /api/backup/generate.

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL_PROD || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const dbUrl = process.env.DB_URL_POOLER;
const defaultEnvironment =
  process.env.NEXT_PUBLIC_APP_ENV === 'test' ? 'test' : 'production';

if (!supabaseUrl) {
  console.error('ERRO: defina NEXT_PUBLIC_SUPABASE_URL_PROD ou NEXT_PUBLIC_SUPABASE_URL.');
  process.exit(1);
}
if (!supabaseKey) {
  console.error(
    'ERRO: defina SUPABASE_SERVICE_ROLE_KEY. A chave anon nao le system_settings.'
  );
  process.exit(1);
}
if (!dbUrl) {
  console.error('ERRO: defina DB_URL_POOLER para o pg_dump.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let tarefasAtivas = [];
let agendando = false;
let backupEmAndamento = false;
let assinaturaAgendamentos = '';

function pastaBackup() {
  return process.platform === 'win32'
    ? 'C:\\Backups'
    : path.join(process.cwd(), 'backups');
}

function normalizarAmbiente(value) {
  if (value === 'test') return 'test';
  if (value === 'production') return 'production';
  return defaultEnvironment;
}

/**
 * Le todas as regras de backup. Nao usa maybeSingle(): a tabela tem uma linha
 * por (key, environment, organization_id), entao podem existir varias.
 */
async function lerRegras() {
  const { data, error } = await supabase
    .from('system_settings')
    .select('value, environment, organization_id')
    .eq('key', 'backup_schedules');

  if (error) {
    // null (e nao []) para o chamador nao apagar os agendamentos atuais
    // por causa de uma falha transitoria de leitura.
    console.error('ERRO ao buscar backup_schedules:', error.message);
    return null;
  }

  const regras = [];

  for (const row of data || []) {
    const environment = normalizarAmbiente(row.environment);
    const organizationId = row.organization_id || null;
    let schedules = row.value;

    // jsonb normalmente chega como objeto; aceita string por compatibilidade.
    if (typeof schedules === 'string') {
      try {
        schedules = JSON.parse(schedules);
      } catch {
        schedules = [];
      }
    }
    if (!Array.isArray(schedules)) continue;

    for (const schedule of schedules) {
      if (!schedule || !Array.isArray(schedule.days) || schedule.days.length === 0) {
        continue;
      }

      const time = typeof schedule.time === 'string' ? schedule.time : '02:00';
      const [hour, minute] = time.split(':');
      if (!hour || !minute) continue;

      const cronExpression = `${minute} ${hour} * * ${schedule.days.join(',')}`;
      if (!cron.validate(cronExpression)) {
        console.error(`Expressao cron invalida: ${cronExpression}`);
        continue;
      }

      regras.push({
        id: String(schedule.id ?? cronExpression),
        environment,
        organizationId,
        cronExpression,
      });
    }
  }

  return regras;
}

/**
 * Rele as regras a cada minuto. O mesmo pg_dump cobre todas as empresas, entao
 * as regras sao agrupadas pela expressao cron para nao rodar em duplicidade.
 */
async function agendarBackups() {
  if (agendando) return;
  agendando = true;

  console.log('--- Verificando agendamentos no Supabase ---');

  try {
    const regras = await lerRegras();
    if (regras === null) return;

    // So reage quando o conjunto de regras muda. Recriar as tarefas a cada
    // minuto poderia perder o disparo se o horario coincidisse com a recarga.
    const assinatura = JSON.stringify(
      regras
        .map(
          (r) =>
            `${r.cronExpression}|${r.environment}|${r.organizationId || 'global'}`
        )
        .sort()
    );

    if (assinatura === assinaturaAgendamentos) {
      console.log('Agendamentos sem alteracao.');
      return;
    }
    assinaturaAgendamentos = assinatura;

    tarefasAtivas.forEach((tarefa) => tarefa.stop());
    tarefasAtivas = [];

    if (regras.length === 0) {
      console.log('Nenhum agendamento configurado.');
      return;
    }

    const porCron = new Map();
    for (const regra of regras) {
      const atual = porCron.get(regra.cronExpression) || [];
      atual.push(regra);
      porCron.set(regra.cronExpression, atual);
    }

    for (const [cronExpression, escopos] of porCron.entries()) {
      const tarefa = cron.schedule(cronExpression, () => {
        const now = new Date().toLocaleString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
        });
        console.log(`[${now}] Disparando backup agendado (${cronExpression})...`);
        executarBackup(escopos);
      });

      tarefasAtivas.push(tarefa);
      console.log(
        `Backup agendado: ${cronExpression} (${escopos.length} empresa(s)/ambiente(s))`
      );
    }
  } catch (error) {
    console.error('ERRO CRITICO ao agendar backups:', error);
  } finally {
    agendando = false;
  }
}

function executarBackup(escopos) {
  if (backupEmAndamento) {
    console.log('Backup anterior ainda em andamento; este disparo sera ignorado.');
    return;
  }
  backupEmAndamento = true;

  const pasta = pastaBackup();

  try {
    if (!fs.existsSync(pasta)) {
      fs.mkdirSync(pasta, { recursive: true });
    }
  } catch (err) {
    console.error(`Erro ao criar pasta de backup: ${err.message}`);
    backupEmAndamento = false;
    return;
  }

  const timestamp = new Date()
    .toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
    .replace(/[: ]/g, '-');
  const arquivoBackup = path.join(pasta, `backup-${timestamp}.sql`);

  console.log('Executando pg_dump...');

  // execFile (sem shell) evita que caracteres da URL sejam interpretados.
  execFile('pg_dump', ['--dbname', dbUrl, '-f', arquivoBackup, '-v'], async (error) => {
    let status = 'SUCCESS';
    let errorMessage = null;

    if (error) {
      console.error(`ERRO CRITICO no pg_dump: ${error.message}`);
      status = 'FAILURE';
      errorMessage =
        error.code === 'ENOENT' ? 'pg_dump nao encontrado no PATH' : error.message;
    } else if (!fs.existsSync(arquivoBackup)) {
      console.error('ERRO: o arquivo de backup nao foi criado.');
      status = 'FAILURE';
      errorMessage = 'Arquivo nao criado';
    } else {
      const stats = fs.statSync(arquivoBackup);

      if (stats.size === 0) {
        console.error('ERRO: o arquivo de backup foi criado, mas esta vazio.');
        status = 'FAILURE';
        errorMessage = 'Arquivo de backup vazio';
      } else {
        console.log(
          `Backup realizado com sucesso: ${arquivoBackup} (${stats.size} bytes).`
        );
      }
    }

    // Uma regra por empresa/ambiente: o status vai para o mesmo escopo da regra.
    const escoposUnicos = Array.from(
      new Map(
        escopos.map((escopo) => [
          `${escopo.environment}|${escopo.organizationId || 'global'}`,
          escopo,
        ])
      ).values()
    );

    await Promise.all(
      escoposUnicos.map((escopo) => registrarStatus(escopo, status, errorMessage))
    );
    backupEmAndamento = false;
  });
}

/**
 * Grava o status na mesma chave/ambiente/empresa que originou o agendamento.
 * O onConflict precisa das tres colunas por causa da UNIQUE de system_settings.
 */
async function registrarStatus(escopo, status, errorMessage) {
  const payload = {
    last_backup_date: new Date().toISOString(),
    status,
    error_message: errorMessage,
  };

  const { error } = await supabase.from('system_settings').upsert(
    {
      key: 'backup_status',
      value: payload,
      environment: escopo.environment,
      organization_id: escopo.organizationId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key,environment,organization_id' }
  );

  const alvo = `${escopo.environment}/${escopo.organizationId || 'global'}`;

  if (error) {
    console.error(`Erro ao registrar status (${alvo}):`, error.message);
  } else {
    console.log(`Status ${status} registrado (${alvo}).`);
  }
}

// Verifica agendamentos a cada 1 minuto.
setInterval(agendarBackups, 60000);

console.log('Agente de Backup (InoveJuris) iniciado. Ambiente padrao:', defaultEnvironment);
agendarBackups();
