const { createClient } = require('@supabase/supabase-js');
// .env.local tem precedencia (mesma ordem do Next.js); .env completa o restante.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const cron = require('node-cron');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');
const { ZipArchive } = require('archiver');
const nodemailer = require('nodemailer');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const path = require('path');
const fs = require('fs');
const os = require('os');

const execFileAsync = promisify(execFile);

// Buckets de Storage que entram no backup integral (metadados ficam no banco,
// os arquivos ficam no S3 do Supabase e precisam ser baixados a parte).
const STORAGE_BUCKETS = ['client_documents', 'templates', 'marketing'];
const BACKUP_VERSION = 6;

// ---------------------------------------------------------------------------
// Criptografia LGPD (AES-256-GCM)
//
// Todo artefato com dados (dump, globais e storage) e gravado no disco e
// enviado ao Drive ja criptografado. A chave mestre NUNCA vai para o backup,
// para o Drive, para o banco ou para a UI. O manifesto guarda apenas metadados
// publicos (key_id, IV, salt, hashes), nunca a chave.
// ---------------------------------------------------------------------------
const BACKUP_CRYPTO_MAGIC = Buffer.from('IJBKP1\n', 'ascii');
const BACKUP_CRYPTO_ALG = 'aes-256-gcm';
const BACKUP_CRYPTO_VERSION = 1;
const BACKUP_CRYPTO_HKDF_INFO = 'inovejuris-backup-v1';

function chaveDeTexto(valor) {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!texto) return null;
  let buffer;
  if (/^[0-9a-fA-F]{64}$/.test(texto)) {
    buffer = Buffer.from(texto, 'hex');
  } else {
    buffer = Buffer.from(texto, 'base64');
  }
  return buffer.length === 32 ? buffer : null;
}

/**
 * Le a chave ativa e o chaveiro de rotacao do ambiente. O chaveiro permite
 * manter backups antigos restauraveis depois de uma rotacao:
 * BACKUP_ENCRYPTION_KEYS={"k1":"...","k2":"..."} + BACKUP_ENCRYPTION_KEY_ID=k2
 */
function carregarChavesCripto() {
  const chaves = new Map();

  if (process.env.BACKUP_ENCRYPTION_KEYS) {
    try {
      const parsed = JSON.parse(process.env.BACKUP_ENCRYPTION_KEYS);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [id, valor] of Object.entries(parsed)) {
          const chave = chaveDeTexto(valor);
          if (chave) chaves.set(String(id), chave);
        }
      }
    } catch (error) {
      console.error(
        'ERRO: BACKUP_ENCRYPTION_KEYS nao e um JSON valido. A criptografia sera bloqueada.'
      );
    }
  }

  const unica = chaveDeTexto(process.env.BACKUP_ENCRYPTION_KEY);
  const idPadrao = String(process.env.BACKUP_ENCRYPTION_KEY_ID || 'k1').trim() || 'k1';
  if (unica && !chaves.has(idPadrao)) chaves.set(idPadrao, unica);

  const activeKeyId = String(
    process.env.BACKUP_ENCRYPTION_KEY_ID || (chaves.keys().next().value || 'k1')
  ).trim() || 'k1';

  return {
    configured: chaves.size > 0,
    activeKeyId,
    keys: chaves,
  };
}

function fingerprintChave(chave) {
  return crypto.createHash('sha256').update(chave).digest('hex').slice(0, 16);
}

function chaveDoChaveiro(keyring, keyId) {
  if (!keyring || !keyring.configured) {
    throw new Error(
      'Criptografia nao configurada. Rode "node scripts/backup-key.js init" e reinicie o agente.'
    );
  }
  const chave = keyring.keys.get(String(keyId));
  if (!chave) {
    throw new Error(
      `Chave de criptografia "${keyId}" nao encontrada. Verifique BACKUP_ENCRYPTION_KEYS.`
    );
  }
  return chave;
}

function derivarChaveArquivo(master, salt, keyId) {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      master,
      salt,
      Buffer.from(`${BACKUP_CRYPTO_HKDF_INFO}:${keyId}`),
      32
    )
  );
}

class CriptografiaTransform extends Transform {
  constructor(key, iv, aad) {
    super();
    this.cipher = crypto.createCipheriv(BACKUP_CRYPTO_ALG, key, iv, { authTagLength: 16 });
    if (aad) this.cipher.setAAD(aad);
  }

  _transform(chunk, _encoding, callback) {
    try {
      callback(null, this.cipher.update(chunk));
    } catch (error) {
      callback(error);
    }
  }

  _flush(callback) {
    try {
      const final = this.cipher.final();
      if (final.length) this.push(final);
      // O GCM nao inclui o tag no ciphertext; ele e gravado no fim do arquivo.
      this.push(this.cipher.getAuthTag());
      callback();
    } catch (error) {
      callback(error);
    }
  }
}

class DescriptografiaTransform extends Transform {
  constructor(key, iv, aad) {
    super();
    this.decipher = crypto.createDecipheriv(BACKUP_CRYPTO_ALG, key, iv, { authTagLength: 16 });
    if (aad) this.decipher.setAAD(aad);
    this.rest = Buffer.alloc(0);
  }

  _transform(chunk, _encoding, callback) {
    try {
      this.rest = Buffer.concat([this.rest, chunk]);
      if (this.rest.length <= 16) {
        callback();
        return;
      }
      const safe = this.rest.subarray(0, this.rest.length - 16);
      this.rest = this.rest.subarray(this.rest.length - 16);
      callback(null, this.decipher.update(safe));
    } catch (error) {
      callback(error);
    }
  }

  _flush(callback) {
    try {
      if (this.rest.length !== 16) {
        throw new Error('Arquivo criptografado truncado (tag GCM ausente).');
      }
      this.decipher.setAuthTag(this.rest);
      const final = this.decipher.final();
      if (final.length) this.push(final);
      callback();
    } catch (error) {
      callback(error);
    }
  }
}

function lerExato(fd, buffer, offset, length, position) {
  let lido = 0;
  while (lido < length) {
    const n = fs.readSync(fd, buffer, offset + lido, length - lido, position + lido);
    if (n <= 0) throw new Error('Fim inesperado do arquivo criptografado.');
    lido += n;
  }
}

