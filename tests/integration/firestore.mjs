import assert from 'node:assert/strict';
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Execute somente pelo emulador local.');
const project = 'demo-focus';
const base = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${project}/databases/(default)/documents`;
// Unsigned identity tokens are accepted only by the local emulator.
function token({ uid = 'test-owner', email = 'lucassdyas9@gmail.com', verified = true } = {}) {
  const encoded = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${encoded({ alg: 'none', typ: 'JWT' })}.${encoded({ iss: `https://securetoken.google.com/${project}`, aud: project, sub: uid, user_id: uid, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, email, email_verified: verified, firebase: { sign_in_provider: 'google.com' } })}.`;
}
function fields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value === null ? { nullValue: null } : typeof value === 'number' ? { integerValue: String(value) } : typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value }]));
}
async function write(path, data, identity = token()) {
  return fetch(`${base}/${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...(identity ? { authorization: `Bearer ${identity}` } : {}) }, body: JSON.stringify({ fields: fields(data) }) });
}
const activity = { id: 'reading', name: 'Leitura', nameKey: 'leitura', createdAt: '2026-12-21T12:00:00.000Z', archivedAt: null, weeklyGoalSeconds: 10800, icon: 'book' };
let response = await write('users/test-owner/activities/reading', activity);
assert.equal(response.status, 200, await response.text());
assert.equal((await write('users/test-owner/activities/reading', activity, null)).status, 403);
assert.equal((await write('users/test-owner/activities/reading', activity, token({ uid: 'other' }))).status, 403);
assert.equal((await write('users/test-owner/activities/reading', activity, token({ email: 'other@example.com' }))).status, 403);
assert.equal((await write('users/test-owner/activities/reading', activity, token({ verified: false }))).status, 403);
assert.equal((await write('users/test-owner/activities/reading', { ...activity, name: 'x'.repeat(121) })).status, 403);
assert.equal((await write('users/test-owner/activities/reading', { ...activity, payload: 'unbounded' })).status, 403);
const record = { id: '2026-12-20_reading', activityId: 'reading', weekStart: '2026-12-20', totalSeconds: 0, goalSeconds: 10800 };
assert.equal((await write(`users/test-owner/weeklyRecords/${record.id}`, record)).status, 200);
assert.equal((await write(`users/test-owner/weeklyRecords/${record.id}`, { ...record, totalSeconds: -1 })).status, 403);
assert.equal((await write(`users/test-owner/weeklyRecords/${record.id}`, { ...record, goalSeconds: 1 })).status, 403);
for (const [store, data] of [
 ['sessions', { id: 'session1', weeklyRecordId: record.id, startedAt: '2026-12-21T12:00:00.000Z', endedAt: null }],
 ['timeAdjustments', { id: 'adjust1', weeklyRecordId: record.id, adjustmentSeconds: 300, createdAt: '2026-12-21T12:00:00.000Z' }],
 ['goalChanges', { id: 'goal1', activityId: 'reading', sequence: 1, occurredAt: '2026-12-21T12:00:00.000Z', goalSeconds: 10800 }],
 ['activityStatusEvents', { id: 'event1', activityId: 'reading', sequence: 1, occurredAt: '2026-12-21T12:00:00.000Z', status: 'active' }],
 ['settings', { id: 'main', theme: 'dark', selectedActivityId: 'reading', view: 'history', settingsSub: null, historyYear: 2026, historyWeekStart: '2026-12-20', historyActivityId: 'all' }],
]) {
 const res = await write(`users/test-owner/${store}/${data.id}`, data);
 assert.equal(res.status, 200, `${store}: ${await res.text()}`);
}
assert.equal((await write('user_states/test-owner', { id: 'test-owner', payload: '{}' })).status, 403);
assert.equal((await write('users/test-owner/unexpected/reading', activity)).status, 403);
// Access restrictions apply to reads and deletes as well as writes.
const path = `${base}/users/test-owner/activities/reading`;
assert.equal((await fetch(path, { headers: { authorization: `Bearer ${token()}` } })).status, 200);
for (const identity of [null, token({ uid: 'other' }), token({ email: 'other@example.com' }), token({ verified: false })]) {
  const headers = identity ? { authorization: `Bearer ${identity}` } : {};
  for (const method of ['GET', 'DELETE']) assert.equal((await fetch(path, { method, headers })).status, 403, `${method} must reject unauthorized access`);
}
assert.equal((await fetch(path, { method: 'DELETE', headers: { authorization: `Bearer ${token()}` } })).status, 200);
assert.equal((await fetch(path, { headers: { authorization: `Bearer ${token()}` } })).status, 404);
console.log('PASS: Firestore rules accept every v2 entity and owner reads/deletes; reject unauthorized reads/writes/deletes, invalid goals, negative summaries, extra payload fields and old/unknown paths.');
