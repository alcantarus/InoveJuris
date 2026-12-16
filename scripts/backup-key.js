#!/usr/bin/env node
/**
 * Gestao da chave mestra de backup (LGPD).
 *
 * A chave NUNCA e impressa. Este script apenas grava/lê o `.env.local` e
 * mostra o `key_id` e um fingerprint publico (SHA-256 truncado), suficiente
 * para conferir qual chave esta ativa sem expor o segredo.
 *
 * Uso (na raiz do projeto, na maquina do agente):
 *   node scripts/backup-key.js init
 *   node scripts/backup-key.js fingerprint
 *   node scripts/backup-key.js rotate --id k2
 *
 * Opcoes:
 *   --force        no `init`, substitui uma chave existente
 *   --env <path>   caminho alternativo do arquivo de ambiente
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ALG = 'aes-256-gcm';
const HKDF_INFO = 'inovejuris-backup-v1';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item.startsWith('--')) {
      const [key, inline] = item.slice(2).split('=');
      if (inline !== undefined) {
        args[key] = inline;
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        args[key] = argv[i + 1];
        i += 1;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(item);
    }
  }
  return args;
}

function envPath(args) {
  return args.env ? path.resolve(args.env) : path.join(ROOT, '.env.local');
}

function readLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/);
}

function readEnvValue(lines, key) {
  const prefix = `${key}=`;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!trimmed.startsWith(prefix)) continue;
    let value = trimmed.slice(prefix.length).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return null;
}

function upsert(lines, key, value) {
  const prefix = `${key}=`;
  const next = [];
  let found = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('#') && trimmed.startsWith(prefix)) {
      if (!found) {
        next.push(`${key}=${value}`);
        found = true;
      }
      continue;
    }
    next.push(line);
  }
  if (!found) {
    while (next.length && next[next.length - 1].trim() === '') next.pop();
    next.push(`${key}=${value}`);
  }
  return next;
}

function remove(lines, key) {
  const prefix = `${key}=`;
  return lines.filter((line) => {
    const trimmed = line.trim();
    return trimmed.startsWith('#') || !trimmed.startsWith(prefix);
  });
}

function writeLines(file, lines) {
  const body = `${lines.join('\n').replace(/\n+$/, '')}\n`;
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows pode nao suportar chmod; o arquivo ja esta no perfil do usuario
  }
}

function keyFromText(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  const buffer = /^[0-9a-fA-F]{64}$/.test(text)
    ? Buffer.from(text, 'hex')
    : Buffer.from(text, 'base64');
  return buffer.length === 32 ? buffer : null;
}

function fingerprint(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
}

function loadKeyring(lines) {
  const keys = new Map();
  const raw = readEnvValue(lines, 'BACKUP_ENCRYPTION_KEYS');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [id, value] of Object.entries(parsed)) {
          const key = keyFromText(value);
          if (key) keys.set(String(id), key);
        }
      }
    } catch {
      throw new Error('BACKUP_ENCRYPTION_KEYS no .env.local nao e um JSON valido.');
    }
  }
  const single = keyFromText(readEnvValue(lines, 'BACKUP_ENCRYPTION_KEY'));
  const activeId = readEnvValue(lines, 'BACKUP_ENCRYPTION_KEY_ID') || 'k1';
  if (single) keys.set(activeId, single);
  return { keys, activeId };
}

function selfTest(master) {
  // Garante que a chave realmente funciona para o formato usado pelo agente.
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = Buffer.from(
    crypto.hkdfSync('sha256', master, salt, Buffer.from(`${HKDF_INFO}:k1`), 32)
  );
  const cipher = crypto.createCipheriv(ALG, key, iv, { authTagLength: 16 });
  const plaintext = Buffer.from('inovejuris-backup-key-self-test');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const decipher = crypto.createDecipheriv(ALG, key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  const roundtrip = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  if (!roundtrip.equals(plaintext)) {
    throw new Error('Auto-teste de criptografia falhou.');
  }
}

function newKey() {
  return crypto.randomBytes(32).toString('base64');
}

function init(args) {
  const file = envPath(args);
  const lines = readLines(file);
  const existingSingle = readEnvValue(lines, 'BACKUP_ENCRYPTION_KEY');
  const existingRing = readEnvValue(lines, 'BACKUP_ENCRYPTION_KEYS');

  if ((existingSingle || existingRing) && !args.force) {
    console.log('Ja existe chave de backup configurada. Nada foi alterado.');
    console.log('Use "fingerprint" para conferir ou "rotate --id <novo_id>" para rotacionar.');
    return 0;
  }

  const keyId = String(args.id || 'k1').trim() || 'k1';
  const key = newKey();
  let next = lines;
  if (args.force) {
    next = remove(next, 'BACKUP_ENCRYPTION_KEY');
    next = remove(next, 'BACKUP_ENCRYPTION_KEYS');
  }
  next = upsert(next, 'BACKUP_ENCRYPTION_KEY_ID', keyId);
  next = upsert(next, 'BACKUP_ENCRYPTION_KEY', key);
  next = remove(next, 'BACKUP_ENCRYPTION_KEYS');
  writeLines(file, next);

  const buffer = keyFromText(key);
  selfTest(buffer);
  console.log('Chave de backup criada.');
  console.log(`Arquivo: ${file}`);
  console.log(`key_id: ${keyId}`);
  console.log(`fingerprint: ${fingerprint(buffer)}`);
  console.log('');
  console.log('Guarde a chave no gerenciador de senhas da empresa.');
  console.log('Sem ela NAO existe restauracao. Ela nunca deve ir para o chat.');
  return 0;
}

function fingerprintCommand(args) {
  const file = envPath(args);
  const lines = readLines(file);
  const { keys, activeId } = loadKeyring(lines);
  if (keys.size === 0) {
    console.error('Nenhuma chave configurada. Rode "node scripts/backup-key.js init".');
    return 1;
  }
  const active = keys.get(activeId) || [...keys.values()][0];
  selfTest(active);
  console.log(`Arquivo: ${file}`);
  console.log(`key_id ativo: ${activeId}`);
  console.log(`fingerprint: ${fingerprint(active)}`);
  console.log(`chaves no chaveiro: ${keys.size} (${[...keys.keys()].join(', ')})`);
  return 0;
}

function rotate(args) {
  const file = envPath(args);
  const lines = readLines(file);
  const { keys } = loadKeyring(lines);
  if (keys.size === 0) {
    console.error('Nenhuma chave configurada. Rode "init" primeiro.');
    return 1;
  }

  let newId = String(args.id || '').trim();
  if (!newId) {
    let index = keys.size + 1;
    while (keys.has(`k${index}`)) index += 1;
    newId = `k${index}`;
  }
  if (keys.has(newId)) {
    console.error(`O key_id "${newId}" ja existe. Escolha outro com --id.`);
    return 1;
  }

  const key = newKey();
  const ring = {};
  for (const [id, value] of keys.entries()) ring[id] = value.toString('base64');
  ring[newId] = key;

  let next = lines;
  next = upsert(next, 'BACKUP_ENCRYPTION_KEY_ID', newId);
  next = upsert(next, 'BACKUP_ENCRYPTION_KEY', key);
  next = upsert(next, 'BACKUP_ENCRYPTION_KEYS', JSON.stringify(ring));
  writeLines(file, next);

  const buffer = keyFromText(key);
  selfTest(buffer);
  console.log('Rotacao concluida. A chave nova sera usada nos proximos backups.');
  console.log(`key_id ativo: ${newId}`);
  console.log(`fingerprint: ${fingerprint(buffer)}`);
  console.log(`chaves preservadas: ${keys.size + 1} (backups antigos continuam restauraveis)`);
  return 0;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  try {
    if (command === 'init') return init(args);
    if (command === 'fingerprint') return fingerprintCommand(args);
    if (command === 'rotate') return rotate(args);
    console.log('Uso: node scripts/backup-key.js <init|fingerprint|rotate> [--id k2] [--force]');
    return 1;
  } catch (error) {
    console.error(`ERRO: ${error.message}`);
    return 1;
  }
}

process.exitCode = main();