function lerCabecalhoCripto(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  try {
    const magic = Buffer.alloc(BACKUP_CRYPTO_MAGIC.length);
    lerExato(fd, magic, 0, magic.length, 0);
    if (!magic.equals(BACKUP_CRYPTO_MAGIC)) {
      throw new Error('Arquivo fora do formato criptografado do InoveJuris.');
    }
    const tamanho = Buffer.alloc(4);
    lerExato(fd, tamanho, 0, 4, magic.length);
    const headerLength = tamanho.readUInt32BE(0);
    if (!headerLength || headerLength > 1024 * 1024) {
      throw new Error('Cabecalho criptografado invalido.');
    }
    const headerBuf = Buffer.alloc(headerLength);
    lerExato(fd, headerBuf, 0, headerLength, magic.length + 4);
    const header = JSON.parse(headerBuf.toString('utf8'));
    if (!header || header.alg !== BACKUP_CRYPTO_ALG) {
      throw new Error('Algoritmo de criptografia nao suportado.');
    }
    return {
      header,
      headerBuf,
      dataOffset: magic.length + 4 + headerLength,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function ehArquivoCriptografado(arquivo) {
  try {
    const fd = fs.openSync(arquivo, 'r');
    try {
      const magic = Buffer.alloc(BACKUP_CRYPTO_MAGIC.length);
      const n = fs.readSync(fd, magic, 0, magic.length, 0);
      return n === magic.length && magic.equals(BACKUP_CRYPTO_MAGIC);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * Criptografa `origem` para `destino` no formato:
 *   "IJBKP1\n" + uint32(headerLen) + header JSON + ciphertext + tag GCM(16)
 * O header JSON entra como AAD, entao qualquer alteracao nele invalida o GCM.
 */
async function criptografarArquivo(origem, destino, opcoes = {}) {
  const keyring = opcoes.keyring || carregarChavesCripto();
  const keyId = String(opcoes.keyId || keyring.activeKeyId);
  const master = chaveDoChaveiro(keyring, keyId);

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const fileKey = derivarChaveArquivo(master, salt, keyId);
  const plaintextSize = fs.statSync(origem).size;
  const plaintextSha256 = opcoes.plaintextSha256 || (await sha256Arquivo(origem));

  const header = {
    v: BACKUP_CRYPTO_VERSION,
    alg: BACKUP_CRYPTO_ALG,
    key_id: keyId,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    name: opcoes.name || path.basename(origem),
    size: plaintextSize,
    sha256: plaintextSha256,
    created_at: new Date().toISOString(),
  };
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(headerBuf.length, 0);

  const destinoTmp = `${destino}.partial`;
  try {
    const output = fs.createWriteStream(destinoTmp);
    output.write(Buffer.concat([BACKUP_CRYPTO_MAGIC, lengthBuf, headerBuf]));
    await pipeline(
      fs.createReadStream(origem),
      new CriptografiaTransform(fileKey, iv, headerBuf),
      output
    );
    try {
      fs.unlinkSync(destino);
    } catch {
      // destino ainda nao existe
    }
    fs.renameSync(destinoTmp, destino);
  } catch (error) {
    try {
      fs.unlinkSync(destinoTmp);
    } catch {
      // ignora
    }
    throw error;
  }

  return {
    ...header,
    header: headerBuf,
    size: fs.statSync(destino).size,
    sha256: await sha256Arquivo(destino),
    plaintext_size: plaintextSize,
    plaintext_sha256: plaintextSha256,
  };
}

/**
 * Descriptografa e confere o SHA-256 do conteudo original. Se o GCM falhar
 * (arquivo alterado) ou o hash divergir, apaga o destino e lanca erro.
 */
async function descriptografarArquivo(origem, destino, opcoes = {}) {
  const keyring = opcoes.keyring || carregarChavesCripto();
  const { header, headerBuf, dataOffset } = lerCabecalhoCripto(origem);
  const master = chaveDoChaveiro(keyring, header.key_id);
  const salt = Buffer.from(String(header.salt || ''), 'base64');
  const iv = Buffer.from(String(header.iv || ''), 'base64');
  if (salt.length !== 16 || iv.length !== 12) {
    throw new Error('Cabecalho criptografado invalido (salt/IV).');
  }
  const fileKey = derivarChaveArquivo(master, salt, header.key_id);

  const destinoTmp = `${destino}.partial`;
  try {
    await pipeline(
      fs.createReadStream(origem, { start: dataOffset }),
      new DescriptografiaTransform(fileKey, iv, headerBuf),
      fs.createWriteStream(destinoTmp)
    );
    const sha256 = await sha256Arquivo(destinoTmp);
    if (header.sha256 && String(header.sha256).toLowerCase() !== sha256.toLowerCase()) {
      throw new Error('Hash do conteudo descriptografado nao confere.');
    }
    try {
      fs.unlinkSync(destino);
    } catch {
      // destino ainda nao existe
    }
    fs.renameSync(destinoTmp, destino);
    return { ...header, plaintext_size: fs.statSync(destino).size, plaintext_sha256: sha256 };
  } catch (error) {
    try {
      fs.unlinkSync(destinoTmp);
    } catch {
      // ignora
    }
    throw error;
  }
}

/**
 * Verifica um arquivo criptografado: hash do ciphertext + GCM/hash do
 * plaintext + validacao do formato interno (pg_restore -l, ZIP, SQL, JSON).
 * O plaintext so existe num diretorio temporario durante a verificacao.
 */
async function verificarIntegridadeCripto(arquivo, tipo, keyring) {
  const checks = [];
  const exists = fs.existsSync(arquivo);
  const size = exists ? fs.statSync(arquivo).size : 0;
  checks.push({ check: 'exists', ok: exists });
  checks.push({ check: 'size', ok: size > 0, bytes: size });
  if (!exists || size <= 0) {
    return { ok: false, size, checks };
  }

  const sha256 = await sha256Arquivo(arquivo);
  checks.push({ check: 'sha256_ciphertext', ok: Boolean(sha256), sha256 });

  let header = null;
  let tempDir = null;
  try {
    const lido = lerCabecalhoCripto(arquivo);
    header = lido.header;
    checks.push({
      check: 'encryption_header',
      ok: true,
      detail: `${header.alg}/${header.key_id}`,
    });

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inovejuris-verify-'));
    const plain = path.join(tempDir, path.basename(arquivo).replace(/\.enc$/i, ''));
    const info = await descriptografarArquivo(arquivo, plain, { keyring });
    const interno = await verificarIntegridadeArquivo(plain, tipo);
    checks.push({
      check: 'decrypt',
      ok: true,
      detail: `plaintext_sha256=${info.plaintext_sha256}`,
    });
    checks.push(...interno.checks);
    return {
      ok: checks.every((check) => check.ok),
      size,
      sha256,
      plaintext_size: info.plaintext_size,
      plaintext_sha256: info.plaintext_sha256,
      encryption: {
        algorithm: header.alg,
        key_id: header.key_id,
        iv: header.iv,
        salt: header.salt,
        version: header.v,
      },
      checks,
    };
  } catch (error) {
    checks.push({ check: 'decrypt', ok: false, detail: error.message });
    return { ok: false, size, sha256, header, checks };
  } finally {
    if (tempDir) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // ignora
      }
    }
  }
}

const DEFAULT_BACKUP_OPTIONS = {
  mode: 'completo',
  include_storage: true,
  upload_drive: true,
  verify_integrity: true,
  email_on_failure: true,
  retry_failures: true,
  retry_limit: 3,
  retention: 'gfs',
  retention_days: 30,
  alert_email: '',
};

const GFS_KEEP_DAILY = 7;
const GFS_KEEP_WEEKLY = 4;
const GFS_KEEP_MONTHLY = 12;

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
// pg_dump funciona melhor na conexao direta (porta 5432). O pooler fica como
// ultimo fallback para nao quebrar instalacoes antigas.
const dbUrl =
  process.env.DATABASE_URL ||
  process.env.DIRECT_URL ||
  process.env.SUPABASE_DB_URL ||
  process.env.DB_URL_POOLER;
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
  console.error(
    'ERRO: defina DATABASE_URL/DIRECT_URL (recomendado) ou DB_URL_POOLER para o pg_dump.'
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let tarefasAtivas = [];
let agendando = false;
let backupEmAndamento = false;
let assinaturaAgendamentos = '';
let filaBackups = [];
let processandoFila = false;
const agendamentosNaFila = new Set();
let recuperandoAgendamentos = false;
const tentativasRecuperacao = new Set();
let sincronizandoDrive = false;

function pastaBackup() {
  return process.platform === 'win32'
    ? 'C:\\Backups'
    : path.join(process.cwd(), 'backups');
}

/**
 * Impede duas instancias do agente na mesma maquina (atalho manual + tarefa de
 * logon, por exemplo). Sem isso, dois processos poderiam executar o mesmo
 * backup e disputar a fila. Usa um arquivo de lock com o PID.
 */
function garantirInstanciaUnica() {
  const pasta = pastaBackup();
  fs.mkdirSync(pasta, { recursive: true });
  const lockPath = path.join(pasta, 'agent.lock');

  try {
    const atual = Number(String(fs.readFileSync(lockPath, 'utf8')).trim());
    if (atual && atual !== process.pid) {
      try {
        process.kill(atual, 0);
        console.error(
          `Ja existe um agente rodando (PID ${atual}). Encerrando esta instancia.`
        );
        process.exit(0);
      } catch {
        // PID antigo nao existe mais: assume o lock.
      }
    }
  } catch {
    // sem lock anterior
  }

  fs.writeFileSync(lockPath, String(process.pid));

  const limpar = () => {
    try {
      const atual = String(fs.readFileSync(lockPath, 'utf8')).trim();
      if (atual === String(process.pid)) fs.unlinkSync(lockPath);
    } catch {
      // ja removido
    }
  };

  process.on('exit', limpar);
  process.on('SIGINT', () => {
    limpar();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    limpar();
    process.exit(0);
  });
}

/**
 * No Windows o pg_dump normalmente nao esta no PATH. Procura nas pastas
 * padrao do PostgreSQL antes de desistir; em outros SOs usa o PATH.
 */
function resolverPgDump() {
  if (process.platform !== 'win32') return 'pg_dump';

  const candidatos = [
    'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
  ];

  for (const caminho of candidatos) {
    try {
      if (fs.existsSync(caminho)) return caminho;
    } catch {
      // segue para o proximo
    }
  }
  return 'pg_dump';
}

function normalizarAmbiente(value) {
  if (value === 'test') return 'test';
  if (value === 'production') return 'production';
  return defaultEnvironment;
}

function lerValorConfiguracao(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? value : {};
}

function booleano(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizarOpcoesBackup(value) {
  const input = value && typeof value === 'object' ? value : {};
  const mode = ['completo', 'banco', 'storage'].includes(input.mode)
    ? input.mode
    : DEFAULT_BACKUP_OPTIONS.mode;
  const retention = ['gfs', '30d', '90d', '365d'].includes(input.retention)
    ? input.retention
    : DEFAULT_BACKUP_OPTIONS.retention;
  const retryLimit = Number(input.retry_limit);
  const retentionDays = Number(input.retention_days);

  return {
    mode,
    include_storage:
      mode === 'banco'
        ? false
        : booleano(input.include_storage, DEFAULT_BACKUP_OPTIONS.include_storage),
    upload_drive: booleano(
      input.upload_drive,
      DEFAULT_BACKUP_OPTIONS.upload_drive
    ),
    verify_integrity: true,
    email_on_failure: booleano(
      input.email_on_failure,
      DEFAULT_BACKUP_OPTIONS.email_on_failure
    ),
    retry_failures: booleano(
      input.retry_failures,
      DEFAULT_BACKUP_OPTIONS.retry_failures
    ),
    retry_limit: Number.isFinite(retryLimit)
      ? Math.min(10, Math.max(1, Math.trunc(retryLimit)))
      : DEFAULT_BACKUP_OPTIONS.retry_limit,
    retention,
    retention_days: Number.isFinite(retentionDays)
      ? Math.min(3650, Math.max(1, Math.trunc(retentionDays)))
      : DEFAULT_BACKUP_OPTIONS.retention_days,
    alert_email:
      typeof input.alert_email === 'string' ? input.alert_email.trim() : '',
    // null = chave ausente (regras legadas continuam valendo); false = agenda
    // pausada pelo interruptor mestre.
    schedule_enabled:
      typeof input.schedule_enabled === 'boolean' ? input.schedule_enabled : null,
    schedule_enabled_configured: booleano(
      input.schedule_enabled_configured,
      false
    ),
  };
}

function diasRetencaoOpcoes(opcoes) {
  if (opcoes.retention === '30d') return 30;
  if (opcoes.retention === '90d') return 90;
  if (opcoes.retention === '365d') return 365;
  return 0;
}

async function lerPreferenciasBackup(environment, organizationId) {
  // Escopo exato: nunca herda preferência de outro escritório/global.
  const escopos = [organizationId || null];
  for (const org of escopos) {
    let query = supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'backup_preferences')
      .eq('environment', environment);
    query = org
      ? query.eq('organization_id', org)
      : query.is('organization_id', null);

    const { data, error } = await query.limit(1);
    if (!error && data && data[0] && data[0].value) {
      return normalizarOpcoesBackup({
        ...lerValorConfiguracao(data[0].value),
        schedule_enabled_configured: true,
      });
    }
  }

  // Compatibilidade com a configuracao antiga (backup_config).
  const legado = await lerConfigBackup(environment, organizationId);
  const destinos = Array.isArray(legado.destinations)
    ? legado.destinations
    : ['local'];
  return normalizarOpcoesBackup({
    mode:
      legado.includeData === false && legado.includeStructure === false
        ? 'storage'
        : 'completo',
    include_storage:
      String(process.env.BACKUP_INCLUDE_STORAGE || 'true').toLowerCase() !==
      'false',
    upload_drive: destinos.includes('google_drive'),
    email_on_failure: Boolean(legado.sendEmail),
    retry_failures: true,
    retry_limit: 3,
    retention: Number(legado.retentionDays) > 0 ? '30d' : 'gfs',
    retention_days: Number(legado.retentionDays) || 30,
  });
}

function atraso(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Progresso para backups agendados (sem backup_request). Grava em
 * backup_status para a UI mostrar a barra mesmo sem pedido manual.
 */
function criarProgressoAgendado(escopos) {
  let ultimo = 0;
  return (progresso) => {
    const agora = Date.now();
    if (agora - ultimo < 3000) return;
    ultimo = agora;
    for (const escopo of escopos || []) {
      void supabase.from('system_settings').upsert(
        {
          key: 'backup_status',
          value: {
            last_backup_date: new Date().toISOString(),
            status: 'RUNNING',
            progress: {
              ...progresso,
              updated_at: new Date().toISOString(),
            },
          },
          environment: escopo.environment,
          organization_id: escopo.organizationId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key,environment,organization_id' }
      );
    }
  };
}

function formatarBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
  let valor = n;
  let indice = 0;
  while (valor >= 1024 && indice < unidades.length - 1) {
    valor /= 1024;
    indice += 1;
  }
  return `${valor.toFixed(valor >= 10 || indice === 0 ? 0 : 1)} ${unidades[indice]}`;
}

function md5Arquivo(arquivo) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(arquivo);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function carimboDeNomeBackup(nome) {
  const match = String(nome || '').match(
    /^backup-(\d{2}-\d{2}-\d{4}-\d{2}-\d{2})-/
  );
  return match ? match[1] : null;
}

function dataDoCarimbo(carimbo) {
  const match = String(carimbo || '').match(
    /^(\d{2})-(\d{2})-(\d{4})-(\d{2})-(\d{2})$/
  );
  if (!match) return null;
  const [, dia, mes, ano, hora, minuto] = match;
  const data = new Date(`${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`);
  return Number.isNaN(data.getTime()) ? null : data;
}

function chaveSemana(data) {
  const d = new Date(
    Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate())
  );
  const diaSemana = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - diaSemana);
  const inicioAno = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const semana = Math.ceil(((d - inicioAno) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(semana).padStart(2, '0')}`;
}

function chaveMes(data) {
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}`;
}

function infoCopiaLocal(pasta, arquivos) {
  const lista = Array.isArray(arquivos) ? arquivos.filter(Boolean) : [];
  const principal =
    lista.find((arquivo) => /completo\.(dump|sql)(\.enc)?$/.test(arquivo)) || lista[0];
  let freeBytes = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const stats = fs.statfsSync(pasta);
      freeBytes = Number(stats.bavail) * Number(stats.bsize);
    }
  } catch {
    freeBytes = null;
  }
  return {
    folder: pasta,
    file: principal ? path.basename(principal) : null,
    size: principal ? fs.statSync(principal).size : null,
    free_bytes: freeBytes,
    updated_at: new Date().toISOString(),
  };
}

function ultimoBackupLocal() {
  try {
    const pasta = pastaBackup();
    if (!fs.existsSync(pasta)) return null;
    const candidatos = fs
      .readdirSync(pasta)
      .filter((nome) => /^backup-.*-completo\.(dump|sql)(\.enc)?$/.test(nome))
      .map((nome) => {
        const caminho = path.join(pasta, nome);
        return { nome, caminho, mtime: fs.statSync(caminho).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    if (!candidatos[0]) return null;
    return infoCopiaLocal(pasta, [candidatos[0].caminho]);
  } catch {
    return null;
  }
}

async function lerConfigSmtp(environment, organizationId) {
  const escopos = organizationId ? [organizationId, null] : [null];
  for (const org of escopos) {
    let query = supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'smtp_config')
      .eq('environment', environment);
    query = org
      ? query.eq('organization_id', org)
      : query.is('organization_id', null);
    const { data, error } = await query.limit(1);
    if (!error && data && data[0] && data[0].value) {
      const config = lerValorConfiguracao(data[0].value);
      if (config && config.host) return config;
    }
  }
  return null;
}

function normalizarHora(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? match[0] : null;
}

function normalizarDiasRegra(value) {
  if (!Array.isArray(value)) return [];
  const dias = new Set();
  for (const item of value) {
    const dia = Number(item);
    if (!Number.isFinite(dia)) continue;
    dias.add(((Math.trunc(dia) % 7) + 7) % 7);
  }
  return [...dias].sort((a, b) => a - b);
}

function listaCron(token, min, max) {
  if (!token || token === '*') return null;
  const out = new Set();
  for (const parte of token.split(',')) {
    const valor = parte.trim();
    if (!valor) continue;
    const passo = valor.match(/^(\d+)-(\d+)\/(\d+)$/);
    if (passo) {
      const inicio = Number(passo[1]);
      const fim = Number(passo[2]);
      const salto = Number(passo[3]);
      if (salto <= 0) return null;
      for (let n = inicio; n <= fim; n += salto) {
        if (n < min || n > max) return null;
        out.add(n);
      }
      continue;
    }
    const faixa = valor.match(/^(\d+)-(\d+)$/);
    if (faixa) {
      const inicio = Number(faixa[1]);
      const fim = Number(faixa[2]);
      if (inicio > fim) return null;
      for (let n = inicio; n <= fim; n += 1) {
        if (n < min || n > max) return null;
        out.add(n);
      }
      continue;
    }
    const n = Number(valor);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    out.add(n);
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

/** Le o cron simples gravado pelo editor antigo (minuto hora * * dias). */
function parseCronSimples(expressao) {
  const partes = String(expressao || '').trim().split(/\s+/);
  if (partes.length < 5) return null;
  const [minutoToken, horaToken, domToken, mesToken, dowToken] = partes;
  if (domToken !== '*' || mesToken !== '*') return null;
  const minutos = listaCron(minutoToken, 0, 59);
  const horas = listaCron(horaToken, 0, 23);
  if (!minutos || !horas) return null;

  let dias = [0, 1, 2, 3, 4, 5, 6];
  if (dowToken !== '*') {
    const lidos = listaCron(dowToken, 0, 7);
    if (!lidos) return null;
    dias = [...new Set(lidos.map((dia) => (dia === 7 ? 0 : dia)))].sort(
      (a, b) => a - b
    );
  }

  const horarios = [];
  for (const hora of horas) {
    for (const minuto of minutos) horarios.push({ hora, minuto });
  }
  return { horarios, dias };
}

/**
 * Le todas as regras de backup. Nao usa maybeSingle(): a tabela tem uma linha
 * por (key, environment, organization_id), entao podem existir varias.
 *
 * Cada regra agora tem `enabled` e `mode`. O interruptor mestre
 * (`backup_preferences.schedule_enabled`) so bloqueia quando a chave existe:
 * instalacoes antigas sem a chave continuam rodando as regras legadas.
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
  const cachePreferencias = new Map();
  const preferenciasDoEscopo = async (environment, organizationId) => {
    const chave = `${environment}|${organizationId || 'global'}`;
    if (!cachePreferencias.has(chave)) {
      cachePreferencias.set(
        chave,
        await lerPreferenciasBackup(environment, organizationId)
      );
    }
    return cachePreferencias.get(chave);
  };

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

    const preferencias = await preferenciasDoEscopo(environment, organizationId);
    const agendaPausada =
      preferencias.schedule_enabled_configured === true &&
      preferencias.schedule_enabled === false;
    if (agendaPausada) {
      console.log(
        `Agenda pausada pelo interruptor mestre (${environment}/${organizationId || 'global'}).`
      );
      continue;
    }

    for (let index = 0; index < schedules.length; index += 1) {
      const schedule = schedules[index];
      if (!schedule) continue;

      const enabled =
        schedule.enabled !== false && String(schedule.enabled) !== 'false';
      if (!enabled) continue;

      const timeInformado = normalizarHora(schedule.time);
      let dias = normalizarDiasRegra(schedule.days);
      const cronInformado =
        typeof schedule.cron === 'string' ? schedule.cron.trim() : '';
      const parsed =
        cronInformado && (!timeInformado || dias.length === 0)
          ? parseCronSimples(cronInformado)
          : null;

      if (!timeInformado && !parsed) {
        console.error(
          `Regra de backup ignorada (sem horario valido): ${JSON.stringify(schedule)}`
        );
        continue;
      }
      if (dias.length === 0) dias = parsed?.dias?.length ? parsed.dias : [0, 1, 2, 3, 4, 5, 6];

      const mode = ['padrao', 'completo', 'banco', 'storage'].includes(
        schedule.mode
      )
        ? schedule.mode
        : 'padrao';
      const horarios = !timeInformado && parsed
        ? parsed.horarios
        : [
            {
              hora: Number(String(timeInformado).slice(0, 2)),
              minuto: Number(String(timeInformado).slice(3, 5)),
            },
          ];

      for (const horario of horarios) {
        const { hora, minuto } = horario;
        if (!Number.isFinite(hora) || !Number.isFinite(minuto)) continue;
        const time = `${String(hora).padStart(2, '0')}:${String(minuto).padStart(
          2,
          '0'
        )}`;
        const dow = dias.length === 7 ? '*' : dias.join(',');
        const cronExpression = `${String(minuto).padStart(2, '0')} ${String(
          hora
        ).padStart(2, '0')} * * ${dow}`;
        if (!cron.validate(cronExpression)) {
          console.error(`Expressao cron invalida: ${cronExpression}`);
          continue;
        }
        regras.push({
          id: String(schedule.id ?? `${cronExpression}-${index}`),
          name:
            typeof schedule.name === 'string' && schedule.name.trim()
              ? schedule.name.trim().slice(0, 40)
              : `Backup ${time}`,
          environment,
          organizationId,
          cronExpression,
          mode,
          time,
          days: dias,
        });
      }
    }
  }

  return regras;
}

function partesBrasilia(data = new Date()) {
  const local = new Date(
    data.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  );
  const pad = (n) => String(n).padStart(2, '0');
  return {
    ano: local.getFullYear(),
    mes: pad(local.getMonth() + 1),
    dia: pad(local.getDate()),
    hora: pad(local.getHours()),
    minuto: pad(local.getMinutes()),
  };
}

function existeBackupLocalDoCarimbo(carimbo) {
  try {
    const pasta = pastaBackup();
    if (!fs.existsSync(pasta)) return false;
    return fs
      .readdirSync(pasta)
      .some((nome) => nome.startsWith(`backup-${carimbo}-`));
  } catch {
    return false;
  }
}

/**
 * Dispara um backup agendado (usado pelo cron e pela recuperacao de horarios
 * perdidos). Cria backup_request para a UI acompanhar; se ja houver pedido
 * manual/rodando, cai para a fila interna. O backup local e gerado antes de
 * qualquer tentativa de upload ao Drive, entao a falta de login/conexao com
 * o Google nunca impede a copia local.
 */
async function dispararBackupAgendado(escopos, mode, metaExtra = {}) {
  const principal = escopos[0] || {
    environment: defaultEnvironment,
    organizationId: null,
  };
  const nomes = escopos.map((escopo) => escopo.name).join(', ');
  const opcoes = await lerPreferenciasBackup(
    principal.environment,
    principal.organizationId
  );
  const opcoesRegra = { ...opcoes };
  if (mode !== 'padrao') opcoesRegra.mode = mode;
  if (opcoesRegra.mode === 'banco') {
    opcoesRegra.include_storage = false;
  } else if (opcoesRegra.mode === 'storage') {
    opcoesRegra.include_storage = true;
  }

  const meta = {
    schedule_id: principal.id || null,
    schedule_name: nomes,
    scheduled_for: metaExtra.scheduled_for || new Date().toISOString(),
    schedule_mode: mode,
    recuperado: Boolean(metaExtra.recuperado),
  };

  const pedido = await criarSolicitacaoAgendada(escopos, opcoesRegra, meta);
  if (pedido.created) {
    void processarSolicitacaoBackup();
    return;
  }

  if (pedido.reason === 'busy') {
    console.log(
      `Backup agendado em fila (request ${pedido.status} existente): ${nomes}`
    );
  }
  return enfileirarBackup(
    escopos,
    opcoesRegra,
    criarProgressoAgendado(escopos),
    'auto',
    meta
  );
}

/**
 * Recupera horarios de hoje que nao executaram porque o agente estava
 * desligado/suspenso (cron nao dispara horario perdido). So olha o dia
 * corrente, com tolerancia de 3 minutos para deixar o cron normal disparar
 * primeiro, e so quando nao existe arquivo local daquele carimbo.
 */
async function recuperarAgendamentosPerdidos(regras) {
  if (recuperandoAgendamentos || !Array.isArray(regras) || regras.length === 0) {
    return;
  }
  recuperandoAgendamentos = true;
  try {
    const agora = new Date();
    const partes = partesBrasilia(agora);
    const dowHoje = new Date(
      Date.UTC(partes.ano, Number(partes.mes) - 1, Number(partes.dia))
    ).getUTCDay();

    const porChave = new Map();
    for (const regra of regras) {
      const chave = `${regra.cronExpression}|${regra.mode}`;
      const atual = porChave.get(chave) || [];
      atual.push(regra);
      porChave.set(chave, atual);
    }

    for (const [chave, escopos] of porChave.entries()) {
      const [cronExpression, mode] = chave.split('|');
      const principal = escopos[0];
      if (!principal || !principal.time) continue;
      if (Array.isArray(principal.days) && !principal.days.includes(dowHoje)) {
        continue;
      }
      const agendado = new Date(
        `${partes.ano}-${partes.mes}-${partes.dia}T${principal.time}:00-03:00`
      );
      if (Number.isNaN(agendado.getTime())) continue;
      if (agora.getTime() - agendado.getTime() < 3 * 60 * 1000) continue;

      const carimbo = carimboBrasilia(agendado);
      const chaveTentativa = `${carimbo}|${cronExpression}|${mode}`;
      if (tentativasRecuperacao.has(chaveTentativa)) continue;
      tentativasRecuperacao.add(chaveTentativa);

      if (existeBackupLocalDoCarimbo(carimbo)) continue;

      console.log(
        `[recuperacao] Horario ${principal.time} de hoje (${carimbo}) nao executou; recuperando agora (backup local primeiro, Drive depois).`
      );
      await dispararBackupAgendado(escopos, mode, {
        scheduled_for: agendado.toISOString(),
        recuperado: true,
      });
    }
  } catch (error) {
    console.error('ERRO ao recuperar agendamentos perdidos:', error.message);
  } finally {
    recuperandoAgendamentos = false;
  }
}

/**
 * Rele as regras a cada minuto. O mesmo pg_dump cobre todas as empresas, entao
 * as regras com o mesmo cron e modo sao agrupadas para nao rodar em duplicidade.
 */
async function agendarBackups() {
  if (agendando) return;
  agendando = true;

  console.log('--- Verificando agendamentos no Supabase ---');

  try {
    const regras = await lerRegras();
    if (regras === null) return;

    // Recupera horarios de hoje perdidos (agente desligado/suspenso no
    // disparo). Nao bloqueia o reagendamento das tarefas.
    void recuperarAgendamentosPerdidos(regras);

    // So reage quando o conjunto de regras muda. Recriar as tarefas a cada
    // minuto poderia perder o disparo se o horario coincidisse com a recarga.
    const assinatura = JSON.stringify(
      regras
        .map(
          (r) =>
            `${r.cronExpression}|${r.mode}|${r.environment}|${
              r.organizationId || 'global'
            }|${r.id}`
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

    const porChave = new Map();
    for (const regra of regras) {
      const chave = `${regra.cronExpression}|${regra.mode}`;
      const atual = porChave.get(chave) || [];
      atual.push(regra);
      porChave.set(chave, atual);
    }

    for (const [chave, escopos] of porChave.entries()) {
      const [cronExpression, mode] = chave.split('|');
      const tarefa = cron.schedule(
        cronExpression,
        () => {
          const agora = new Date().toLocaleString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
          });
          console.log(
            `[${agora}] Disparando backup agendado (${cronExpression} · ${mode})...`
          );
          // Publica como backup_request (pending) para a Visão Geral mostrar
          // o mesmo progresso do backup manual. O poller pega na hora.
          void dispararBackupAgendado(escopos, mode).catch((erro) =>
            console.error('ERRO ao iniciar backup agendado:', erro.message)
          );
        },
        { timezone: 'America/Sao_Paulo' }
      );

      tarefasAtivas.push(tarefa);
      console.log(
        `Backup agendado: ${cronExpression} · ${mode} (${escopos.length} empresa(s)/ambiente(s))`
      );
    }
  } catch (error) {
    console.error('ERRO CRITICO ao agendar backups:', error);
  } finally {
    agendando = false;
  }
}

// ---------------------------------------------------------------------------
// Google Drive via broker do servidor (OAuth por escritório).
//
// O agente NÃO lê mais system_settings/backup_google_drive, não conhece
// refresh/access token da conta Google e não apaga/move nada no Drive.
// Ele pede ao servidor (POST /api/backup/google/agent, autenticado com a
// mesma SUPABASE_SERVICE_ROLE_KEY do .env.local) sessões de upload
// resumível por arquivo; o servidor resolve GOOGLE_TENANT_BACKUP no escopo
// exato environment+organization_id, garante InoveJuris/Backups na conta
// do escritório (ou legado só nas organizações do Al) e devolve só as
// URLs-capability. Bytes vão direto do agente ao Google.
// ---------------------------------------------------------------------------

const GOOGLE_FOLDER_PATH = 'InoveJuris/Backups';
const GOOGLE_RETENTION_DAYS_DEFAULT = 30;
const INOVEJURIS_APP_URL = String(
  process.env.INOVEJURIS_APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://www.inovejuris.com.br'
).replace(/\/+$/, '');

async function chamarBrokerDrive(corpo) {
  if (typeof fetch !== 'function') {
    throw new Error('Node sem fetch global; use Node 18+.');
  }
  const res = await fetch(`${INOVEJURIS_APP_URL}/api/backup/google/agent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${supabaseKey}`,
    },
    body: JSON.stringify(corpo),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(
      data.error || `Broker de backup do Drive recusou (HTTP ${res.status}).`
    );
  }
  return data;
}

async function enviarArquivoSessaoDrive(uploadUrl, arquivo, nome, onProgress) {
  const tamanho = fs.statSync(arquivo).size;
  let enviados = 0;
  const corpo = fs.createReadStream(arquivo);
  if (typeof onProgress === 'function') {
    corpo.on('data', (chunk) => {
      enviados += chunk.length;
      onProgress(enviados);
    });
  }
  try {
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': nome.endsWith('.json')
          ? 'application/json'
          : nome.endsWith('.zip')
            ? 'application/zip'
            : 'application/octet-stream',
        'Content-Length': String(tamanho),
      },
      body: corpo,
      duplex: 'half',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) {
      throw new Error(
        (data.error && data.error.message) ||
          `Falha no upload ao Drive (HTTP ${res.status}).`
      );
    }
    return {
      id: String(data.id),
      link: data.webViewLink,
      size: Number(data.size) || tamanho,
      md5Checksum: data.md5Checksum,
    };
  } finally {
    // Sem destruir, upload recusado/interrompido deixa o descritor aberto;
    // repetido a cada ciclo, isso terminava em EMFILE no pg_dump seguinte.
    corpo.destroy();
  }
}

async function enviarArquivosParaDrive(
  arquivos,
  environment,
  organizationId,
  opcoes = {},
  onUploadProgress
) {
  try {
    if (opcoes.upload_drive === false) {
      return {
        uploaded: false,
        skipped: true,
        error: null,
        message: 'Envio ao Google Drive desmarcado nas preferencias.',
      };
    }

    const inventario = arquivos.map((arquivo) => ({
      name: path.basename(arquivo),
      size: fs.statSync(arquivo).size,
    }));
    if (inventario.some((item) => !item.size)) {
      return { uploaded: false, error: 'Arquivo de backup vazio nao enviado ao Drive.' };
    }

    const broker = await chamarBrokerDrive({
      action: 'sessions',
      environment,
      organizationId: organizationId || null,
      files: inventario,
    });
    const sessaoPorNome = new Map(
      (broker.sessions || []).map((sessao) => [sessao.name, sessao.uploadUrl])
    );

    const enviados = [];
    const totalBytes = inventario.reduce((soma, item) => soma + item.size, 0);
    let bytesConcluidos = 0;
    for (const arquivo of arquivos) {
      const nome = path.basename(arquivo);
      const tamanho = fs.statSync(arquivo).size;
      const uploadUrl = sessaoPorNome.get(nome);
      if (!uploadUrl) throw new Error(`Servidor nao emitiu sessao para ${nome}.`);
      const md5Local = await md5Arquivo(arquivo);
      const enviado = await enviarArquivoSessaoDrive(
        uploadUrl,
        arquivo,
        nome,
        (parcial) => {
          if (typeof onUploadProgress === 'function') {
            onUploadProgress(bytesConcluidos + parcial, totalBytes);
          }
        }
      );
      bytesConcluidos += tamanho;
      if (typeof onUploadProgress === 'function') {
        onUploadProgress(bytesConcluidos, totalBytes);
      }
      const md5Drive = String(enviado.md5Checksum || '').toLowerCase();
      enviados.push({
        name: nome,
        id: enviado.id,
        link: enviado.link,
        size: tamanho,
        md5_local: md5Local,
        md5_drive: md5Drive || null,
        md5_verified: md5Drive ? md5Drive === md5Local.toLowerCase() : null,
      });
    }

    const md5Falhas = enviados.filter((item) => item.md5_verified === false);
    const md5Verificados = enviados.filter((item) => item.md5_verified === true);

    let deleted = 0;
    let retention = null;
    try {
      const dias =
        diasRetencaoOpcoes(opcoes) ||
        (await lerRetencaoDias(environment, organizationId));
      retention = await chamarBrokerDrive({
        action: 'retention',
        environment,
        organizationId: organizationId || null,
        mode: opcoes.retention === 'gfs' ? 'gfs' : 'days',
        retentionDays: dias || 30,
      });
      deleted = retention.deleted || 0;
    } catch (cleanupError) {
      console.error('Aviso: limpeza do Drive falhou:', cleanupError.message);
      retention = { deleted: 0, errors: [cleanupError.message] };
    }

    const principal =
      enviados.find((item) => /completo\.(dump|sql)(\.enc)?$/.test(item.name)) ||
      enviados[0];
    console.log(
      `Backup enviado ao Google Drive: ${enviados.length} arquivo(s) em ${broker.folder || GOOGLE_FOLDER_PATH}` +
        `${principal ? ` (${principal.link || principal.id})` : ''}` +
        ` (${deleted} antigo(s) removido(s)).` +
        ` MD5 conferido: ${md5Verificados.length}/${enviados.length}.`
    );

    return {
      uploaded: true,
      route: broker.route,
      files: enviados,
      file_id: principal ? principal.id : undefined,
      link: principal ? principal.link : undefined,
      deleted,
      folder_id: broker.folderId,
      retention,
      md5_checked: md5Verificados.length,
      md5_failed: md5Falhas.length,
      md5_verified: md5Falhas.length === 0,
      md5_warnings: md5Falhas.map(
        (item) => `${item.name}: MD5 local ${item.md5_local} != Drive ${item.md5_drive}`
      ),
    };
  } catch (error) {
    console.error('ERRO ao enviar backup ao Google Drive:', error.message);
    return { uploaded: false, error: error.message };
  }
}

async function gravarResumoSyncDrive(environment, organizationId, resumo) {
  try {
    await supabase.from('system_settings').upsert(
      {
        key: 'backup_drive_sync',
        value: resumo,
        environment,
        organization_id: organizationId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key,environment,organization_id' }
    );
  } catch (error) {
    console.error('Aviso: resumo de sincronizacao nao gravado:', error.message);
  }
}

const REGEX_ARTEFATO_BACKUP_ENC =
  /^backup-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-(completo\.(dump|sql)|globais\.sql|storage\.zip)\.enc$/;
const REGEX_ARTEFATO_BACKUP_TEXTO_PURO =
  /^backup-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-(completo\.(dump|sql)|globais\.sql|storage\.zip)$/;
const REGEX_ARTEFATO_BACKUP_PARCIAL =
  /^backup-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-(completo\.(dump|sql)|globais\.sql|storage\.zip|manifesto\.json)(\.enc)?\.partial$/;

/**
 * Um conjunto só existe para a reconciliação se estiver completo e íntegro
 * no disco: manifesto presente e legível, `expected_files` batendo quando
 * informado, todo artefato listado no manifesto presente com o tamanho
 * gravado, storage sem ser placeholder vazio criptografado e nenhum
 * `.partial`/texto puro/artefato solto do mesmo carimbo. Arquivo órfão ou
 * conjunto divergente nunca ganha escopo "default": entra em divergentes
 * com o motivo e não sobe para o Drive.
 */
function validarConjuntoBackupLocal(pasta, carimbo, nomesDoConjunto) {
  const nomeManifesto = `backup-${carimbo}-manifesto.json`;
  const nomes = Array.isArray(nomesDoConjunto) ? nomesDoConjunto : [];
  const divergencias = [];
  const resultado = (ok, manifesto, escopo, nomesValidos) => ({
    ok,
    carimbo,
    nomeManifesto,
    manifesto: manifesto || null,
    escopo: escopo || null,
    nomes: nomesValidos || [],
    divergencias,
  });

  const parciais = nomes.filter((nome) => nome.endsWith('.partial'));
  if (parciais.length) {
    divergencias.push({ motivo: 'arquivo_parcial_presente', arquivos: parciais });
  }
  const textosPuros = nomes.filter((nome) =>
    REGEX_ARTEFATO_BACKUP_TEXTO_PURO.test(nome)
  );
  if (textosPuros.length) {
    divergencias.push({
      motivo: 'artefato_texto_puro_presente',
      arquivos: textosPuros,
    });
  }

  if (!nomes.includes(nomeManifesto)) {
    divergencias.push({ motivo: 'manifesto_ausente' });
    return resultado(false, null, null, []);
  }

  let manifesto;
  try {
    const caminhoManifesto = path.join(pasta, nomeManifesto);
    if (!fs.statSync(caminhoManifesto).size) {
      divergencias.push({ name: nomeManifesto, motivo: 'arquivo_vazio_nao_enviado' });
      return resultado(false, null, null, []);
    }
    manifesto = JSON.parse(fs.readFileSync(caminhoManifesto, 'utf8'));
  } catch (error) {
    divergencias.push({
      name: nomeManifesto,
      motivo: 'manifesto_ilegivel',
      detalhe: error.message,
    });
    return resultado(false, null, null, []);
  }
  if (!manifesto || typeof manifesto !== 'object' || Array.isArray(manifesto)) {
    divergencias.push({ name: nomeManifesto, motivo: 'manifesto_ilegivel' });
    return resultado(false, null, null, []);
  }

  if (
    (manifesto.environment !== 'production' && manifesto.environment !== 'test') ||
    (manifesto.organization_id !== null &&
      manifesto.organization_id !== undefined &&
      typeof manifesto.organization_id !== 'string')
  ) {
    divergencias.push({
      name: nomeManifesto,
      motivo: 'escopo_invalido_no_manifesto',
      environment: manifesto.environment || null,
    });
  }

  const listados = Array.isArray(manifesto.files) ? manifesto.files : null;
  if (!listados || !listados.length) {
    divergencias.push({ name: nomeManifesto, motivo: 'manifesto_sem_artefatos' });
  }

  const nomesListados = [];
  for (const item of listados || []) {
    const nome = item && typeof item.name === 'string' ? item.name : '';
    if (
      !REGEX_ARTEFATO_BACKUP_ENC.test(nome) ||
      carimboDeNomeBackup(nome) !== carimbo ||
      nomesListados.includes(nome)
    ) {
      divergencias.push({
        name: nome || nomeManifesto,
        motivo: 'artefato_invalido_no_manifesto',
      });
      continue;
    }
    nomesListados.push(nome);

    let tamanhoLocal = null;
    try {
      tamanhoLocal = fs.statSync(path.join(pasta, nome)).size;
    } catch {
      divergencias.push({ name: nome, motivo: 'artefato_ausente' });
      continue;
    }
    if (!tamanhoLocal) {
      divergencias.push({
        name: nome,
        local_size: 0,
        motivo: 'arquivo_vazio_nao_enviado',
      });
      continue;
    }
    const tamanhoManifesto = Number(item.size);
    if (!Number.isFinite(tamanhoManifesto) || tamanhoManifesto <= 0) {
      divergencias.push({
        name: nome,
        local_size: tamanhoLocal,
        motivo: 'tamanho_nao_informado_no_manifesto',
      });
    } else if (tamanhoManifesto !== tamanhoLocal) {
      divergencias.push({
        name: nome,
        local_size: tamanhoLocal,
        manifesto_size: tamanhoManifesto,
        motivo: 'tamanho_divergente_do_manifesto',
      });
    }
    if (/storage\.zip\.enc$/.test(nome)) {
      const plaintextSize = Number(item.plaintext_size);
      // Placeholder: ZIP de 0 byte criptografado vira um .enc pequeno
      // (ex.: 296 bytes) com plaintext_size 0. Storage real pequeno passa
      // pelo plaintext_size > 0 gravado no manifesto.
      if (!(tamanhoLocal > 1024 || plaintextSize > 0)) {
        divergencias.push({
          name: nome,
          local_size: tamanhoLocal,
          plaintext_size: Number.isFinite(plaintextSize) ? plaintextSize : null,
          motivo: 'storage_placeholder_vazio',
        });
      }
    }
  }

  if (manifesto.expected_files !== undefined && manifesto.expected_files !== null) {
    const expectedFiles = Number(manifesto.expected_files);
    if (!Number.isInteger(expectedFiles) || expectedFiles !== nomesListados.length + 1) {
      divergencias.push({
        name: nomeManifesto,
        expected_files: manifesto.expected_files,
        arquivos_listados: nomesListados.length + 1,
        motivo: 'expected_files_divergente',
      });
    }
  }

  const foraDoManifesto = nomes.filter(
    (nome) => REGEX_ARTEFATO_BACKUP_ENC.test(nome) && !nomesListados.includes(nome)
  );
  if (foraDoManifesto.length) {
    divergencias.push({
      motivo: 'artefato_fora_do_manifesto',
      arquivos: foraDoManifesto,
    });
  }

  if (divergencias.length) return resultado(false, manifesto, null, []);
  return resultado(
    true,
    manifesto,
    {
      environment: manifesto.environment,
      organizationId:
        typeof manifesto.organization_id === 'string' && manifesto.organization_id
          ? manifesto.organization_id
          : null,
    },
    [...nomesListados, nomeManifesto]
  );
}

/**
 * Reconciliacao local x Drive via broker: só considera conjunto completo e
 * íntegro validado pelo manifesto (ver validarConjuntoBackupLocal), agrupa
 * pelo escopo gravado nesse manifesto (nunca mistura producao/homologacao
 * nem organizacoes, nunca usa escopo default para órfão), lista a pasta
 * Backups da conta resolvida no servidor e envia só os faltantes da janela
 * de 8 dias, com conferencia de MD5. Incompleto/divergente entra em
 * divergentes com o motivo e nunca sobe.
 */
async function sincronizarBackupsLocaisDrive(origem = 'periodico') {
  if (sincronizandoDrive || backupEmAndamento) return null;
  if (typeof fetch !== 'function') return null;
  sincronizandoDrive = true;

  const pasta = pastaBackup();
  const resumo = {
    origem,
    sincronizado_em: new Date().toISOString(),
    agente: os.hostname(),
    login_drive: false,
    pasta_local: pasta,
    janela_dias: 8,
    locais: 0,
    na_janela: 0,
    conjuntos_validos: 0,
    conjuntos_divergentes: 0,
    no_drive: 0,
    enviados: [],
    divergentes: [],
    falhas: [],
    motivo: null,
  };

  try {
    if (!fs.existsSync(pasta)) {
      resumo.motivo = 'pasta_local_inexistente';
      return resumo;
    }

    const limiteData = Date.now() - resumo.janela_dias * 24 * 60 * 60 * 1000;
    // Conjuntos por carimbo, incluindo .partial e texto puro: eles não sobem,
    // mas precisam aparecer para invalidar o conjunto a que pertencem.
    const conjuntosPorCarimbo = new Map();
    let totalLocais = 0;
    for (const nome of fs.readdirSync(pasta)) {
      const carimbo = carimboDeNomeBackup(nome);
      if (!carimbo) continue;
      const ehArtefatoOuManifesto =
        REGEX_ARTEFATO_BACKUP_ENC.test(nome) || nome.endsWith('-manifesto.json');
      if (
        !ehArtefatoOuManifesto &&
        !REGEX_ARTEFATO_BACKUP_TEXTO_PURO.test(nome) &&
        !REGEX_ARTEFATO_BACKUP_PARCIAL.test(nome)
      ) {
        continue;
      }
      const data = dataDoCarimbo(carimbo);
      if (!data || data.getTime() < limiteData) continue;
      if (ehArtefatoOuManifesto) totalLocais += 1;
      if (!conjuntosPorCarimbo.has(carimbo)) conjuntosPorCarimbo.set(carimbo, []);
      conjuntosPorCarimbo.get(carimbo).push(nome);
    }
    resumo.locais = totalLocais;
    resumo.na_janela = totalLocais;
    if (!conjuntosPorCarimbo.size) {
      console.log('[sync-drive] Nenhum backup local na janela de sincronizacao.');
      return resumo;
    }

    // Mais novo primeiro: com teto por ciclo, o conjunto recente nunca
    // fica atras da fila de atrasados antigos (17-12 04-30 so subiu no
    // dia seguinte). Atrasados continuam subindo nos ciclos seguintes.
    const carimbosOrdenados = [...conjuntosPorCarimbo.keys()].sort((a, b) => {
      const da = dataDoCarimbo(a)?.getTime() || 0;
      const db = dataDoCarimbo(b)?.getTime() || 0;
      return db - da || b.localeCompare(a);
    });

    const grupos = new Map();
    for (const carimbo of carimbosOrdenados) {
      const conjunto = validarConjuntoBackupLocal(
        pasta,
        carimbo,
        conjuntosPorCarimbo.get(carimbo)
      );
      if (!conjunto.ok) {
        resumo.conjuntos_divergentes += 1;
        for (const divergencia of conjunto.divergencias) {
          resumo.divergentes.push({
            name: divergencia.name || conjunto.nomeManifesto,
            carimbo,
            ...divergencia,
          });
        }
        continue;
      }
      resumo.conjuntos_validos += 1;
      const escopo = conjunto.escopo;
      const chave = `${escopo.environment}|${escopo.organizationId || 'legado-global'}`;
      if (!grupos.has(chave)) grupos.set(chave, { ...escopo, conjuntos: [] });
      grupos.get(chave).conjuntos.push(conjunto);
    }

    if (!grupos.size) {
      console.log(
        `[sync-drive] Nenhum conjunto completo e integro na janela (${origem}): ${resumo.locais} local(is), ${resumo.divergentes.length} divergente(s); nada enviado.`
      );
      await gravarResumoSyncDrive(defaultEnvironment, null, resumo);
      return resumo;
    }

    const MAX_ENVIO_POR_CICLO = 50;
    for (const grupo of grupos.values()) {
      let lista;
      try {
        lista = await chamarBrokerDrive({
          action: 'list',
          environment: grupo.environment,
          organizationId: grupo.organizationId,
        });
      } catch (brokerError) {
        resumo.motivo = 'drive_nao_conectado';
        resumo.falhas.push({
          escopo: `${grupo.environment}/${grupo.organizationId || 'legado-global'}`,
          erro: brokerError.message,
        });
        continue;
      }
      resumo.login_drive = true;
      const porNome = new Map();
      for (const arquivo of lista.files || []) {
        if (!arquivo || !arquivo.name) continue;
        if (!porNome.has(arquivo.name)) porNome.set(arquivo.name, []);
        porNome.get(arquivo.name).push(arquivo);
      }

      // Faltantes por conjunto: se qualquer arquivo do conjunto já está no
      // Drive com tamanho divergente, o conjunto inteiro é divergente e
      // nenhum arquivo dele sobe neste ciclo.
      const faltantesPorConjunto = [];
      for (const conjunto of grupo.conjuntos) {
        const faltantes = [];
        let divergenteNoDrive = false;
        for (const nome of conjunto.nomes) {
          let tamanhoLocal = null;
          try {
            tamanhoLocal = fs.statSync(path.join(pasta, nome)).size;
          } catch {
            divergenteNoDrive = true;
            resumo.divergentes.push({
              name: nome,
              carimbo: conjunto.carimbo,
              motivo: 'artefato_ausente',
            });
            continue;
          }
          if (!tamanhoLocal) {
            divergenteNoDrive = true;
            resumo.divergentes.push({
              name: nome,
              carimbo: conjunto.carimbo,
              local_size: 0,
              motivo: 'arquivo_vazio_nao_enviado',
            });
            continue;
          }
          const remotos = porNome.get(nome) || [];
          // Duplicado válido no Drive conta; zerado/divergente sem nenhum
          // correspondente do tamanho local barra o conjunto inteiro.
          const remoto =
            remotos.find(
              (arquivo) =>
                arquivo.size !== undefined &&
                arquivo.size !== null &&
                Number(arquivo.size) === tamanhoLocal
            ) || remotos[0];
          if (remoto) {
            if (
              remoto.size !== undefined &&
              remoto.size !== null &&
              Number(remoto.size) !== tamanhoLocal
            ) {
              divergenteNoDrive = true;
              resumo.divergentes.push({
                name: nome,
                carimbo: conjunto.carimbo,
                local_size: tamanhoLocal,
                drive_size: Number(remoto.size),
                motivo: 'tamanho_divergente_no_drive',
              });
            } else {
              resumo.no_drive += 1;
            }
            continue;
          }
          faltantes.push(nome);
        }
        if (!divergenteNoDrive && faltantes.length) {
          faltantesPorConjunto.push(faltantes);
        }
      }

      // Lote por conjunto inteiro: o teto do ciclo nunca parte um conjunto.
      const lote = [];
      let restante =
        MAX_ENVIO_POR_CICLO - resumo.enviados.length - resumo.falhas.length;
      for (const faltantes of faltantesPorConjunto) {
        if (faltantes.length > restante) {
          resumo.motivo = 'limite_do_ciclo';
          continue;
        }
        lote.push(...faltantes);
        restante -= faltantes.length;
      }
      if (!lote.length) continue;

      try {
        const broker = await chamarBrokerDrive({
          action: 'sessions',
          environment: grupo.environment,
          organizationId: grupo.organizationId,
          files: lote.map((nome) => ({
            name: nome,
            size: fs.statSync(path.join(pasta, nome)).size,
          })),
        });
        const sessaoPorNome = new Map(
          (broker.sessions || []).map((sessao) => [sessao.name, sessao.uploadUrl])
        );
        for (const nome of lote) {
          try {
            const caminho = path.join(pasta, nome);
            const md5Local = await md5Arquivo(caminho);
            const enviado = await enviarArquivoSessaoDrive(
              sessaoPorNome.get(nome),
              caminho,
              nome
            );
            const md5Confere = enviado.md5Checksum
              ? enviado.md5Checksum.toLowerCase() === md5Local.toLowerCase()
              : null;
            resumo.enviados.push({
              name: nome,
              id: enviado.id,
              link: enviado.link,
              md5_verified: md5Confere,
            });
            if (md5Confere === false) {
              resumo.divergentes.push({ name: nome, motivo: 'md5_divergente' });
            }
          } catch (uploadError) {
            resumo.falhas.push({ name: nome, erro: uploadError.message });
          }
        }
      } catch (brokerError) {
        resumo.falhas.push({
          escopo: `${grupo.environment}/${grupo.organizationId || 'legado-global'}`,
          erro: brokerError.message,
        });
      }
    }

    console.log(
      `[sync-drive] Comparacao local x Drive (${origem}): ${resumo.locais} local(is) na janela, ${resumo.no_drive} ja no Drive, ${resumo.enviados.length} enviado(s) agora, ${resumo.falhas.length} falha(s), ${resumo.divergentes.length} divergente(s).`
    );
    await gravarResumoSyncDrive(defaultEnvironment, null, resumo);
    return resumo;
  } catch (error) {
    resumo.erro = error.message;
    console.error('[sync-drive] Erro na sincronizacao local x Drive:', error.message);
    return resumo;
  } finally {
    sincronizandoDrive = false;
  }
}

async function lerConfigBackup(environment, organizationId) {
  // Escopo exato environment+organization_id (null só o global histórico
  // do agente DR). Nunca "qualquer linha" de outro tenant/ambiente.
  let query = supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'backup_config')
    .eq('environment', environment);
  query = organizationId
    ? query.eq('organization_id', organizationId)
    : query.is('organization_id', null);
  const { data, error } = await query.limit(1);
  if (!error && data && data[0] && data[0].value) {
    return lerValorConfiguracao(data[0].value);
  }
  return {};
}

async function lerRetencaoDias(environment, organizationId) {
  const config = await lerConfigBackup(environment, organizationId);
  const dias = Number(config.retentionDays);
  if (Number.isFinite(dias) && dias > 0) return dias;
  return GOOGLE_RETENTION_DAYS_DEFAULT;
}

function carimboBrasilia(data = new Date()) {
  const local = new Date(
    data.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  );
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(local.getDate())}-${pad(local.getMonth() + 1)}-${local.getFullYear()}-${pad(local.getHours())}-${pad(local.getMinutes())}`;
}

function nomeArquivoBackup(tipo, extensao, carimbo, criptografado = false) {
  return `backup-${carimbo}-${tipo}.${extensao}${criptografado ? '.enc' : ''}`;
}

function sha256Arquivo(arquivo) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(arquivo);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function resolverBinario(nome) {
  if (process.platform !== 'win32') return nome;
  for (const versao of ['18', '17', '16', '15']) {
    const candidato = `C:\\Program Files\\PostgreSQL\\${versao}\\bin\\${nome}.exe`;
    if (fs.existsSync(candidato)) return candidato;
  }
  return nome;
}

async function executarBinario(bin, args, timeout = 30 * 60 * 1000) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout, stderr };
  } catch (error) {
    return {
      ok: false,
      error,
      stdout: error.stdout || '',
      stderr: error.stderr || '',
    };
  }
}

function mascararUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${
      parsed.username ? `${parsed.username}:***@` : ''
    }${parsed.host}${parsed.pathname}`;
  } catch {
    return 'postgres://***';
  }
}

async function obterVersaoServidor() {
  const psql = resolverBinario('psql');
  const resultado = await executarBinario(
    psql,
    ['--dbname', dbUrl, '-tAc', 'SHOW server_version'],
    30000
  );
  return resultado.ok ? String(resultado.stdout).trim() : null;
}

/**
 * Tamanho do banco em bytes, usado como denominador do progresso do pg_dump.
 * E uma estimativa: o dump pode ficar maior ou menor que o banco.
 */
async function obterTamanhoBanco() {
  const psql = resolverBinario('psql');
  const resultado = await executarBinario(
    psql,
    ['--dbname', dbUrl, '-tAc', 'SELECT pg_database_size(current_database())'],
    30000
  );
  if (!resultado.ok) return null;
  const bytes = Number(String(resultado.stdout).trim());
  return Number.isFinite(bytes) && bytes > 0 ? bytes : null;
}

/**
 * Quantidade de tabelas que o pg_dump vai despejar. Serve de denominador real
 * para o progresso: o dump customizado e comprimido e nunca chega ao tamanho
 * logico do banco, entao bytes ÷ pg_database_size ficaria sempre baixo.
 */
async function obterTotalTabelas() {
  const psql = resolverBinario('psql');
  const resultado = await executarBinario(
    psql,
    [
      '--dbname',
      dbUrl,
      '-tAc',
      "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema')",
    ],
    30000
  );
  if (!resultado.ok) return 0;
  const total = Number(String(resultado.stdout).trim());
  return Number.isFinite(total) && total > 0 ? total : 0;
}

/**
 * Roda o pg_dump monitorando o progresso real.
 *
 * O pg_dump nao expoe percentual, mas com `--verbose` imprime uma linha
 * "dumping contents of table ..." por tabela. Contamos essas linhas contra o
 * total de tabelas e usamos os bytes escritos como fallback/detalhe.
 */
function executarPgDumpComProgresso(
  args,
  dumpPath,
  onProgress,
  estimativa,
  totalTabelas
) {
  return new Promise((resolve) => {
    let ultimoPct = -1;
    let bytes = 0;
    let stderr = '';
    let stdout = '';
    let encerrado = false;

    const argumentos = args.includes('--verbose')
      ? args
      : [...args, '--verbose'];

    let child;
    try {
      // Binario resolvido internamente (caminhos fixos do PostgreSQL ou
      // 'pg_dump' no PATH), nunca recebido de fora: sem injecao de comando.
      child = spawn(resolverPgDump(), argumentos, {
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      resolve({ ok: false, error, stdout: '', stderr: '' });
      return;
    }

    const tabelasDespejadas = () =>
      (stderr.match(/dumping contents of table/gi) || []).length;

    const timer = setInterval(() => {
      try {
        bytes = fs.existsSync(dumpPath) ? fs.statSync(dumpPath).size : 0;
      } catch {
        // arquivo ainda nao existe; segue monitorando
      }
      if (typeof onProgress !== 'function') return;

      const tabelas = tabelasDespejadas();
      const pct =
        totalTabelas > 0
          ? Math.min(99, (tabelas / totalTabelas) * 100)
          : estimativa && estimativa > 0
          ? Math.min(99, (bytes / estimativa) * 100)
          : 0;

      if (pct !== ultimoPct) {
        ultimoPct = pct;
        onProgress(pct, bytes, estimativa || null, tabelas, totalTabelas || 0);
      }
    }, 1000);

    const timeout = setTimeout(() => {
      if (encerrado) return;
      try {
        child.kill();
      } catch {
        // ignora
      }
      stderr += '\npg_dump excedeu 30 minutos e foi interrompido.';
    }, 30 * 60 * 1000);

    const finalizar = (resultado) => {
      if (encerrado) return;
      encerrado = true;
      clearInterval(timer);
      clearTimeout(timeout);
      resolve(resultado);
    };

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      finalizar({ ok: false, error, stdout, stderr });
    });
    child.on('close', (code) => {
      const ok = code === 0;
      finalizar({
        ok,
        stdout,
        stderr,
        error: ok ? undefined : new Error(`pg_dump saiu com codigo ${code}`),
      });
    });
  });
}

async function verificarZip(arquivo) {
  if (process.platform !== 'win32') {
    return { ok: true, detail: 'zip_check_skipped_non_windows' };
  }
  try {
    const { stdout } = await execFileAsync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[System.IO.Compression.ZipFile]::OpenRead($env:BACKUP_ZIP_PATH); $n=$z.Entries.Count; $z.Dispose(); Write-Output $n",
      ],
      {
        timeout: 120000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, BACKUP_ZIP_PATH: arquivo },
      }
    );
    const count = parseInt(String(stdout).trim(), 10);
    if (Number.isFinite(count) && count >= 0) {
      return { ok: true, detail: `zip_entries=${count}` };
    }
    return { ok: false, detail: 'zip_entries_invalid' };
  } catch (error) {
    return { ok: false, detail: error.stderr || error.message || 'zip_invalid' };
  }
}

