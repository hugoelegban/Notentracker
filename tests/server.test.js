import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/db.js';
import { createApp, hostAllowed } from '../server/server.js';

let dir;
let store;
let server;
let base;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'noten-test-'));
  store = openStore(dir);
  server = createApp(store);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method, path, body, headers = { 'X-Notentracker': '1' }) {
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* Text */ }
  return { status: res.status, data, headers: res.headers };
}

/** fetch erlaubt keinen eigenen Host-Header, deshalb direkt über node:http. */
const statusWithHost = (host, path = '/api/state') => new Promise((resolve, reject) => {
  httpRequest(base + path, { headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
});

let math;

test('Ablauf: Fach und Note anlegen, ändern, löschen', async () => {
  const start = await call('GET', '/api/state');
  assert.equal(start.data.years.length, 1, 'das laufende Schuljahr entsteht von selbst');
  assert.deepEqual(start.data.subjects, []);
  assert.equal((await call('POST', '/api/years', { year: 2026 })).status, 200);

  assert.equal((await call('POST', '/api/subjects', { year: 2050, name: 'X', color: 'rot' })).status, 404);
  math = (await call('POST', '/api/subjects', { year: 2026, name: 'Mathematik', color: '#2a78d6', core: true })).data;
  assert.equal(math.short, 'M');
  assert.equal((await call('POST', '/api/subjects', { year: 2026, name: 'MATHEMATIK', color: 'rot' })).status, 400);

  const input = { subjectId: math.id, typeId: 'ka', value: 2, scale: 'noten', date: '2026-10-01', title: 'Funktionen' };
  const created = await call('POST', '/api/grades', input);
  assert.equal(created.status, 200);
  const changed = await call('PUT', `/api/grades/${created.data.id}`, { ...input, value: 1.75 });
  assert.equal(changed.data.value, 1.75);
  assert.equal((await call('POST', '/api/grades', { ...input, subjectId: 'gibtsnicht' })).status, 400);
  assert.equal((await call('POST', '/api/grades', { ...input, typeId: 'unbekannt' })).status, 400);
  for (const date of ['2026-07-31', '2027-08-01']) {
    assert.equal((await call('POST', '/api/grades', { ...input, date })).status, 400, `${date} liegt außerhalb`);
  }
  assert.equal((await call('DELETE', `/api/grades/${created.data.id}`)).status, 200);
  assert.equal((await call('DELETE', `/api/grades/${created.data.id}`)).status, 404);
});

test('Import aktualisiert nur gelieferte Felder', async () => {
  const res = await call('POST', '/api/years/2026/import', { subjects: [{ name: 'mathematik', color: '#008300' }, { name: 'Deutsch' }] });
  assert.deepEqual(res.data, { created: 1, updated: 1 });
  const { subjects } = (await call('GET', '/api/state')).data;
  assert.equal(subjects[0].color, '#008300');
  assert.equal(subjects[0].core, true);
  assert.equal(subjects[0].id, math.id);
});

test('Fehlerhafter Import ändert nichts', async () => {
  const before_ = (await call('GET', '/api/state')).data.subjects.length;
  const res = await call('POST', '/api/years/2026/import', { subjects: [{ name: 'Neu' }, { name: '' }] });
  assert.equal(res.status, 400);
  assert.equal((await call('GET', '/api/state')).data.subjects.length, before_);
});

test('Einstellungen: benutzte Arten bleiben, Profile werden bereinigt', async () => {
  await call('POST', '/api/grades', { subjectId: math.id, typeId: 'kt', value: 3, scale: 'noten', date: '2026-10-02' });
  const settings = (await call('GET', '/api/state')).data.years.find((y) => y.year === 2026).settings;
  const without = { ...settings, types: settings.types.filter((t) => t.id !== 'kt') };
  assert.equal((await call('PUT', '/api/years/2026/settings', { settings: without })).status, 400);
  assert.equal((await call('PUT', '/api/years/2001/settings', { settings })).status, 404);
  const ok = await call('PUT', '/api/years/2026/settings', { settings, subjectProfiles: { [math.id]: 'neben' } });
  assert.equal(ok.status, 200);
  let state = (await call('GET', '/api/state')).data;
  assert.equal(state.subjects[0].profileId, 'neben');
  await call('PUT', '/api/years/2026/settings', { settings, subjectProfiles: { [math.id]: 'weg' } });
  state = (await call('GET', '/api/state')).data;
  assert.equal(state.subjects[0].profileId, null);
});

test('Neues Schuljahr: übernehmen, unabhängig ändern, löschen', async () => {
  const before_ = (await call('GET', '/api/state')).data;
  const made = await call('POST', '/api/years', { year: 2027, copyFrom: 2026, copySubjects: true });
  assert.deepEqual(made.data, { year: 2027, copied: 2 });
  let state = (await call('GET', '/api/state')).data;
  const copies = state.subjects.filter((s) => s.year === 2027);
  // Der Import oben hat die Schreibweise aus der Datei übernommen.
  assert.deepEqual(copies.map((s) => s.name), ['mathematik', 'Deutsch']);
  assert.ok(copies.every((c) => !before_.subjects.some((s) => s.id === c.id)), 'neue Kennungen');
  assert.deepEqual(state.grades, before_.grades, 'Noten bleiben im alten Jahr');

  const next = structuredClone(state.years.find((y) => y.year === 2027).settings);
  next.scale = 'punkte';
  assert.equal((await call('PUT', '/api/years/2027/settings', { settings: next })).status, 200);
  state = (await call('GET', '/api/state')).data;
  assert.equal(state.years.find((y) => y.year === 2026).settings.scale, 'noten', 'altes Jahr unverändert');

  // Eine Note lässt sich nicht in ein anderes Schuljahr verschieben, ohne das Fach zu wechseln.
  const old = state.grades[0];
  assert.equal((await call('PUT', `/api/grades/${old.id}`, { ...old, date: '2027-10-01' })).status, 400);

  assert.equal((await call('POST', '/api/years', { year: 2027, copyFrom: 2026 })).status, 400);
  for (const bad of [{ year: 'x' }, { year: 1800 }, { year: 2030, copyFrom: 2044 }]) {
    assert.ok([400, 404].includes((await call('POST', '/api/years', bad)).status), JSON.stringify(bad));
  }
  assert.equal((await call('DELETE', '/api/years/2027')).status, 200);
  assert.equal((await call('DELETE', '/api/years/2027')).status, 404);
  state = (await call('GET', '/api/state')).data;
  assert.deepEqual(state.subjects, before_.subjects);
});

test('Sicherung: exportieren, wiederherstellen, Fehler rollt zurück', async () => {
  const backup = (await call('GET', '/api/export')).data;
  assert.equal(backup.app, 'notentracker');
  await call('DELETE', `/api/subjects/${math.id}`);
  assert.equal((await call('GET', '/api/state')).data.grades.length, 0, 'Noten werden mit dem Fach gelöscht');
  assert.equal((await call('POST', '/api/restore', backup)).status, 200);
  let state = (await call('GET', '/api/state')).data;
  assert.deepEqual(state.years, backup.years);
  assert.deepEqual(state.subjects, backup.subjects);
  assert.deepEqual(state.grades, backup.grades);

  const broken = structuredClone(backup);
  broken.grades[0].value = 99;
  assert.equal((await call('POST', '/api/restore', broken)).status, 400);
  state = (await call('GET', '/api/state')).data;
  assert.deepEqual(state.grades, backup.grades);
  assert.equal((await call('POST', '/api/restore', { hallo: 1 })).status, 400);
  assert.ok(readdirSync(join(dir, 'backups')).some((f) => f.startsWith('vor-wiederherstellung')));
});

test('Tägliche Sicherung', () => {
  assert.ok(store.writeBackup('2026-11-26').endsWith('2026-11-26.json'));
});

test('Schutz: Kopfzeile, JSON, Pfade, Hostnamen', async () => {
  assert.equal((await call('POST', '/api/subjects', { year: 2026, name: 'X', color: 'rot' }, {})).status, 403);
  assert.equal((await call('POST', '/api/subjects', '{kaputt')).status, 400);
  assert.equal((await call('POST', '/api/subjects', 'null')).status, 400);
  assert.equal((await call('GET', '/api/nix')).status, 404);
  for (const path of ['/..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/..%5cserver%5cdb.js', '/../server/db.js', '/%', '/js/%00.js']) {
    const res = await call('GET', path);
    assert.ok([400, 404].includes(res.status), `${path} → ${res.status}`);
  }
  assert.equal(await statusWithHost('boese.example.com'), 421);
  assert.equal(await statusWithHost('server.tail1234.ts.net'), 200);
  assert.ok(hostAllowed('localhost:4000'));
  assert.ok(hostAllowed('100.97.1.2'));
  assert.ok(!hostAllowed('100.200.1.2'));
  assert.ok(!hostAllowed('ts.net.example.com'));
  assert.ok(!hostAllowed(undefined));
});

test('Seiten werden mit Schutz-Kopfzeilen ausgeliefert', async () => {
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(page.data, /Notentracker/);
  assert.equal((await call('GET', '/js/app.js')).status, 200);
});
