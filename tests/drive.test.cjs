const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const { setup, createDrive } = require('../scripts/automation/drive.cjs');
const { backupAge, retentionMs } = require('../scripts/automation/support.cjs');

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-drive-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const expired = 'prices-2000-01-01T00-00-00.000Z-00000000-0000-0000-0000-000000000000.db';

test('retention is 15 elapsed days, not a number of jobs', () => {
  const cutoff = Date.parse('2000-01-16T00:00:00.000Z');
  assert.equal(backupAge(expired, cutoff), retentionMs);
  assert.ok(backupAge(expired, cutoff - 1) < retentionMs);
  for (const name of ['prices.db', '../' + expired, expired + '.tmp', 'prices-other.db']) {
    assert.ok(Number.isNaN(backupAge(name)));
  }
});

test('OAuth uses file scope, no secrets in argv and retains the old config on cancellation', t => {
  const dir = workspace(t);
  const json = path.join(dir, 'client.json'), target = path.join(dir, 'rclone.conf');
  fs.writeFileSync(json, JSON.stringify({ installed: { client_id: 'test.apps.googleusercontent.com', client_secret: 'test-secret' } }));
  fs.writeFileSync(target, 'previous');
  assert.throws(() => setup(json, target, () => {}), /incompleta/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'previous');
  assert.throws(() => setup(json, target, (args, _input, temp) => {
    if (args[0] === 'config') fs.appendFileSync(temp, 'token = fake\n');
    else throw new Error('API disabled');
  }), /Google Drive API/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'previous');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['client.json', 'rclone.conf']);
  let checked = false;
  setup(json, target, (args, _input, temp) => {
    if (args[0] === 'lsf') {
      assert.deepEqual(args, ['lsf', 'books:', '--dirs-only', '--max-depth', '1']);
      assert.notEqual(temp, target);
      assert.match(fs.readFileSync(temp, 'utf8'), /token = fake/);
      checked = true;
      return;
    }
    assert.deepEqual(args, ['config', 'reconnect', 'books:']);
    assert.match(fs.readFileSync(temp, 'utf8'), /^scope = drive\.file$/m);
    fs.appendFileSync(temp, 'token = fake\n');
  });
  assert.ok(checked);
  assert.equal(fs.statSync(target).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(target, 'utf8'), /token = fake/);
});

test('only verified book snapshots are queued; failed uploads retry before scoped cleanup', async t => {
  const dir = workspace(t), database = path.join(dir, 'prices.db');
  const db = new Database(database);
  t.after(() => db.close());
  db.exec('CREATE TABLE price_snapshots(price INTEGER)');
  const calls = [];
  let offline = true;
  const drive = createDrive(dir, (args, input) => {
    calls.push([args, input]);
    if (offline && args[0] === 'copyto') throw new Error('offline');
    if (args[0] === 'lsf') return [expired, 'prices.db', 'unrelated.db', 'sub/' + expired].join('\n');
  });
  await assert.rejects(drive.queue(database), /vacio/);
  const pending = path.join(dir, 'drive-pending');
  assert.deepEqual(fs.readdirSync(pending), []);
  db.exec('INSERT INTO price_snapshots VALUES(10)');
  await drive.queue(database);
  assert.throws(() => drive.flush(), /offline/);
  const [first] = fs.readdirSync(pending);
  assert.ok(first);
  assert.equal(calls.length, 2);
  offline = false;
  db.exec('INSERT INTO price_snapshots VALUES(20)');
  await drive.queue(database);
  drive.flush();
  assert.equal(calls[2][1].split('\n').length, 2);
  assert.ok(calls[2][1].includes(first));
  assert.equal(calls[3][0][2], 'books:book-price-monitor/latest/prices.db');
  assert.deepEqual(calls[5], [['delete', 'books:book-price-monitor/backups', '--files-from-raw', '-'], expired]);
  assert.deepEqual(fs.readdirSync(pending), []);
});

test('downloads never replace the active database or expose invalid files', t => {
  const dir = workspace(t);
  const active = path.join(dir, 'prices.db');
  fs.writeFileSync(active, 'untouched');
  const drive = createDrive(dir, args => fs.writeFileSync(args[2], 'not sqlite'));
  assert.throws(() => drive.download());
  assert.deepEqual(fs.readdirSync(path.join(dir, 'downloads')), []);
  assert.equal(fs.readFileSync(active, 'utf8'), 'untouched');
});