async function verificarIntegridadeArquivo(arquivo, tipo) {
  const checks = [];
  const exists = fs.existsSync(arquivo);
  const size = exists ? fs.statSync(arquivo).size : 0;
  checks.push({ check: 'exists', ok: exists });
  checks.push({ check: 'size', ok: size > 0, bytes: size });
  if (!exists || size <= 0) {
    return { ok: false, size, checks };
  }

  const sha256 = await sha256Arquivo(arquivo);
  checks.push({ check: 'sha256', ok: Boolean(sha256), sha256 });

  if (tipo === 'dump-custom') {
    const pgRestore = resolverBinario('pg_restore');
    const r = await executarBinario(pgRestore, ['-l', arquivo], 120000);
    checks.push({
      check: 'pg_restore_list',
      ok: r.ok,
      detail: r.ok ? 'archive_readable' : (r.stderr || r.error?.message || 'falha').slice(0, 300),
    });
  } else if (tipo === 'dump-plain' || tipo === 'sql') {
    const fd = fs.openSync(arquivo, 'r');
    try {
      const buf = Buffer.alloc(256);
      const n = fs.readSync(fd, buf, 0, 256, 0);
      const head = buf.slice(0, n).toString('utf8');
      const ok = /PostgreSQL|--|SET|CREATE|BEGIN/i.test(head);
      checks.push({ check: 'sql_header', ok, detail: ok ? 'ok' : 'header_unexpected' });
    } finally {
      fs.closeSync(fd);
    }
  } else if (tipo === 'zip') {
    const z = await verificarZip(arquivo);
    checks.push({ check: 'zip_open', ok: z.ok, detail: z.detail });
  } else if (tipo === 'json') {
    try {
      JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      checks.push({ check: 'json_parse', ok: true });
    } catch (error) {
      checks.push({ check: 'json_parse', ok: false, detail: error.message });
    }
  }

  const ok = checks.every((c) => c.ok);
  return { ok, size, sha256, checks };
}

