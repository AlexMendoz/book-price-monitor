const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { backupAge, backupDatabase, retentionMs, validateBackup } = require('./support.cjs');

const config = path.join(os.homedir(), '.config/book-price-monitor/rclone.conf');
const remote = 'books:book-price-monitor';
const latest = remote + '/latest/prices.db';
const archive = remote + '/backups';

function rclone(args, input, configFile = config) {
  // systemd does not necessarily include ~/.local/bin in PATH.
  const local = path.join(os.homedir(), '.local/bin/rclone');
  const interactive = args[0] === 'config';
  const result = spawnSync(fs.existsSync(local) ? local : 'rclone', [
    '--config', configFile, '--retries', '3', '--contimeout', '10s', '--timeout', '30s', ...args,
  ], { input, encoding: 'utf8', stdio: interactive ? 'inherit' : 'pipe', timeout: interactive ? 600000 : 120000 });
  if (result.error?.code === 'ENOENT') throw new Error('Instala rclone antes de conectar Drive.');
  if (result.error || result.status !== 0) {
    throw new Error(`Rclone: fallo en ${args[0]} (${result.error?.code || result.status}). Revisa la conexion y la autorizacion de Google.`);
  }
  return result.stdout;
}

function setup(jsonPath, target = config, run = rclone) {
  if (!jsonPath) throw new Error([
    'Crea un cliente de escritorio en https://console.cloud.google.com/auth/overview/personal',
    'Habilita Google Drive API en el proyecto personal y descarga el JSON fuera del repositorio.',
    'Uso: npm run drive:setup -- /ruta/book-price-monitor-personal.json',
  ].join('\n'));
  let credentials;
  try { credentials = JSON.parse(fs.readFileSync(jsonPath, 'utf8')).installed; }
  catch { throw new Error('No se pudo leer el JSON de Google.'); }
  const { client_id, client_secret } = credentials || {};
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client_id) || !/^[\w-]+$/.test(client_secret || '')) {
    throw new Error('Se requiere un cliente OAuth de escritorio de Google.');
  }
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = target + '.' + randomUUID();
  try {
    // Keep OAuth secrets out of command arguments, job logs and the checkout.
    fs.writeFileSync(temp, `[books]\ntype = drive\nscope = drive.file\nclient_id = ${client_id}\nclient_secret = ${client_secret}\n`, { mode: 0o600, flag: 'wx' });
    console.log('Autoriza en el navegador (y) con la cuenta que creo el proyecto personal. Para Mi unidad, responde n a Shared Drive.');
    run(['config', 'reconnect', 'books:'], undefined, temp);
    if (!/^token\s*=\s*.+/m.test(fs.readFileSync(temp, 'utf8'))) throw new Error('Autorizacion de Google incompleta.');
    // Consent can succeed even when the Drive API is disabled in the new project.
    try { run(['lsf', 'books:', '--dirs-only', '--max-depth', '1'], undefined, temp); }
    catch (error) {
      throw new Error(`${error.message} Comprueba Google Drive API en el proyecto personal: https://console.cloud.google.com/apis/library/drive.googleapis.com`);
    }
    fs.chmodSync(temp, 0o600);
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
    fs.rmSync(temp + '.old', { force: true });
  }
  console.log('Acceso a Google Drive comprobado. No se ha subido la base.');
}

function createDrive(folder, run = rclone) {
  const pending = path.join(folder, 'drive-pending');
  return {
    async queue(database) {
      if (!await backupDatabase(database, pending, true)) throw new Error('No existe la base de libros.');
    },
    flush() {
      if (!fs.existsSync(pending)) return;
      const names = fs.readdirSync(pending).filter(name => backupAge(name) < retentionMs).sort();
      if (!names.length) return;
      for (const name of names) validateBackup(path.join(pending, name), true);
      run(['copy', pending, archive, '--checksum', '--files-from-raw', '-'], names.join('\n'));
      run(['copyto', path.join(pending, names.at(-1)), latest, '--checksum', '--update']);
      // Only rotate our own dated files, never latest or unrelated Drive files.
      const expired = run(['lsf', archive, '--files-only', '--max-depth', '1'])
        .split('\n').filter(name => backupAge(name) >= retentionMs);
      if (expired.length) run(['delete', archive, '--files-from-raw', '-'], expired.join('\n'));
      for (const name of names) fs.unlinkSync(path.join(pending, name));
      console.log(`Google Drive actualizado: ${names.length} respaldo(s), retencion de 15 dias.`);
    },
    download() {
      const dir = path.join(folder, 'downloads');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `prices-${randomUUID()}.db`);
      try {
        run(['copyto', latest, file + '.tmp', '--checksum']);
        validateBackup(file + '.tmp', true);
        fs.chmodSync(file + '.tmp', 0o600);
        fs.renameSync(file + '.tmp', file);
      } finally { fs.rmSync(file + '.tmp', { force: true }); }
      console.log('Copia validada, sin reemplazar la base local:', file);
      return file;
    },
  };
}

async function main() {
  const root = path.resolve(__dirname, '../..');
  const folder = path.join(root, '.automation');
  const action = process.argv[2];
  if (action === 'setup') return setup(process.argv[3]);
  if (!fs.existsSync(config)) throw new Error('Primero ejecuta npm run drive:setup -- /ruta/cliente-oauth.json');
  const drive = createDrive(folder);
  if (action === 'download') return drive.download();
  if (!['backup', 'retry'].includes(action)) throw new Error('Accion de Drive invalida.');
  require('dotenv').config({ path: path.join(root, '.env.local') });
  require('dotenv').config({ path: path.join(root, '.env') });
  const database = path.resolve(root, process.env.DATABASE_URL || 'data/prices.db');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const lock = path.join(folder, 'run.lock');
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  try {
    if (action === 'backup') {
      if (fs.existsSync(database + '.job-lock')) throw new Error('Hay un job pendiente. Espera a que termine.');
      await drive.queue(database);
    }
    drive.flush();
  } finally { fs.unlinkSync(lock); }
}

module.exports = { setup, createDrive, config };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