async function listarObjetosStorage(bucket, prefixo = '') {
  const pageSize = 100;
  let offset = 0;
  const objetos = [];

  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefixo, {
        limit: pageSize,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
    if (error) throw new Error(`${bucket}/${prefixo}: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const item of data) {
      const caminho = prefixo ? `${prefixo}/${item.name}` : item.name;
      if (!item.id) {
        const sub = await listarObjetosStorage(bucket, caminho);
        objetos.push(...sub);
      } else {
        objetos.push({
          bucket,
          path: caminho,
          size: Number(item.metadata?.size || item.metadata?.contentLength || 0),
        });
      }
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return objetos;
}

function criarZipStorage(arquivos, destino, onProgress) {
  return new Promise((resolve, reject) => {
    // Nome final só depois do fechamento: um ZIP truncado/vazio nunca pode
    // parecer artefato de backup nem ser recolhido pela reconciliação.
    const destinoTmp = `${destino}.partial`;
    const output = fs.createWriteStream(destinoTmp);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    let settled = false;
    const warnings = [];
    const missing = [];
    let incluidos = 0;
    let processados = 0;
    const total = arquivos.length;
    const reportar = () => {
      if (typeof onProgress === 'function') {
        onProgress(processados, total, incluidos);
      }
    };

    const apagarParcial = () => {
      try { fs.unlinkSync(destinoTmp); } catch {}
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      try { archive.destroy(); } catch {}
      if (output.closed) {
        apagarParcial();
        reject(error);
        return;
      }
      // Windows: apagar o .partial com o stream ainda aberto falha
      // (arquivo em uso) e o placeholder de 0 byte ficava no disco.
      // Destrói o stream e só apaga/rejeita depois do 'close'.
      output.once('close', () => {
        apagarParcial();
        reject(error);
      });
      output.destroy();
    };

    output.on('close', () => {
      if (settled) return;
      settled = true;
      try {
        if (incluidos === 0 || archive.pointer() === 0) {
          apagarParcial();
          reject(new Error('Storage: nenhum arquivo foi incluído no ZIP.'));
          return;
        }
        fs.renameSync(destinoTmp, destino);
      } catch (error) {
        // Stream já fechado aqui: o .partial pode ser apagado no Windows.
        apagarParcial();
        reject(error);
        return;
      }
      resolve({ bytes: archive.pointer(), warnings, missing, incluidos });
    });
    output.on('error', fail);
    archive.on('warning', (error) => {
      if (error.code === 'ENOENT') console.warn(error);
      else fail(error);
    });
    archive.on('error', fail);
    archive.pipe(output);

    (async () => {
      for (const objeto of arquivos) {
        try {
          let buffer = null;
          const { data, error } = await supabase.storage
            .from(objeto.bucket)
            .download(objeto.path);

          if (!error && data) {
            buffer = Buffer.from(await data.arrayBuffer());
          } else {
            // Fallback: alguns objetos existem no bucket, mas download() retorna
            // 404 via API. Signed URL + fetch resolve esses casos.
            const motivo = error?.message || 'download vazio';
            const { data: signed, error: signErr } = await supabase.storage
              .from(objeto.bucket)
              .createSignedUrl(objeto.path, 300);
            if (!signErr && signed?.signedUrl) {
              const res = await fetch(signed.signedUrl);
              if (res.ok) {
                buffer = Buffer.from(await res.arrayBuffer());
                console.warn(
                  `Storage fallback signed URL: ${objeto.bucket}/${objeto.path} (${motivo})`
                );
              } else {
                const body = await res.text().catch(() => '');
                const noSuchKey =
                  res.status === 400 ||
                  res.status === 404 ||
                  /NoSuchKey|not found|resource was not found/i.test(body) ||
                  /not found|resource was not found/i.test(motivo);
                if (noSuchKey) {
                  missing.push({
                    bucket: objeto.bucket,
                    path: objeto.path,
                    reason: 'missing_blob',
                    detail: /NoSuchKey/i.test(body) ? 'NoSuchKey' : `HTTP ${res.status}`,
                  });
                  warnings.push(
                    `storage: ${objeto.bucket}/${objeto.path}: missing_blob (${
                      /NoSuchKey/i.test(body) ? 'NoSuchKey' : `HTTP ${res.status}`
                    })`
                  );
                } else {
                  warnings.push(
                    `${objeto.bucket}/${objeto.path}: ${motivo}; signed fetch HTTP ${res.status}`
                  );
                }
                continue;
              }
            } else {
              const noSuchKey = /not found|resource was not found|NoSuchKey/i.test(
                `${motivo} ${signErr?.message || ''}`
              );
              if (noSuchKey) {
                missing.push({
                  bucket: objeto.bucket,
                  path: objeto.path,
                  reason: 'missing_blob',
                  detail: signErr?.message || motivo,
                });
                warnings.push(
                  `storage: ${objeto.bucket}/${objeto.path}: missing_blob (${signErr?.message || motivo})`
                );
              } else {
                warnings.push(
                  `${objeto.bucket}/${objeto.path}: ${motivo}${
                    signErr ? `; signed: ${signErr.message}` : ''
                  }`
                );
              }
              continue;
            }
          }

          objeto.size = buffer.length;
          objeto.sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
          archive.append(buffer, { name: `${objeto.bucket}/${objeto.path}` });
          incluidos += 1;
        } catch (err) {
          warnings.push(`${objeto.bucket}/${objeto.path}: ${err.message}`);
        } finally {
          processados += 1;
          reportar();
        }
      }
      await archive.finalize();
    })().catch(fail);
  });
}

async function backupStorage(pasta, carimbo, onProgress) {
  if (
    String(process.env.BACKUP_INCLUDE_STORAGE || 'true').toLowerCase() === 'false'
  ) {
    return {
      skipped: true,
      files: 0,
      bytes: 0,
      zip: null,
      entries: [],
      entries_total: 0,
      entries_truncated: false,
    };
  }

  const arquivos = [];
  for (const bucket of STORAGE_BUCKETS) {
    const lista = await listarObjetosStorage(bucket);
    arquivos.push(...lista);
  }

  if (arquivos.length === 0) {
    return {
      skipped: true,
      files: 0,
      bytes: 0,
      zip: null,
      entries: [],
      entries_total: 0,
      entries_truncated: false,
    };
  }

  const zipPath = path.join(pasta, nomeArquivoBackup('storage', 'zip', carimbo));
  if (typeof onProgress === 'function') onProgress(0, arquivos.length, 0);
  const { bytes, warnings, missing, incluidos } = await criarZipStorage(
    arquivos,
    zipPath,
    onProgress
  );
  const sha256 = await sha256Arquivo(zipPath);
  const entries = arquivos
    .filter((item) => item.sha256)
    .map((item) => ({
      bucket: item.bucket,
      path: item.path,
      size: item.size,
      sha256: item.sha256,
    }));

  return {
    skipped: false,
    files: incluidos,
    bytes,
    zip: zipPath,
    zip_name: path.basename(zipPath),
    sha256,
    entries: entries.slice(0, 5000),
    entries_total: entries.length,
    entries_truncated: entries.length > 5000,
    warnings,
    missing_files: (missing || []).length,
    missing: missing || [],
  };
}

async function registrarLog(escopo, status, fileName, message, createdAt) {
  const row = {
    status: status === 'SUCCESS' ? 'success' : 'error',
    file_name: fileName || 'backup',
    message,
    // Mesmo instante gravado no catalogo: evita linha duplicada ("-") no
    // historico quando a API faz a mescla catalogo + backup_logs.
    created_at: createdAt || new Date().toISOString(),
    environment: escopo.environment,
    organization_id: escopo.organizationId,
  };

  const { error } = await supabase.from('backup_logs').insert([row]);
  if (!error) return;

  // Fallback para instalacoes antigas sem environment/organization_id.
  const retry = await supabase.from('backup_logs').insert([
    {
      status: row.status,
      file_name: row.file_name,
      message: row.message,
      created_at: row.created_at,
    },
  ]);
  if (retry.error) {
    console.error(`Erro ao registrar backup_logs: ${retry.error.message}`);
  }
}

/**
 * Catalogo rico em system_settings. Evita depender de colunas novas em
 * backup_logs e mantem os ultimos 100 registros por ambiente/empresa.
 */
async function registrarCatalogo(escopo, entrada) {
  try {
    let query = supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'backup_catalog')
      .eq('environment', escopo.environment);
    query = escopo.organizationId
      ? query.eq('organization_id', escopo.organizationId)
      : query.is('organization_id', null);

    const { data } = await query.limit(1);
    const atual = lerValorConfiguracao(data?.[0]?.value);
    const lista = Array.isArray(atual) ? atual : [];
    const semDuplicata = lista.filter(
      (item) =>
        !(
          item &&
          item.file_name === entrada.file_name &&
          item.created_at === entrada.created_at
        )
    );
    const proxima = [entrada, ...semDuplicata].slice(0, 100);

    await supabase.from('system_settings').upsert(
      {
        key: 'backup_catalog',
        value: proxima,
        environment: escopo.environment,
        organization_id: escopo.organizationId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key,environment,organization_id' }
    );
  } catch (error) {
    console.error('Aviso: catalogo de backup nao atualizado:', error.message);
  }
}

async function enviarAlertaFalha(escopo, opcoes, resultado) {
  if (!opcoes.email_on_failure) return;
  try {
    const smtp = await lerConfigSmtp(escopo.environment, escopo.organizationId);
    if (!smtp || !smtp.host || !smtp.user) {
      console.warn('Alerta de falha: smtp_config ausente ou incompleto.');
      return;
    }
    const senha = smtp.password || smtp.pass;
    if (!senha) {
      console.warn('Alerta de falha: smtp_config sem senha.');
      return;
    }
    const destino = opcoes.alert_email || smtp.from_email || smtp.user;
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: Number(smtp.port) || 587,
      secure: Boolean(smtp.secure),
      auth: { user: smtp.user, pass: senha },
    });
    await transporter.sendMail({
      from: smtp.from_email || smtp.user,
      to: destino,
      subject: `[InoveJuris] Falha no backup - ${escopo.environment}`,
      text: [
        'O backup do InoveJuris falhou.',
        '',
        `Ambiente: ${escopo.environment}`,
        `Empresa: ${escopo.organizationId || 'global'}`,
        `Data: ${new Date().toLocaleString('pt-BR')}`,
        `Erro: ${resultado.errorMessage || 'erro desconhecido'}`,
        resultado.manifesto?.files?.[0]?.name
          ? `Arquivo: ${resultado.manifesto.files[0].name}`
          : '',
        '',
        'Verifique o Centro de Backup no sistema.',
      ]
        .filter(Boolean)
        .join('\n'),
    });
    console.log(`Alerta de falha enviado para ${destino}.`);
  } catch (error) {
    console.error('Aviso: alerta de falha por e-mail nao enviado:', error.message);
  }
}

function chaveDaExecucao(meta) {
  if (!meta || !meta.schedule_id || !meta.scheduled_for) return null;
  // Agrupa por minuto: dois disparos do mesmo relogio nao viram dois backups.
  return `sched:${meta.schedule_id}:${String(meta.scheduled_for).slice(0, 16)}`;
}

/**
 * Carimbo unico do conjunto. Ele nasce quando o backup e solicitado/enfileirado
 * (ou no horario agendado recuperado) e nao muda se a fila, o dump, o Storage
 * ou uma nova tentativa atravessarem a virada do minuto. Assim, dump, globais,
 * storage e manifesto de um backup iniciado as 16:14 ficam todos com 16-14.
 */
function carimboInicioBackup(meta = {}, agora = new Date()) {
  const informado = String(meta?.carimbo_backup || '');
  if (/^\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/.test(informado)) {
    return informado;
  }
  const referencia = meta?.scheduled_for || meta?.requested_at || null;
  const dataReferencia = referencia ? new Date(referencia) : null;
  if (
    dataReferencia &&
    !Number.isNaN(dataReferencia.getTime()) &&
    dataReferencia.getTime() <= agora.getTime() + 60 * 1000
  ) {
    return carimboBrasilia(dataReferencia);
  }
  return carimboBrasilia(agora);
}

function validarCarimboUnicoArquivos(arquivos, carimbo) {
  const prefixo = `backup-${carimbo}-`;
  const divergentes = arquivos
    .map((arquivo) => path.basename(arquivo))
    .filter((nome) => !nome.startsWith(prefixo));
  if (divergentes.length) {
    throw new Error(
      `Conjunto de backup com carimbos divergentes (${carimbo}): ${divergentes.join(', ')}`
    );
  }
}

/**
 * Fila unica de execucao. Se um backup estiver rodando, o proximo espera em
 * vez de ser descartado. Pedidos manuais e agendados passam pelo mesmo caminho.
 */
function enfileirarBackup(
  escopos,
  opcoesEntrada = null,
  progressCb = null,
  origem = 'auto',
  meta = {}
) {
  const chave = chaveDaExecucao(meta);
  const carimbo = carimboInicioBackup(meta);
  const metaComCarimbo = { ...meta, carimbo_backup: carimbo };
  if (chave && agendamentosNaFila.has(chave)) {
    console.log(`Execucao ja esta na fila (${chave}); ignorando duplicata.`);
    return Promise.resolve({ skipped: true, duplicate: true });
  }

  return new Promise((resolve) => {
    const item = {
      escopos,
      opcoesEntrada,
      progressCb,
      origem,
      meta: metaComCarimbo,
      carimbo,
      chave,
      resolve,
    };
    filaBackups.push(item);
    if (chave) agendamentosNaFila.add(chave);

    if (backupEmAndamento) {
      console.log(
        `Backup em andamento; "${meta.schedule_name || origem}" entrou na fila (${filaBackups.length}).`
      );
      if (typeof progressCb === 'function') {
        try {
          progressCb({
            stage: 'queued',
            percent: 0,
            detail: `Na fila do agente (${filaBackups.length})`,
          });
        } catch {
          // progresso nunca derruba a fila
        }
      }
    }

    void processarFilaBackups();
  });
}

async function processarFilaBackups() {
  if (processandoFila) return;
  processandoFila = true;

  try {
    while (filaBackups.length) {
      const item = filaBackups.shift();
      if (item.chave) agendamentosNaFila.delete(item.chave);
      console.log(
        `[fila] Iniciando ${item.origem}${
          item.meta.schedule_name ? ` (${item.meta.schedule_name})` : ''
        }. Restantes: ${filaBackups.length}.`
      );
      let resultado;
      try {
        resultado = await executarBackupAgora(
          item.escopos,
          item.opcoesEntrada,
          item.progressCb,
          item.origem,
          item.meta,
          item.carimbo
        );
      } catch (error) {
        console.error('ERRO na fila de backup:', error.message);
        resultado = {
          status: 'FAILURE',
          errorMessage: error.message,
          warnings: [],
          complete: false,
          manifesto: null,
          drive: null,
        };
      }
      item.resolve(resultado);
    }
  } finally {
    processandoFila = false;
  }
}

async function executarBackupAgora(
  escopos,
  opcoesEntrada = null,
  progressCb = null,
  origem = 'auto',
  meta = {},
  carimboEntrada = null
) {
  if (backupEmAndamento) {
    console.log('Backup anterior ainda em andamento; este disparo sera ignorado.');
    return { skipped: true };
  }
  backupEmAndamento = true;

  const escopoPrincipal = (escopos && escopos[0]) || {
    environment: defaultEnvironment,
    organizationId: null,
  };
  const pasta = pastaBackup();
  // Nao recalcular aqui: fila/retry/duracao nao podem trocar o minuto do conjunto.
  const carimbo = carimboEntrada || carimboInicioBackup(meta);
  const avisos = [];
  const arquivos = [];
  const resultado = {
    status: 'FAILURE',
    errorMessage: null,
    drive: null,
    files: [],
    manifesto: null,
    warnings: avisos,
    complete: false,
  };

  const opcoes = normalizarOpcoesBackup(
    opcoesEntrada ||
      (await lerPreferenciasBackup(
        escopoPrincipal.environment,
        escopoPrincipal.organizationId
      ))
  );
  const incluirBanco = opcoes.mode !== 'storage';
  const incluirStorage =
    opcoes.mode !== 'banco' && opcoes.include_storage !== false;
  const extensaoPretendida =
    (process.env.BACKUP_FORMAT || 'custom').toLowerCase() === 'plain'
      ? 'sql'
      : 'dump';
  // Nome pretendido do artefato principal. Se falhar antes do manifesto,
  // catálogo e log mostram qual backup falhou, sem inventar tamanho/SHA.
  const nomePretendido =
    opcoes.mode === 'storage'
      ? nomeArquivoBackup('storage', 'zip', carimbo, true)
      : nomeArquivoBackup('completo', extensaoPretendida, carimbo, true);

  const reportar = (stage, percent, detail) => {
    if (typeof progressCb !== 'function') return;
    try {
      progressCb({
        stage,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        detail: detail || null,
      });
    } catch {
      // progresso nunca deve derrubar o backup
    }
  };

  try {
    fs.mkdirSync(pasta, { recursive: true });
    const keyring = carregarChavesCripto();
    if (!keyring.configured) {
      throw new Error(
        'Criptografia LGPD nao configurada. Rode "node scripts/backup-key.js init" na maquina do agente e reinicie o agente.'
      );
    }
    reportar(
      'prep',
      1,
      `Preparando backup criptografado (${BACKUP_CRYPTO_ALG}, chave ${keyring.activeKeyId})`
    );

    const formato =
      (process.env.BACKUP_FORMAT || 'custom').toLowerCase() === 'plain'
        ? 'plain'
        : 'custom';
    const extensao = formato === 'custom' ? 'dump' : 'sql';
    const pgDumpBin = resolverPgDump();
    const integridade = {
      ok: true,
      checked_at: new Date().toISOString(),
      files: [],
    };
    let dumpInfo = null;
    let globaisInfo = null;
    let storageInfo = null;

    if (incluirBanco) {
      const dumpPath = path.join(
        pasta,
        nomeArquivoBackup('completo', extensao, carimbo)
      );
      const argumentosPgDump = ['--dbname', dbUrl, '-f', dumpPath, '--no-owner'];
      if (formato === 'custom') argumentosPgDump.push('-Fc');

      reportar('dump', 4, 'Iniciando pg_dump');
      console.log(`Executando pg_dump (${formato}) em ${pgDumpBin}...`);
      const estimativa = await obterTamanhoBanco();
      const totalTabelas = await obterTotalTabelas();
      const dump = await executarPgDumpComProgresso(
        argumentosPgDump,
        dumpPath,
        (pct, bytes, estimado, tabelas, total) => {
          const detalhe =
            total > 0
              ? `${tabelas}/${total} tabelas · ${formatarBytes(bytes)}`
              : `${formatarBytes(bytes)}${
                  estimado ? ` de ~${formatarBytes(estimado)}` : ''
                }`;
          reportar('dump', 4 + (pct / 100) * 46, detalhe);
        },
        estimativa,
        totalTabelas
      );
      if (!dump.ok) {
        throw new Error(
          dump.error?.code === 'ENOENT'
            ? 'pg_dump nao encontrado (instale o PostgreSQL ou adicione ao PATH)'
            : dump.stderr || dump.error?.message || 'Falha no pg_dump'
        );
      }
      if (!fs.existsSync(dumpPath) || fs.statSync(dumpPath).size === 0) {
        throw new Error('Arquivo de backup vazio');
      }

      reportar('dump', 51, 'Verificando integridade do dump');
      const dumpIntegrity = await verificarIntegridadeArquivo(
        dumpPath,
        formato === 'custom' ? 'dump-custom' : 'dump-plain'
      );
      if (!dumpIntegrity.ok) {
        throw new Error(
          `Integridade do dump falhou: ${dumpIntegrity.checks
            .filter((c) => !c.ok)
            .map((c) => c.check)
            .join(', ')}`
        );
      }

      reportar('dump', 52, 'Criptografando dump (AES-256-GCM)');
      const dumpCriptoPath = `${dumpPath}.enc`;
      const dumpCripto = await criptografarArquivo(dumpPath, dumpCriptoPath, {
        keyring,
        name: path.basename(dumpPath),
        plaintextSha256: dumpIntegrity.sha256,
      });
      try {
        fs.unlinkSync(dumpPath);
      } catch {
        // o ciphertext ja foi gravado; o plaintext nao deve permanecer
      }

      dumpInfo = {
        name: path.basename(dumpCriptoPath),
        path: dumpCriptoPath,
        size: dumpCripto.size,
        sha256: dumpCripto.sha256,
        plaintext_size: dumpCripto.plaintext_size,
        plaintext_sha256: dumpCripto.plaintext_sha256,
        encryption: {
          algorithm: BACKUP_CRYPTO_ALG,
          key_id: dumpCripto.key_id,
          iv: dumpCripto.iv,
          salt: dumpCripto.salt,
          version: dumpCripto.v,
        },
        integrity: 'verified',
      };
      integridade.files.push({
        name: dumpInfo.name,
        ok: true,
        size: dumpInfo.size,
        sha256: dumpInfo.sha256,
        plaintext_size: dumpInfo.plaintext_size,
        plaintext_sha256: dumpInfo.plaintext_sha256,
        encryption: dumpInfo.encryption,
        checks: dumpIntegrity.checks,
      });
      arquivos.push(dumpCriptoPath);
      reportar(
        'dump',
        53,
        `Dump criptografado (${formatarBytes(dumpInfo.size)})`
      );
      console.log(
        `Dump do banco: ${dumpInfo.name} (${dumpInfo.size} bytes criptografados, integridade OK).`
      );

      // Globais/roles: complementa o dump do banco. No Supabase pode falhar por
      // permissao; nesse caso vira aviso e o dump principal continua valido.
      reportar('dump', 54, 'Exportando roles/permissões');
      const globaisPath = path.join(
        pasta,
        nomeArquivoBackup('globais', 'sql', carimbo)
      );
      const globais = await executarBinario(resolverBinario('pg_dumpall'), [
        '--dbname',
        dbUrl,
        '--globals-only',
        '-f',
        globaisPath,
      ]);
      if (
        globais.ok &&
        fs.existsSync(globaisPath) &&
        fs.statSync(globaisPath).size > 0
      ) {
        const globaisIntegrity = await verificarIntegridadeArquivo(
          globaisPath,
          'sql'
        );
        if (!globaisIntegrity.ok) {
          avisos.push('globais: integridade falhou');
          try {
            fs.unlinkSync(globaisPath);
          } catch {
            // ignora
          }
        } else {
          reportar('dump', 55, 'Criptografando roles/permissões');
          const globaisCriptoPath = `${globaisPath}.enc`;
          const globaisCripto = await criptografarArquivo(
            globaisPath,
            globaisCriptoPath,
            {
              keyring,
              name: path.basename(globaisPath),
              plaintextSha256: globaisIntegrity.sha256,
            }
          );
          try {
            fs.unlinkSync(globaisPath);
          } catch {
            // ignora
          }
          globaisInfo = {
            name: path.basename(globaisCriptoPath),
            path: globaisCriptoPath,
            size: globaisCripto.size,
            sha256: globaisCripto.sha256,
            plaintext_size: globaisCripto.plaintext_size,
            plaintext_sha256: globaisCripto.plaintext_sha256,
            encryption: {
              algorithm: BACKUP_CRYPTO_ALG,
              key_id: globaisCripto.key_id,
              iv: globaisCripto.iv,
              salt: globaisCripto.salt,
              version: globaisCripto.v,
            },
            integrity: 'verified',
          };
          integridade.files.push({
            name: globaisInfo.name,
            ok: true,
            size: globaisInfo.size,
            sha256: globaisInfo.sha256,
            plaintext_size: globaisInfo.plaintext_size,
            plaintext_sha256: globaisInfo.plaintext_sha256,
            encryption: globaisInfo.encryption,
            checks: globaisIntegrity.checks,
          });
          arquivos.push(globaisCriptoPath);
          console.log(
            `Globais: ${globaisInfo.name} (${globaisInfo.size} bytes criptografados, integridade OK).`
          );
        }
      } else {
        avisos.push(
          `pg_dumpall --globals-only: ${
            (
              globais.stderr ||
              globais.error?.message ||
              'nao gerou arquivo'
            ).trim()
          }`
        );
      }
      reportar('dump', 56, 'Roles exportadas');
    } else {
      reportar('prep', 55, 'Modo somente Storage: pulando banco');
    }

    // Storage: os arquivos nao estao no dump do banco. Falha aqui nao invalida
    // o dump, mas o backup fica marcado como parcial.
    if (incluirStorage) {
      try {
        reportar('storage', 60, 'Listando arquivos do Storage');
        storageInfo = await backupStorage(
          pasta,
          carimbo,
          (processados, total) => {
            const pct = total > 0 ? 60 + (processados / total) * 10 : 60;
            reportar('storage', pct, `${processados}/${total} arquivos`);
          }
        );
        if (storageInfo.zip) {
          reportar('storage', 72, 'Verificando integridade do ZIP');
          const zipIntegrity = await verificarIntegridadeArquivo(
            storageInfo.zip,
            'zip'
          );
          storageInfo.integrity = zipIntegrity.ok ? 'verified' : 'failed';
          if (!zipIntegrity.ok) {
            avisos.push('storage: integridade do ZIP falhou');
          }

          reportar('storage', 73, 'Criptografando Storage (AES-256-GCM)');
          const zipCriptoPath = `${storageInfo.zip}.enc`;
          const zipCripto = await criptografarArquivo(
            storageInfo.zip,
            zipCriptoPath,
            {
              keyring,
              name: path.basename(storageInfo.zip),
              plaintextSha256: storageInfo.sha256 || zipIntegrity.sha256,
            }
          );
          try {
            fs.unlinkSync(storageInfo.zip);
          } catch {
            // o ciphertext ja foi gravado; o ZIP nao deve permanecer
          }
          storageInfo.zip = zipCriptoPath;
          storageInfo.zip_name = path.basename(zipCriptoPath);
          storageInfo.zip_size = zipCripto.size;
          storageInfo.sha256 = zipCripto.sha256;
          storageInfo.plaintext_sha256 = zipCripto.plaintext_sha256;
          storageInfo.plaintext_size = zipCripto.plaintext_size;
          storageInfo.encryption = {
            algorithm: BACKUP_CRYPTO_ALG,
            key_id: zipCripto.key_id,
            iv: zipCripto.iv,
            salt: zipCripto.salt,
            version: zipCripto.v,
          };
          integridade.files.push({
            name: storageInfo.zip_name,
            ok: zipIntegrity.ok,
            size: zipCripto.size,
            sha256: zipCripto.sha256,
            plaintext_size: zipCripto.plaintext_size,
            plaintext_sha256: zipCripto.plaintext_sha256,
            encryption: storageInfo.encryption,
            checks: zipIntegrity.checks,
          });
          arquivos.push(zipCriptoPath);
        }
        if (storageInfo.skipped) {
          console.log('Storage: nenhum arquivo para incluir.');
          reportar('storage', 76, 'Storage vazio');
        } else {
          console.log(
            `Storage: ${storageInfo.files} arquivo(s), ${storageInfo.bytes} bytes${
              storageInfo.integrity === 'verified' ? ', integridade OK' : ''
            }.`
          );
          reportar(
            'storage',
            76,
            `${storageInfo.files} arquivo(s), ${formatarBytes(storageInfo.bytes)}`
          );
          if (
            Array.isArray(storageInfo.warnings) &&
            storageInfo.warnings.length
          ) {
            for (const w of storageInfo.warnings) {
              avisos.push(String(w).startsWith('storage:') ? w : `storage: ${w}`);
            }
            console.warn(
              `Storage: ${storageInfo.warnings.length} arquivo(s) ignorado(s).`
            );
          }
        }
      } catch (storageError) {
        if (
          storageInfo?.zip &&
          fs.existsSync(storageInfo.zip) &&
          !ehArquivoCriptografado(storageInfo.zip)
        ) {
          try {
            fs.unlinkSync(storageInfo.zip);
          } catch {
            // ignora
          }
        }
        avisos.push(`storage: ${storageError.message}`);
        storageInfo = {
          skipped: false,
          error: storageError.message,
          files: 0,
          bytes: 0,
        };
      }
    } else {
      reportar('storage', 76, 'Storage desmarcado nas preferências');
      storageInfo = {
        skipped: true,
        files: 0,
        bytes: 0,
        zip: null,
        entries: [],
        entries_total: 0,
        entries_truncated: false,
      };
    }

    // Manifesto com hashes/versoes: prova de integridade e base para o restore.
    reportar('integrity', 80, 'Consolidando manifesto');
    integridade.ok = integridade.files.every((f) => f.ok);
    integridade.checked_at = new Date().toISOString();

    const arquivosManifesto = [
      dumpInfo,
      globaisInfo,
      storageInfo?.zip
        ? {
            name: storageInfo.zip_name,
            size: storageInfo.zip_size,
            sha256: storageInfo.sha256,
            plaintext_size: storageInfo.plaintext_size,
            plaintext_sha256: storageInfo.plaintext_sha256,
            encryption: storageInfo.encryption,
            integrity: storageInfo.integrity || 'unknown',
          }
        : null,
    ]
      .filter(Boolean)
      .map((item) => ({
        name: item.name,
        size: item.size,
        sha256: item.sha256,
        plaintext_size: item.plaintext_size,
        plaintext_sha256: item.plaintext_sha256,
        encryption: item.encryption,
        integrity: item.integrity || 'unknown',
      }));

    const manifesto = {
      version: BACKUP_VERSION,
      created_at: new Date().toISOString(),
      created_at_brt: carimbo,
      environment: escopoPrincipal.environment,
      organization_id: escopoPrincipal.organizationId,
      format: incluirBanco ? formato : null,
      mode: opcoes.mode,
      options: opcoes,
      origin: origem,
      schedule: meta?.schedule_id
        ? {
            id: meta.schedule_id,
            name: meta.schedule_name || null,
            scheduled_for: meta.scheduled_for || null,
          }
        : null,
      // A string de conexao (mesmo mascarada) nao entra no manifesto: o kit
      // e o Drive podem sair da maquina e nao precisam do host do banco.
      pg_dump_version: incluirBanco
        ? (await executarBinario(pgDumpBin, ['--version'])).stdout?.trim() || null
        : null,
      server_version: incluirBanco ? await obterVersaoServidor() : null,
      encryption: {
        enabled: true,
        algorithm: BACKUP_CRYPTO_ALG,
        key_id: keyring.activeKeyId,
        // A chave mestra nunca entra aqui. Apenas identificador e metadados
        // publicos necessarios para descriptografar com a chave guardada.
        files: arquivosManifesto.map((item) => ({
          name: item.name,
          key_id: item.encryption?.key_id || null,
          algorithm: item.encryption?.algorithm || null,
        })),
      },
      integrity: {
        verified: integridade.ok,
        checked_at: integridade.checked_at,
        files: integridade.files.map((f) => ({
          name: f.name,
          ok: f.ok,
          size: f.size,
          sha256: f.sha256,
          plaintext_size: f.plaintext_size,
          plaintext_sha256: f.plaintext_sha256,
          encryption: f.encryption,
          checks: f.checks,
        })),
      },
      files: arquivosManifesto,
      // Conjunto esperado no disco/Drive: artefatos .enc + este manifesto.
      // Completo com Storage = 4 (dump, globais, storage, manifesto).
      expected_files: arquivosManifesto.length + 1,
      storage: storageInfo
        ? {
            files: storageInfo.files,
            bytes: storageInfo.bytes,
            zip_size: storageInfo.zip_size || null,
            skipped: storageInfo.skipped,
            error: storageInfo.error || null,
            entries_total: storageInfo.entries_total || 0,
            entries_truncated: Boolean(storageInfo.entries_truncated),
            // Caminhos de arquivos do Storage sao dados pessoais (nome de
            // documento, CPF etc.). O manifesto fica sem eles de proposito.
            encrypted: Boolean(storageInfo.encryption),
            missing_files: storageInfo.missing_files || 0,
            integrity: storageInfo.integrity || 'unknown',
          }
        : null,
      warnings: avisos,
    };

    const manifestoPath = path.join(
      pasta,
      nomeArquivoBackup('manifesto', 'json', carimbo)
    );
    fs.writeFileSync(manifestoPath, JSON.stringify(manifesto, null, 2));
    arquivos.push(manifestoPath);
    validarCarimboUnicoArquivos(arquivos, carimbo);

    resultado.status = 'SUCCESS';
    resultado.manifesto = manifesto;
    resultado.files = arquivos;
    resultado.integrity = integridade;
    resultado.complete =
      (!incluirBanco || (Boolean(dumpInfo) && Boolean(globaisInfo))) &&
      (!incluirStorage ||
        Boolean(storageInfo && !storageInfo.error && (storageInfo.skipped || storageInfo.zip)));

    reportar(
      'upload',
      88,
      opcoes.upload_drive
        ? 'Enviando ao Google Drive'
        : 'Envio ao Drive desmarcado'
    );
    const drive = await enviarArquivosParaDrive(
      arquivos,
      escopoPrincipal.environment,
      escopoPrincipal.organizationId,
      opcoes,
      (enviados, total) => {
        const pct = total > 0 ? 88 + (enviados / total) * 11 : 88;
        reportar(
          'upload',
          pct,
          `${formatarBytes(enviados)} de ${formatarBytes(total)}`
        );
      }
    );
    resultado.drive = drive;
    if (drive?.error) avisos.push(`google_drive: ${drive.error}`);
    if (drive?.md5_failed) {
      for (const warning of drive.md5_warnings || []) {
        avisos.push(`google_drive: ${warning}`);
      }
    }
    if (drive?.files) {
      const porNome = new Map(drive.files.map((item) => [item.name, item]));
      for (const file of manifesto.files) {
        const enviado = porNome.get(file.name);
        if (enviado) {
          file.link = enviado.link;
          file.md5_verified = enviado.md5_verified;
        }
      }
      fs.writeFileSync(manifestoPath, JSON.stringify(manifesto, null, 2));
    }
    reportar('done', 100, 'Backup concluído');
  } catch (error) {
    resultado.status = 'FAILURE';
    resultado.errorMessage = error.message;
    console.error(`ERRO CRITICO no backup: ${error.message}`);
  } finally {
    const escoposUnicos = Array.from(
      new Map(
        (escopos || []).map((escopo) => [
          `${escopo.environment}|${escopo.organizationId || 'global'}`,
          escopo,
        ])
      ).values()
    );
    if (escoposUnicos.length === 0) {
      escoposUnicos.push({
        environment: defaultEnvironment,
        organizationId: null,
      });
    }

    const destinoDrive = Boolean(resultado.drive?.uploaded);
    const temArquivoLocal = arquivos.some((arquivo) => {
      try {
        return fs.statSync(arquivo).size > 0;
      } catch {
        return false;
      }
    });
    const extras = {
      file_name:
        resultado.manifesto?.files?.[0]?.name ||
        (arquivos[0] ? path.basename(arquivos[0]) : nomePretendido),
      format: resultado.manifesto?.format || null,
      mode: opcoes.mode,
      size_bytes: resultado.manifesto?.files?.[0]?.size || null,
      sha256: resultado.manifesto?.files?.[0]?.sha256 || null,
      plaintext_size: resultado.manifesto?.files?.[0]?.plaintext_size || null,
      plaintext_sha256: resultado.manifesto?.files?.[0]?.plaintext_sha256 || null,
      encrypted: resultado.manifesto?.encryption?.enabled === true,
      encryption_key_id: resultado.manifesto?.encryption?.key_id || null,
      encryption_algorithm: resultado.manifesto?.encryption?.algorithm || null,
      schedule_id: meta?.schedule_id || null,
      schedule_name: meta?.schedule_name || null,
      files: resultado.manifesto?.files || [],
      manifest_file: resultado.manifesto
        ? path.basename(arquivos[arquivos.length - 1])
        : null,
      storage_files: resultado.manifesto?.storage?.files || 0,
      storage_bytes: resultado.manifesto?.storage?.bytes || 0,
      complete: resultado.complete,
      integrity_verified:
        resultado.status === 'SUCCESS' &&
        Boolean(resultado.manifesto?.integrity?.verified ?? resultado.integrity?.ok),
      integrity_checked_at:
        resultado.manifesto?.integrity?.checked_at ||
        resultado.integrity?.checked_at ||
        null,
      destinations: [
        ...(temArquivoLocal ? ['local'] : []),
        ...(destinoDrive ? ['google_drive'] : []),
      ],
      drive_verified:
        destinoDrive && resultado.drive?.md5_verified === true
          ? true
          : destinoDrive
          ? null
          : false,
      md5_checked: resultado.drive?.md5_checked || 0,
      md5_failed: resultado.drive?.md5_failed || 0,
      local_copy: infoCopiaLocal(pasta, arquivos),
      options: opcoes,
      origin: origem,
      warnings: avisos,
    };

    const mensagemLog =
      resultado.status === 'SUCCESS'
        ? `Backup ${opcoes.mode} ${extras.complete ? 'completo' : 'parcial'}: ${
            extras.file_name
          }${
            extras.storage_files
              ? ` + storage (${extras.storage_files} arquivo(s))`
              : ''
          }${
            extras.encrypted
              ? ` | cripto=${extras.encryption_algorithm}/${
                  extras.encryption_key_id || '?'
                }`
              : ''
          }${
            resultado.drive?.uploaded
              ? ` | drive=ok${
                  resultado.drive?.md5_failed
                    ? ` | md5_failed=${resultado.drive.md5_failed}`
                    : ' | md5=ok'
                }`
              : resultado.drive?.error
              ? ` | drive=failed ${resultado.drive.error}`
              : ''
          }${avisos.length ? ` | avisos: ${avisos.length}` : ''}`
        : resultado.errorMessage || 'Falha no backup';

    await Promise.all(
      escoposUnicos.map(async (escopo) => {
        const registradoEm = new Date().toISOString();
        await registrarStatus(
          escopo,
          resultado.status,
          resultado.errorMessage,
          resultado.drive,
          extras
        );
        await registrarLog(
          escopo,
          resultado.status,
          extras.file_name,
          mensagemLog,
          registradoEm
        );
        await registrarCatalogo(escopo, {
          id: `${Date.now()}-${escopo.environment}-${
            escopo.organizationId || 'global'
          }`,
          file_name: extras.file_name,
          status: resultado.status === 'SUCCESS' ? 'success' : 'error',
          message: mensagemLog,
          created_at: registradoEm,
          environment: escopo.environment,
          organization_id: escopo.organizationId,
          size_bytes: extras.size_bytes,
          sha256: extras.sha256,
          plaintext_size: extras.plaintext_size,
          plaintext_sha256: extras.plaintext_sha256,
          encrypted: extras.encrypted,
          encryption_key_id: extras.encryption_key_id,
          encryption_algorithm: extras.encryption_algorithm,
          schedule_id: extras.schedule_id,
          schedule_name: extras.schedule_name,
          integrity_verified: extras.integrity_verified,
          destinations: extras.destinations,
          type: origem,
          mode: opcoes.mode,
          drive_link: resultado.drive?.link || null,
          storage_files: extras.storage_files,
          storage_bytes: extras.storage_bytes,
        });
      })
    );

    if (resultado.status !== 'SUCCESS') {
      await enviarAlertaFalha(escopoPrincipal, opcoes, resultado);
    }

    backupEmAndamento = false;

    // Compara local x Drive ao fim de cada backup: o que foi feito sem login
    // (ou que faltou na nuvem) e enviado em seguida. Nao bloqueia o retorno.
    void sincronizarBackupsLocaisDrive('pos-backup');
  }

  return resultado;
}

/**
 * Grava o status na mesma chave/ambiente/empresa que originou o agendamento.
 * O onConflict precisa das tres colunas por causa da UNIQUE de system_settings.
 */
async function registrarStatus(escopo, status, errorMessage, drive, extras = {}) {
  const payload = {
    last_backup_date: new Date().toISOString(),
    status,
    error_message: errorMessage,
    ...extras,
    drive_uploaded: Boolean(drive && drive.uploaded),
    drive_file_id: (drive && drive.file_id) || null,
    drive_link: (drive && drive.link) || null,
    drive_error: (drive && drive.error) || null,
    drive_deleted_old: (drive && drive.deleted) || 0,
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

let processandoSolicitacao = false;

async function atualizarSolicitacao(row, value) {
  let query = supabase
    .from('system_settings')
    .update({ value, updated_at: new Date().toISOString() })
    .eq('key', 'backup_request')
    .eq('environment', row.environment);
  query = row.organization_id
    ? query.eq('organization_id', row.organization_id)
    : query.is('organization_id', null);

  const { error } = await query;
  if (error) console.error('Erro ao atualizar backup_request:', error.message);
}

async function criarSolicitacaoAgendada(escopos, opcoes, meta) {
  const principal = (escopos && escopos[0]) || {
    environment: defaultEnvironment,
    organizationId: null,
  };
  const environment = principal.environment || defaultEnvironment;
  const organizationId = principal.organizationId || null;

  let query = supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'backup_request')
    .eq('environment', environment);
  query = organizationId
    ? query.eq('organization_id', organizationId)
    : query.is('organization_id', null);
  const { data, error } = await query.maybeSingle();

  if (error) {
    console.error('Erro ao ler backup_request para agendamento:', error.message);
    return { created: false, reason: 'read_error' };
  }

  const atual = lerValorConfiguracao(data?.value);
  if (atual.status === 'pending' || atual.status === 'running') {
    return { created: false, reason: 'busy', status: atual.status };
  }

  const pedido = {
    requested_at: new Date().toISOString(),
    requested_by: meta.schedule_name
      ? `Agendamento: ${meta.schedule_name}`
      : 'Agendamento automático',
    mode: opcoes.mode,
    status: 'pending',
    options: opcoes,
    origin: 'scheduled',
    schedule_id: meta.schedule_id || null,
    schedule_name: meta.schedule_name || null,
    scheduled_for: meta.scheduled_for || null,
    schedule_mode: meta.schedule_mode || null,
    progress: {
      stage: 'queued',
      percent: 0,
      detail: meta.schedule_name
        ? `Agendado: ${meta.schedule_name}`
        : 'Backup agendado aguardando agente',
      updated_at: new Date().toISOString(),
    },
  };

  const { error: upsertError } = await supabase.from('system_settings').upsert(
    {
      key: 'backup_request',
      value: pedido,
      environment,
      organization_id: organizationId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key,environment,organization_id' }
  );

  if (upsertError) {
    console.error('Erro ao criar backup_request agendado:', upsertError.message);
    return { created: false, reason: 'write_error' };
  }

  return { created: true, environment, organizationId };
}

/**
 * Fila de backup sob demanda: a UI (celular/tablet inclusive) grava
 * backup_request.status = pending; o agente local pega, executa o pg_dump real
 * e devolve o resultado. Sem expor a maquina do cliente na internet.
 */
async function processarSolicitacaoBackup() {
  if (processandoSolicitacao || backupEmAndamento) return;
  processandoSolicitacao = true;

  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('value, environment, organization_id, updated_at')
      .eq('key', 'backup_request')
      .order('updated_at', { ascending: false })
      .limit(1);

    if (error || !data || !data[0]) return;

    const row = data[0];
    const pedido = lerValorConfiguracao(row.value);
    if (pedido.status !== 'pending') return;

    const environment = row.environment || defaultEnvironment;
    const organizationId = row.organization_id || null;
    const opcoes = normalizarOpcoesBackup(
      pedido.options || (await lerPreferenciasBackup(environment, organizationId))
    );

    const origemPedido = pedido.origin === 'scheduled' ? 'auto' : 'manual';
    let valorAtual = {
      ...pedido,
      status: 'running',
      started_at: new Date().toISOString(),
      agent: os.hostname(),
      options: opcoes,
      origin: pedido.origin || origemPedido,
      progress: {
        stage: 'prep',
        percent: 0,
        detail: pedido.schedule_name
          ? `Iniciando backup agendado (${pedido.schedule_name})`
          : 'Iniciando backup',
        updated_at: new Date().toISOString(),
      },
    };
    await atualizarSolicitacao(row, valorAtual);

    // Grava progresso no maximo a cada 2s para nao inundar o Supabase.
    let ultimoEnvio = 0;
    const reportar = (progresso) => {
      valorAtual = {
        ...valorAtual,
        progress: {
          ...progresso,
          updated_at: new Date().toISOString(),
        },
      };
      const agora = Date.now();
      if (agora - ultimoEnvio >= 2000) {
        ultimoEnvio = agora;
        void atualizarSolicitacao(row, valorAtual);
      }
    };

    const escopos = [{ environment, organizationId }];
    const maxTentativas = opcoes.retry_failures
      ? Math.max(1, opcoes.retry_limit)
      : 1;
    let resultado = null;
    let tentativas = 0;
    const requestedAt = pedido.requested_at || new Date().toISOString();
    const carimboPedido = carimboInicioBackup({
      requested_at: requestedAt,
      scheduled_for: pedido.scheduled_for || null,
    });

    for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
      tentativas = tentativa;
      if (tentativa > 1) {
        valorAtual = {
          ...valorAtual,
          message: `Re-tentando backup (${tentativa}/${maxTentativas})...`,
        };
        await atualizarSolicitacao(row, valorAtual);
        await atraso(5000);
      }
      resultado = await enfileirarBackup(
        escopos,
        opcoes,
        reportar,
        origemPedido,
        {
          requested_at: requestedAt,
          carimbo_backup: carimboPedido,
          schedule_id: pedido.schedule_id || null,
          schedule_name: pedido.schedule_name || null,
          scheduled_for: pedido.scheduled_for || null,
          schedule_mode: pedido.schedule_mode || null,
        }
      );
      if (resultado?.skipped) break;
      if (resultado?.status === 'SUCCESS') break;
    }

    if (resultado?.skipped) {
      await atualizarSolicitacao(row, {
        ...pedido,
        status: 'pending',
        message: 'Backup anterior em andamento; aguardando nova tentativa.',
      });
      return;
    }

    const sucesso = resultado?.status === 'SUCCESS';
    const progressoFinal = sucesso
      ? { stage: 'done', percent: 100, detail: 'Backup concluído' }
      : {
          stage: valorAtual.progress?.stage || 'error',
          percent: valorAtual.progress?.percent || 0,
          detail: resultado?.errorMessage || 'Backup interrompido',
        };

    const final = {
      ...valorAtual,
      status: sucesso ? 'done' : 'error',
      finished_at: new Date().toISOString(),
      message:
        resultado?.errorMessage ||
        (resultado?.drive?.uploaded
          ? `Backup ${opcoes.mode} enviado ao Google Drive${
              resultado.manifesto?.integrity?.verified
                ? ' (integridade verificada)'
                : ''
            }${resultado.drive?.md5_failed ? ' — MD5 divergente' : ''}.`
          : `Backup ${opcoes.mode} gerado${
              resultado?.manifesto?.integrity?.verified
                ? ' (integridade verificada)'
                : ''
            }; envio ao Drive pendente.`),
      file_name: resultado?.manifesto?.files?.[0]?.name || null,
      drive_link: resultado?.drive?.link || null,
      complete: Boolean(resultado?.complete),
      integrity_verified: Boolean(resultado?.manifesto?.integrity?.verified),
      integrity_checked_at:
        resultado?.manifesto?.integrity?.checked_at || null,
      drive_verified: resultado?.drive?.uploaded
        ? Boolean(resultado.drive.md5_verified)
        : false,
      md5_failed: resultado?.drive?.md5_failed || 0,
      mode: opcoes.mode,
      attempts: tentativas,
      progress: {
        ...progressoFinal,
        updated_at: new Date().toISOString(),
      },
      warnings: resultado?.warnings || [],
    };
    await atualizarSolicitacao(row, final);
  } catch (error) {
    console.error('ERRO ao processar solicitacao de backup:', error.message);
  } finally {
    processandoSolicitacao = false;
  }
}

let processandoKit = false;

async function atualizarKitRequest(row, value) {
  let query = supabase
    .from('system_settings')
    .update({ value, updated_at: new Date().toISOString() })
    .eq('key', 'backup_kit_request')
    .eq('environment', row.environment);
  query = row.organization_id
    ? query.eq('organization_id', row.organization_id)
    : query.is('organization_id', null);
  const { error } = await query;
  if (error) console.error('Erro ao atualizar backup_kit_request:', error.message);
}

function gerarScriptRestauracao(dumpName) {
  const temDump = Boolean(dumpName);
  return [
    'param(',
    '  [string]$DatabaseUrl = $env:DATABASE_URL,',
    '  [string]$EncryptionKey = $env:BACKUP_ENCRYPTION_KEY',
    ')',
    '$ErrorActionPreference = "Stop"',
    'Write-Host "InoveJuris - Kit de restauracao (AES-256-GCM)"',
    temDump
      ? 'if (-not $DatabaseUrl) { throw "Defina DATABASE_URL ou passe -DatabaseUrl." }'
      : '# Kit sem dump do banco.',
    'if (-not $EncryptionKey) {',
    '  $secure = Read-Host -AsSecureString "Cole a chave BACKUP_ENCRYPTION_KEY (base64, 32 bytes)"',
    '  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)',
    '  try { $EncryptionKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }',
    '  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }',
    '}',
    '$env:BACKUP_ENCRYPTION_KEY = $EncryptionKey',
    'if (-not (Get-Command node -ErrorAction SilentlyContinue)) {',
    '  throw "Node.js 18+ e necessario para descriptografar o kit."',
    '}',
    'Write-Host "Conferindo integridade dos arquivos criptografados (SHA-256)..."',
    'Get-Content (Join-Path $PSScriptRoot "CHECKSUMS.sha256") | ForEach-Object {',
    '  $line = $_.Trim()',
    '  if (-not $line) { return }',
    '  $parts = $line -split "\\s+", 2',
    '  $hash = $parts[0]; $file = $parts[1]',
    '  $path = Join-Path $PSScriptRoot $file',
    '  if (-not (Test-Path $path)) { throw "Arquivo ausente: $file" }',
    '  $actual = (Get-FileHash -Algorithm SHA256 -Path $path).Hash.ToLower()',
    '  if ($actual -ne $hash.ToLower()) { throw "Hash divergente: $file" }',
    '  Write-Host "OK: $file"',
    '}',
    '$tmp = Join-Path $env:TEMP ("inovejuris-restore-" + [guid]::NewGuid().ToString("N"))',
    'New-Item -ItemType Directory -Path $tmp | Out-Null',
    'Write-Host "Descriptografando em $tmp ..."',
    'Get-ChildItem -Path $PSScriptRoot -Filter *.enc | ForEach-Object {',
    '  $dest = Join-Path $tmp ($_.Name -replace "\\.enc$", "")',
    '  & node (Join-Path $PSScriptRoot "descriptografar.js") $_.FullName $dest',
    '  if ($LASTEXITCODE -ne 0) { throw "Falha ao descriptografar $($_.Name)" }',
    '}',
    temDump
      ? '$dumpPlain = Get-ChildItem -Path $tmp -Filter "*-completo.*" | Select-Object -First 1\n' +
        'if (-not $dumpPlain) { throw "Dump do banco nao encontrado no kit." }\n' +
        'Write-Host "Restaurando $($dumpPlain.Name) ..."\n' +
        'if ($dumpPlain.Extension -eq ".sql") {\n' +
        '  psql --dbname $DatabaseUrl -f $dumpPlain.FullName\n' +
        '} else {\n' +
        '  pg_restore --dbname $DatabaseUrl --no-owner --clean --if-exists $dumpPlain.FullName\n' +
        '}\n' +
        'if ($LASTEXITCODE -ne 0) { throw "Restauracao falhou." }'
      : '# Sem dump para restaurar.',
    '$globaisPlain = Get-ChildItem -Path $tmp -Filter "*-globais.sql" | Select-Object -First 1',
    'if ($globaisPlain) {',
    '  Write-Host "Aplicando globais/roles ..."',
    '  psql --dbname $DatabaseUrl -f $globaisPlain.FullName',
    '}',
    '$storagePlain = Get-ChildItem -Path $tmp -Filter "*-storage.zip" | Select-Object -First 1',
    'if ($storagePlain) {',
    '  Write-Host "Storage descriptografado em: $($storagePlain.FullName)"',
    '  Write-Host "Descompacte manualmente e apague o arquivo depois de usar."',
    '}',
    'if (Get-Variable dumpPlain -ErrorAction SilentlyContinue) { Remove-Item -Force $dumpPlain.FullName -ErrorAction SilentlyContinue }',
    'if ($globaisPlain) { Remove-Item -Force $globaisPlain.FullName -ErrorAction SilentlyContinue }',
    'Remove-Item Env:BACKUP_ENCRYPTION_KEY -ErrorAction SilentlyContinue',
    'Write-Host "Concluido. A chave nao foi gravada em disco."',
  ]
    .join('\r\n')
    .replace(/\\n/g, '\r\n');
}

function gerarScriptDescriptografia() {
  return [
    "const { createDecipheriv, createHash, hkdfSync } = require('crypto');",
    "const { Transform } = require('stream');",
    "const { pipeline } = require('stream/promises');",
    "const fs = require('fs');",
    "const path = require('path');",
    "const MAGIC = Buffer.from('IJBKP1\\n', 'ascii');",
    "const ALG = 'aes-256-gcm';",
    "const INFO = 'inovejuris-backup-v1';",
    '',
    'function chaveDeTexto(valor) {',
    '  if (typeof valor !== "string") return null;',
    '  const texto = valor.trim();',
    '  if (!texto) return null;',
    '  const buffer = /^[0-9a-fA-F]{64}$/.test(texto)',
    '    ? Buffer.from(texto, "hex")',
    '    : Buffer.from(texto, "base64");',
    '  return buffer.length === 32 ? buffer : null;',
    '}',
    '',
    'function chavePara(header) {',
    '  const keyring = process.env.BACKUP_ENCRYPTION_KEYS;',
    '  if (keyring) {',
    '    const parsed = JSON.parse(keyring);',
    '    const chave = chaveDeTexto(parsed[header.key_id]);',
    '    if (chave) return chave;',
    '  }',
    '  const unica = chaveDeTexto(process.env.BACKUP_ENCRYPTION_KEY);',
    '  if (unica) return unica;',
    '  throw new Error("Defina BACKUP_ENCRYPTION_KEY ou BACKUP_ENCRYPTION_KEYS.");',
    '}',
    '',
    'function lerCabecalho(arquivo) {',
    '  const fd = fs.openSync(arquivo, "r");',
    '  try {',
    '    const magic = Buffer.alloc(MAGIC.length);',
    '    fs.readSync(fd, magic, 0, magic.length, 0);',
    '    if (!magic.equals(MAGIC)) throw new Error("Arquivo nao esta criptografado no formato InoveJuris.");',
    '    const tamanho = Buffer.alloc(4);',
    '    fs.readSync(fd, tamanho, 0, 4, MAGIC.length);',
    '    const len = tamanho.readUInt32BE(0);',
    '    const headerBuf = Buffer.alloc(len);',
    '    fs.readSync(fd, headerBuf, 0, len, MAGIC.length + 4);',
    '    return { header: JSON.parse(headerBuf.toString("utf8")), headerBuf, dataOffset: MAGIC.length + 4 + len };',
    '  } finally { fs.closeSync(fd); }',
    '}',
    '',
    'class Decifra extends Transform {',
    '  constructor(key, iv, aad) {',
    '    super();',
    '    this.decipher = createDecipheriv(ALG, key, iv, { authTagLength: 16 });',
    '    this.decipher.setAAD(aad);',
    '    this.rest = Buffer.alloc(0);',
    '  }',
    '  _transform(chunk, _enc, cb) {',
    '    try {',
    '      this.rest = Buffer.concat([this.rest, chunk]);',
    '      if (this.rest.length <= 16) return cb();',
    '      const safe = this.rest.subarray(0, this.rest.length - 16);',
    '      this.rest = this.rest.subarray(this.rest.length - 16);',
    '      cb(null, this.decipher.update(safe));',
    '    } catch (e) { cb(e); }',
    '  }',
    '  _flush(cb) {',
    '    try {',
    '      if (this.rest.length !== 16) throw new Error("Arquivo criptografado truncado.");',
    '      this.decipher.setAuthTag(this.rest);',
    '      const final = this.decipher.final();',
    '      if (final.length) this.push(final);',
    '      cb();',
    '    } catch (e) { cb(e); }',
    '  }',
    '}',
    '',
    'function sha256(arquivo) {',
    '  return new Promise((resolve, reject) => {',
    '    const hash = createHash("sha256");',
    '    const stream = fs.createReadStream(arquivo);',
    '    stream.on("data", (chunk) => hash.update(chunk));',
    '    stream.on("error", reject);',
    '    stream.on("end", () => resolve(hash.digest("hex")));',
    '  });',
    '}',
    '',
    'async function main() {',
    '  const [, , entrada, saida] = process.argv;',
    '  if (!entrada || !saida) throw new Error("Uso: node descriptografar.js <arquivo.enc> <saida>");',
    '  const { header, headerBuf, dataOffset } = lerCabecalho(entrada);',
    '  const master = chavePara(header);',
    '  const salt = Buffer.from(header.salt, "base64");',
    '  const iv = Buffer.from(header.iv, "base64");',
    '  const key = Buffer.from(hkdfSync("sha256", master, salt, Buffer.from(INFO + ":" + header.key_id), 32));',
    '  const tmp = saida + ".partial";',
    '  try {',
    '    await pipeline(',
    '      fs.createReadStream(entrada, { start: dataOffset }),',
    '      new Decifra(key, iv, headerBuf),',
    '      fs.createWriteStream(tmp)',
    '    );',
    '    const hash = await sha256(tmp);',
    '    if (header.sha256 && String(header.sha256).toLowerCase() !== hash.toLowerCase()) {',
    '      throw new Error("Hash do conteudo descriptografado nao confere.");',
    '    }',
    '    fs.renameSync(tmp, saida);',
    '    console.log("OK: " + path.basename(saida));',
    '  } catch (e) {',
    '    try { fs.unlinkSync(tmp); } catch {}',
    '    throw e;',
    '  }',
    '}',
    '',
    'main().catch((e) => { console.error("ERRO:", e.message); process.exit(1); });',
  ].join('\n');
}

function gerarLeiaMe(carimbo, dumpName, arquivos) {
  return [
    'InoveJuris - Kit portatil de restauracao',
    '========================================',
    '',
    `Backup de origem: ${carimbo}`,
    `Arquivos: ${arquivos.join(', ')}`,
    '',
    'SEGURANCA / LGPD:',
    '- Todos os arquivos de dados estao criptografados com AES-256-GCM.',
    '- A chave NAO esta neste kit. Guarde BACKUP_ENCRYPTION_KEY no seu',
    '  gerenciador de senhas. Sem ela, nao existe restauracao possivel.',
    '- Nao envie a chave por e-mail, WhatsApp ou chat.',
    '- Depois de restaurar, apague os arquivos descriptografados temporarios.',
    '',
    'Conteudo:',
    '- banco (.dump.enc ou .sql.enc), globais, storage e manifesto;',
    '- CHECKSUMS.sha256 com o hash de cada arquivo criptografado;',
    '- descriptografar.js (Node.js 18+) e RESTAURAR.ps1.',
    '',
    'Como restaurar no Windows:',
    '1. Instale o PostgreSQL (cliente) e garanta pg_restore/psql no PATH.',
    '2. Instale Node.js 18+ (necessario para descriptografar).',
    '3. Defina DATABASE_URL (string de conexao do banco destino).',
    '4. Abra o PowerShell nesta pasta e rode:',
    '   powershell -ExecutionPolicy Bypass -File .\\RESTAURAR.ps1',
    '5. Informe a chave quando solicitado (ela nao e gravada em disco).',
    '',
    dumpName
      ? `O script confere os hashes, descriptografa e restaura ${dumpName} com --clean --if-exists.`
      : 'Este kit nao contem dump do banco; o storage sera apenas descriptografado.',
    '',
    'Atencao: restore sobrescreve dados. Faca um backup atual antes.',
  ].join('\r\n');
}

/**
 * Gera o kit portatil (.zip) a partir dos arquivos locais do agente, sobe ao
 * Drive e devolve o link. O pedido vem de backup_kit_request.
 */
/**
 * Deixa o manifesto seguro para sair da maquina: nada de caminhos do Storage,
 * URLs de conexao ou listas de arquivos pessoais. Mantem apenas o que ajuda a
 * conferir e restaurar o backup (hashes, tamanhos, criptografia e contagens).
 */
function sanitizarManifestoParaKit(manifesto) {
  if (!manifesto || typeof manifesto !== 'object') return null;
  const arquivos = Array.isArray(manifesto.files) ? manifesto.files : [];
  const integridade = Array.isArray(manifesto.integrity?.files)
    ? manifesto.integrity.files
    : [];
  return {
    version: manifesto.version || BACKUP_VERSION,
    created_at: manifesto.created_at || null,
    created_at_brt: manifesto.created_at_brt || null,
    environment: manifesto.environment || null,
    organization_id: manifesto.organization_id || null,
    format: manifesto.format || null,
    mode: manifesto.mode || null,
    origin: manifesto.origin || null,
    pg_dump_version: manifesto.pg_dump_version || null,
    server_version: manifesto.server_version || null,
    encryption: manifesto.encryption || null,
    integrity: {
      verified: Boolean(manifesto.integrity?.verified),
      checked_at: manifesto.integrity?.checked_at || null,
      files: integridade.map((item) => ({
        name: item.name,
        ok: Boolean(item.ok),
        size: item.size,
        sha256: item.sha256,
        plaintext_size: item.plaintext_size,
        plaintext_sha256: item.plaintext_sha256,
        encryption: item.encryption,
        checks: Array.isArray(item.checks)
          ? item.checks.map((check) => ({
              check: check.check,
              ok: Boolean(check.ok),
            }))
          : [],
      })),
    },
    files: arquivos.map((item) => ({
      name: item.name,
      size: item.size,
      sha256: item.sha256,
      plaintext_size: item.plaintext_size,
      plaintext_sha256: item.plaintext_sha256,
      encryption: item.encryption,
      integrity: item.integrity,
    })),
    storage: manifesto.storage
      ? {
          files: manifesto.storage.files,
          bytes: manifesto.storage.bytes,
          zip_size: manifesto.storage.zip_size,
          skipped: Boolean(manifesto.storage.skipped),
          encrypted: Boolean(manifesto.storage.encrypted),
          missing_files: manifesto.storage.missing_files || 0,
          entries_total: manifesto.storage.entries_total || 0,
          entries_truncated: Boolean(manifesto.storage.entries_truncated),
          integrity: manifesto.storage.integrity || 'unknown',
        }
      : null,
    warnings: Array.isArray(manifesto.warnings) ? manifesto.warnings : [],
  };
}

/**
 * Monta o kit portatil usando apenas artefatos criptografados. Se um backup
 * antigo ainda estiver em texto puro, ele e criptografado na hora e a copia
 * aberta e apagada, para o kit nunca sair com dados expostos.
 */
/**
 * Fecha a lacuna de backups antigos: qualquer artefato em texto puro que ainda
 * esteja no disco do agente e criptografado e apagado. Plaintext de 0 byte
 * nunca e criptografado: placeholder (e o .enc vazio dele) e removido e o
 * manifesto nao e reescrito como verificado se artefato esperado faltar ou
 * for placeholder. Manifestos legados sao reescritos sem caminhos do
 * Storage e com os metadados da nova criptografia.
 * Roda antes de agendar/processar qualquer backup, para nao competir com um
 * pg_dump em andamento.
 */
async function migrarBackupsLegados() {
  const pasta = pastaBackup();
  if (!fs.existsSync(pasta)) return;

  const keyring = carregarChavesCripto();
  const nomes = fs.readdirSync(pasta);
  const carimbos = new Set();
  for (const nome of nomes) {
    const carimbo = carimboDeNomeBackup(nome);
    if (carimbo) carimbos.add(carimbo);
  }
  if (carimbos.size === 0) return;

  if (!keyring.configured) {
    const temPlaintext = nomes.some((nome) =>
      REGEX_ARTEFATO_BACKUP_TEXTO_PURO.test(nome)
    );
    if (temPlaintext) {
      console.error(
        'ATENCAO LGPD: existem backups em texto puro no disco, mas a chave nao esta configurada. Rode "node scripts/backup-key.js init".'
      );
    }
    // Sem chave ainda dá para remover placeholder de 0 byte e rebaixar
    // manifesto que se diz verificado sem artefato; texto puro real fica
    // intocado e o conjunto não é marcado verificado.
  }

  // Placeholder: arquivo vazio ou .enc cujo cabeçalho diz plaintext de
  // 0 byte (ZIP vazio criptografado pela migração antiga, ex.: 296 bytes).
  const ehPlaceholderEnc = (enc) => {
    try {
      if (!fs.statSync(enc).size) return true;
      return Number(lerCabecalhoCripto(enc).header.size) === 0;
    } catch {
      return false;
    }
  };
  const encComPlaintextReal = (enc) => {
    try {
      return Number(lerCabecalhoCripto(enc).header.size) > 0;
    } catch {
      return false;
    }
  };

  for (const carimbo of carimbos) {
    const manifestoPath = path.join(pasta, `backup-${carimbo}-manifesto.json`);
    let atual = null;
    let manifestoIlegivel = false;
    if (fs.existsSync(manifestoPath)) {
      try {
        atual = JSON.parse(fs.readFileSync(manifestoPath, 'utf8'));
        if (!atual || typeof atual !== 'object' || Array.isArray(atual)) {
          atual = null;
          manifestoIlegivel = true;
        }
      } catch {
        manifestoIlegivel = true;
      }
    }
    const storageAtual =
      atual && atual.storage && typeof atual.storage === 'object'
        ? atual.storage
        : null;

    // Artefatos que o manifesto espera: lista dele (nome puro vira .enc) e
    // storage declarado como presente. Placeholder fora do esperado é só
    // removido; placeholder esperado impede o "verificado".
    const esperados = new Set();
    if (atual && Array.isArray(atual.files)) {
      for (const item of atual.files) {
        const nome = item && typeof item.name === 'string' ? item.name : '';
        const normalizado = REGEX_ARTEFATO_BACKUP_ENC.test(nome)
          ? nome
          : REGEX_ARTEFATO_BACKUP_TEXTO_PURO.test(nome)
            ? `${nome}.enc`
            : null;
        if (normalizado && carimboDeNomeBackup(normalizado) === carimbo) {
          esperados.add(normalizado);
        }
      }
    }
    if (
      storageAtual &&
      !storageAtual.skipped &&
      (Number(storageAtual.files) > 0 ||
        Number(storageAtual.zip_size) > 0 ||
        Number(storageAtual.bytes) > 0)
    ) {
      esperados.add(`backup-${carimbo}-storage.zip.enc`);
    }
    const ehEsperado = (nomeEnc) => esperados.size === 0 || esperados.has(nomeEnc);

    const problemas = [];
    if (manifestoIlegivel) problemas.push('manifesto_ilegivel');
    const migrados = [];

    for (const [tipo, extensao] of [
      ['completo', 'dump'],
      ['completo', 'sql'],
      ['globais', 'sql'],
      ['storage', 'zip'],
    ]) {
      const nomePlain = `backup-${carimbo}-${tipo}.${extensao}`;
      const nomeEnc = `${nomePlain}.enc`;
      const plain = path.join(pasta, nomePlain);
      const enc = `${plain}.enc`;
      const plainExiste = fs.existsSync(plain);
      const encExiste = fs.existsSync(enc);

      if (fs.existsSync(`${plain}.partial`) || fs.existsSync(`${enc}.partial`)) {
        if (ehEsperado(nomeEnc)) {
          problemas.push(`${nomeEnc}: arquivo_parcial_presente`);
        }
      }

      try {
        if (plainExiste && fs.statSync(plain).size === 0) {
          // Plaintext de 0 byte nunca é criptografado: é placeholder de
          // ZIP/dump que falhou. Remove ele e o .enc placeholder dele.
          fs.unlinkSync(plain);
          console.log(
            `[LGPD] Placeholder vazio removido sem criptografar: ${nomePlain}`
          );
          if (encExiste && ehPlaceholderEnc(enc)) {
            fs.unlinkSync(enc);
            console.log(`[LGPD] Placeholder criptografado removido: ${nomeEnc}`);
            if (ehEsperado(nomeEnc)) {
              problemas.push(`${nomeEnc}: plaintext_vazio_placeholder_removido`);
            }
          } else if (encExiste && encComPlaintextReal(enc)) {
            migrados.push(enc);
          } else if (ehEsperado(nomeEnc)) {
            problemas.push(`${nomeEnc}: plaintext_vazio_placeholder_removido`);
          }
          continue;
        }

        if (!plainExiste) {
          if (!encExiste) continue;
          if (ehPlaceholderEnc(enc)) {
            fs.unlinkSync(enc);
            console.log(`[LGPD] Placeholder criptografado removido: ${nomeEnc}`);
            if (ehEsperado(nomeEnc)) {
              problemas.push(`${nomeEnc}: placeholder_vazio_removido`);
            }
            continue;
          }
          if (!encComPlaintextReal(enc)) {
            if (ehEsperado(nomeEnc)) {
              problemas.push(`${nomeEnc}: cabecalho_criptografado_invalido`);
            }
            continue;
          }
          migrados.push(enc);
          continue;
        }

        // Texto puro real (> 0 byte): criptografa ou confere o .enc real.
        if (!keyring.configured) {
          throw new Error(
            'Criptografia nao configurada; o texto puro foi mantido.'
          );
        }
        if (!encExiste || fs.statSync(enc).size === 0 || ehPlaceholderEnc(enc)) {
          if (encExiste && ehPlaceholderEnc(enc)) {
            fs.unlinkSync(enc);
            console.log(
              `[LGPD] Placeholder criptografado removido para migrar o texto puro real: ${nomeEnc}`
            );
          }
          console.log(`[LGPD] Criptografando backup legado: ${nomePlain}`);
          await criptografarArquivo(plain, enc, {
            keyring,
            name: nomePlain,
          });
          if (!encComPlaintextReal(enc)) {
            throw new Error(
              `Arquivo ${nomeEnc} gerado sem conteudo; o texto puro foi mantido.`
            );
          }
        } else {
          const tipoIntegridade =
            extensao === 'zip'
              ? 'zip'
              : extensao === 'dump'
                ? 'dump-custom'
                : 'sql';
          const check = await verificarIntegridadeCripto(
            enc,
            tipoIntegridade,
            keyring
          );
          if (!check.ok || !(Number(check.plaintext_size) > 0)) {
            throw new Error(
              `Arquivo ${nomeEnc} nao passou na verificacao; o texto puro foi mantido.`
            );
          }
        }
        fs.unlinkSync(plain);
        migrados.push(enc);
      } catch (error) {
        console.error(`[LGPD] Falha ao migrar ${nomePlain}: ${error.message}`);
        if (ehEsperado(nomeEnc)) problemas.push(`${nomeEnc}: ${error.message}`);
      }
    }

    if (!fs.existsSync(manifestoPath)) continue;
    if (!atual) {
      console.error(
        `[LGPD] Manifesto ilegivel nao reescrito como verificado: ${path.basename(manifestoPath)}`
      );
      continue;
    }

    try {
      const jaSeguro =
        Number(atual.version) >= BACKUP_VERSION &&
        atual.encryption?.enabled === true &&
        storageAtual !== null &&
        !('entries' in storageAtual) &&
        !('missing' in storageAtual);

      // Mesmo manifesto novo pode ter sido gerado sem storage (modo banco).
      const semNadaSensivel =
        Number(atual.version) >= BACKUP_VERSION &&
        atual.encryption?.enabled === true &&
        !('database' in atual);

      const nomesMigrados = migrados.map((arquivo) => path.basename(arquivo));
      const faltantes = [...esperados].filter(
        (nome) => !nomesMigrados.includes(nome)
      );
      for (const faltante of faltantes) {
        if (!problemas.some((problema) => problema.startsWith(`${faltante}:`))) {
          problemas.push(`${faltante}: artefato_esperado_ausente`);
        }
      }
      const expectedOriginal = Number(atual.expected_files);
      const temExpectedOriginal =
        Number.isInteger(expectedOriginal) && expectedOriginal > 0;
      if (
        temExpectedOriginal &&
        expectedOriginal !== nomesMigrados.length + 1
      ) {
        problemas.push(
          `expected_files_divergente: esperado ${expectedOriginal}, presentes ${nomesMigrados.length + 1}`
        );
      }
      if (!keyring.configured && !jaSeguro && !semNadaSensivel) {
        problemas.push('chave_criptografia_nao_configurada');
      }

      // Verificado só com todo artefato esperado presente, sem placeholder
      // e sem problema: faltou artefato, o manifesto sai (ou volta a)
      // não verificado, preservando expected_files para a reconciliação
      // continuar barrando o conjunto incompleto.
      const integro =
        problemas.length === 0 && faltantes.length === 0 && migrados.length > 0;
      const expectedPreservado = temExpectedOriginal
        ? expectedOriginal
        : Math.max(
            esperados.size ? esperados.size + 1 : 0,
            nomesMigrados.length + 1
          );

      if ((jaSeguro || semNadaSensivel) && integro) continue;

      if (jaSeguro || semNadaSensivel) {
        const storageRebaixado = storageAtual
          ? {
              ...storageAtual,
              encrypted: nomesMigrados.some((nome) =>
                /storage\.zip\.enc$/.test(nome)
              ),
              integrity: 'unverified',
            }
          : atual.storage || null;
        if (storageRebaixado && typeof storageRebaixado === 'object') {
          delete storageRebaixado.entries;
          delete storageRebaixado.missing;
        }
        const rebaixado = {
          ...atual,
          expected_files: expectedPreservado,
          encryption: atual.encryption
            ? {
                ...atual.encryption,
                files: (Array.isArray(atual.encryption.files)
                  ? atual.encryption.files
                  : []
                ).filter((file) => nomesMigrados.includes(file?.name)),
              }
            : atual.encryption || null,
          integrity: {
            ...(atual.integrity || {}),
            verified: false,
            checked_at: new Date().toISOString(),
            files: (Array.isArray(atual.integrity?.files)
              ? atual.integrity.files
              : []
            )
              .filter((file) => nomesMigrados.includes(file?.name))
              .map((file) => ({ ...file, ok: false })),
          },
          files: (Array.isArray(atual.files) ? atual.files : [])
            .filter((file) => nomesMigrados.includes(file?.name))
            .map((file) => ({ ...file, integrity: 'unverified' })),
          storage: storageRebaixado,
          warnings: [
            ...(Array.isArray(atual.warnings) ? atual.warnings : []),
            `Migracao LGPD: conjunto nao verificado (${problemas.join('; ') || 'artefato esperado ausente ou placeholder'}).`,
          ],
        };
        fs.writeFileSync(manifestoPath, JSON.stringify(rebaixado, null, 2));
        console.log(
          `[LGPD] Manifesto rebaixado para nao verificado: ${path.basename(manifestoPath)} (${problemas.join('; ')})`
        );
        continue;
      }

      const files = [];
      const integrityFiles = [];
      for (const enc of migrados) {
        const { header } = lerCabecalhoCripto(enc);
        if (!(Number(header.size) > 0)) {
          problemas.push(
            `${path.basename(enc)}: plaintext_vazio_placeholder_removido`
          );
          continue;
        }
        const info = {
          name: path.basename(enc),
          size: fs.statSync(enc).size,
          sha256: await sha256Arquivo(enc),
          plaintext_size: header.size,
          plaintext_sha256: header.sha256,
          encryption: {
            algorithm: header.alg,
            key_id: header.key_id,
            iv: header.iv,
            salt: header.salt,
            version: header.v,
          },
          integrity: integro ? 'verified' : 'unverified',
        };
        files.push(info);
        integrityFiles.push({
          ...info,
          ok: integro,
          checks: [
            { check: 'encryption_header', ok: true },
            { check: 'sha256_ciphertext', ok: true },
            { check: 'decrypt', ok: integro },
          ],
        });
      }
      const integroFinal = integro && files.length === migrados.length;

      const storageMigrado = nomesMigrados.some((nome) =>
        /storage\.zip\.enc$/.test(nome)
      );
      const storageSeguro = storageAtual
        ? {
            files: storageAtual.files || 0,
            bytes: storageAtual.bytes || 0,
            zip_size: storageAtual.zip_size || null,
            skipped: Boolean(storageAtual.skipped),
            encrypted: storageMigrado,
            missing_files: storageAtual.missing_files || 0,
            entries_total: storageAtual.entries_total || 0,
            entries_truncated: Boolean(storageAtual.entries_truncated),
            integrity:
              integroFinal && storageMigrado ? 'verified' : 'unverified',
          }
        : null;

      const novo = {
        version: BACKUP_VERSION,
        created_at: atual.created_at || new Date().toISOString(),
        created_at_brt: atual.created_at_brt || carimbo,
        environment: atual.environment || null,
        organization_id: atual.organization_id || null,
        format: atual.format || null,
        mode: atual.mode || 'completo',
        origin: 'migracao-lgpd',
        encryption: {
          enabled: files.length > 0,
          algorithm: BACKUP_CRYPTO_ALG,
          key_id: files.length > 0 ? keyring.activeKeyId : null,
          files: files.map((file) => ({
            name: file.name,
            key_id: file.encryption.key_id,
            algorithm: file.encryption.algorithm,
          })),
        },
        integrity: {
          verified: integroFinal,
          checked_at: new Date().toISOString(),
          files: integrityFiles,
        },
        files,
        expected_files: expectedPreservado,
        storage: storageSeguro,
        warnings: [
          'Manifesto legado migrado para o formato criptografado; caminhos do Storage removidos.',
          ...(integroFinal
            ? []
            : [`Conjunto nao verificado: ${problemas.join('; ')}`]),
        ],
      };

      fs.writeFileSync(manifestoPath, JSON.stringify(novo, null, 2));
      console.log(
        `[LGPD] Manifesto reescrito ${integroFinal ? 'verificado' : 'NAO verificado'}: ${path.basename(manifestoPath)}`
      );
    } catch (error) {
      console.error(
        `[LGPD] Falha ao sanitizar ${path.basename(manifestoPath)}: ${error.message}`
      );
    }
  }
}
async function processarSolicitacaoKit() {
  if (processandoKit || backupEmAndamento) return;
  processandoKit = true;

  let row = null;
  let pedido = null;
  let iniciado = null;

  try {
    const { data, error } = await supabase
      .from('system_settings')
      .select('value, environment, organization_id, updated_at')
      .eq('key', 'backup_kit_request')
      .order('updated_at', { ascending: false })
      .limit(1);

    if (error || !data || !data[0]) return;
    row = data[0];
    pedido = lerValorConfiguracao(row.value);
    if (pedido.status !== 'pending') return;

    iniciado = {
      ...pedido,
      status: 'running',
      started_at: new Date().toISOString(),
      agent: os.hostname(),
      message: 'Gerando kit portatil...',
    };
    await atualizarKitRequest(row, iniciado);

    const pasta = pastaBackup();
    const origem =
      typeof pedido.source_file === 'string'
        ? path.basename(pedido.source_file)
        : null;
    let carimbo = origem ? carimboDeNomeBackup(origem) : null;
    if (!carimbo) {
      const ultimo = ultimoBackupLocal();
      if (ultimo?.file) carimbo = carimboDeNomeBackup(ultimo.file);
    }
    if (!carimbo) {
      throw new Error('Nenhum backup local encontrado para montar o kit.');
    }

    const keyring = carregarChavesCripto();
    if (!keyring.configured) {
      throw new Error(
        'Criptografia nao configurada. O kit nao pode ser gerado sem a chave BACKUP_ENCRYPTION_KEY.'
      );
    }

    // Prefere sempre a versao .enc; se so existir o legado em texto puro,
    // criptografa antes de incluir e apaga o original.
    const localizarArtefato = async (tipo, extensao) => {
      const criptografado = path.join(
        pasta,
        `backup-${carimbo}-${tipo}.${extensao}.enc`
      );
      if (fs.existsSync(criptografado)) return criptografado;

      const legado = path.join(pasta, `backup-${carimbo}-${tipo}.${extensao}`);
      if (!fs.existsSync(legado)) return null;

      console.log(
        `Criptografando artefato legado para o kit: ${path.basename(legado)}`
      );
      await criptografarArquivo(legado, criptografado, {
        keyring,
        name: path.basename(legado),
      });
      try {
        fs.unlinkSync(legado);
      } catch {
        // o ciphertext ja existe; o texto puro nao deve permanecer
      }
      return criptografado;
    };

    const candidatos = [];
    const vistos = new Set();
    const adicionar = (arquivo) => {
      if (!arquivo || vistos.has(arquivo)) return;
      vistos.add(arquivo);
      candidatos.push(arquivo);
    };

    for (const [tipo, extensao] of [
      ['completo', 'dump'],
      ['completo', 'sql'],
      ['globais', 'sql'],
      ['storage', 'zip'],
    ]) {
      adicionar(await localizarArtefato(tipo, extensao));
    }

    if (candidatos.length === 0) {
      throw new Error(
        `Arquivos do backup ${carimbo} nao encontrados em ${pasta}.`
      );
    }

    const manifestoPath = path.join(
      pasta,
      `backup-${carimbo}-manifesto.json`
    );
    let manifestoSanitizado = null;
    if (fs.existsSync(manifestoPath)) {
      try {
        const bruto = JSON.parse(fs.readFileSync(manifestoPath, 'utf8'));
        manifestoSanitizado = sanitizarManifestoParaKit(bruto);
      } catch (error) {
        console.error(
          `Aviso: manifesto ${path.basename(manifestoPath)} ilegivel: ${error.message}`
        );
      }
    }
    if (!manifestoSanitizado) {
      manifestoSanitizado = sanitizarManifestoParaKit({
        version: BACKUP_VERSION,
        created_at: new Date().toISOString(),
        created_at_brt: carimbo,
        environment: row.environment || defaultEnvironment,
        organization_id: row.organization_id || null,
        encryption: {
          enabled: true,
          algorithm: BACKUP_CRYPTO_ALG,
          key_id: keyring.activeKeyId,
        },
        files: [],
        warnings: ['Manifesto original ausente; gerado a partir dos arquivos do kit.'],
      });
    }
    const manifestName = `backup-${carimbo}-manifesto.json`;
    const manifestoBuf = Buffer.from(
      JSON.stringify(manifestoSanitizado, null, 2),
      'utf8'
    );

    const nomes = [
      ...candidatos.map((arquivo) => path.basename(arquivo)),
      manifestName,
    ];
    const dumpName =
      nomes.find((nome) =>
        /completo\.(dump|sql)(\.enc)?$/.test(nome)
      ) || '';

    // O hash e do proprio arquivo que vai no kit (ciphertext).
    const linhasHash = [];
    for (const arquivo of candidatos) {
      linhasHash.push(`${await sha256Arquivo(arquivo)}  ${path.basename(arquivo)}`);
    }
    linhasHash.push(
      `${crypto.createHash('sha256').update(manifestoBuf).digest('hex')}  ${manifestName}`
    );

    const kitName = `kit-${carimbo}.zip`;
    const kitPath = path.join(pasta, kitName);

    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(kitPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });
      let finalizado = false;
      output.on('close', () => {
        if (!finalizado) {
          finalizado = true;
          resolve();
        }
      });
      output.on('error', reject);
      archive.on('error', reject);
      archive.pipe(output);
      for (const arquivo of candidatos) {
        archive.file(arquivo, { name: path.basename(arquivo) });
      }
      archive.append(manifestoBuf, {
        name: manifestName,
      });
      archive.append(`${linhasHash.join('\n')}\n`, {
        name: 'CHECKSUMS.sha256',
      });
      archive.append(gerarScriptRestauracao(dumpName), {
        name: 'RESTAURAR.ps1',
      });
      archive.append(gerarScriptDescriptografia(), {
        name: 'descriptografar.js',
      });
      archive.append(gerarLeiaMe(carimbo, dumpName, nomes), {
        name: 'LEIA-ME.txt',
      });
      archive.finalize();
    });

    const drive = await enviarArquivosParaDrive(
      [kitPath],
      row.environment || defaultEnvironment,
      row.organization_id || null,
      { upload_drive: true, retention: 'gfs' },
      null
    );

    const final = {
      ...iniciado,
      status: 'done',
      finished_at: new Date().toISOString(),
      message: drive.uploaded
        ? 'Kit criptografado gerado e enviado ao Google Drive.'
        : 'Kit criptografado gerado, mas o envio ao Drive falhou.',
      kit_name: kitName,
      kit_link: drive.link || null,
      size_bytes: fs.statSync(kitPath).size,
      encrypted: true,
      encryption_algorithm: BACKUP_CRYPTO_ALG,
      encryption_key_id: keyring.activeKeyId,
      error: drive.uploaded ? null : drive.error || null,
    };
    await atualizarKitRequest(row, final);
  } catch (error) {
    console.error('ERRO ao gerar kit portatil:', error.message);
    if (row && (pedido || iniciado)) {
      await atualizarKitRequest(row, {
        ...(iniciado || pedido),
        status: 'error',
        finished_at: new Date().toISOString(),
        message: error.message,
        error: error.message,
      });
    }
  } finally {
    processandoKit = false;
  }
}

async function registrarHeartbeatAgente() {
  try {
    await supabase.from('system_settings').upsert(
      {
        key: 'backup_agent',
        value: {
          status: 'online',
          hostname: os.hostname(),
          last_seen: new Date().toISOString(),
          version: BACKUP_VERSION,
          platform: process.platform,
          backup_running: backupEmAndamento,
          local_backup: ultimoBackupLocal(),
        },
        environment: defaultEnvironment,
        organization_id: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key,environment,organization_id' }
    );
  } catch (error) {
    console.error('Aviso: heartbeat do agente falhou:', error.message);
  }
}

// Uma unica instancia por maquina; evita backups concorrentes.
garantirInstanciaUnica();

async function iniciarAgente() {
  // Primeiro fecha a lacuna LGPD dos backups antigos, depois comeca a agendar.
  await migrarBackupsLegados();

  // Verifica agendamentos a cada 1 minuto.
  setInterval(agendarBackups, 60000);

  // Fila de backup sob demanda (UI/celular). Consulta a cada 30 segundos.
  setInterval(processarSolicitacaoBackup, 30000);
  // Kit portatil de restauracao: consulta a cada 15 segundos.
  setInterval(processarSolicitacaoKit, 15000);
  setInterval(registrarHeartbeatAgente, 30000);
  // Reconciliacao local x Drive a cada 5 minutos: apos o login/reconexao do
  // Google, os backups locais que ficaram de fora sobem automaticamente.
  setInterval(() => void sincronizarBackupsLocaisDrive('periodico'), 5 * 60 * 1000);

  console.log(
    'Agente de Backup (InoveJuris) iniciado. Ambiente padrao:',
    defaultEnvironment
  );
  void registrarHeartbeatAgente();
  void agendarBackups();
  void processarSolicitacaoBackup();
  void processarSolicitacaoKit();
  void sincronizarBackupsLocaisDrive('inicio');
}

void iniciarAgente();
