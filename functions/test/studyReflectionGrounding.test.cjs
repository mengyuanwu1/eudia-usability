const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const { studyReflectionTurn } = require('../lib/studyAi.js');
const { studySaveReflectionActiveDraft, studySaveSession } = require('../lib/studyState.js');

const app = admin.initializeApp({ projectId: 'demo-reflection-comparison' });
test.after(() => app.delete());

test('chart opener, retries and checkpoints keep the same verified pair through final submission', async t => {
  const auth = { uid: 'study-admin-eudia-test',
    token: { firebase: { sign_in_provider: 'custom' }, studyAdmin: true,
      studyAdminUsername: 'eudia-test', auth_time: Date.now() / 1000 } };
  const day = '2026-12-01';
  const calendar = ['writing', 'walk', 'work'].map((id, i) => ({ id, title: id, dateKey: day,
    start: day + 'T1' + i + ':00:00.000Z', end: day + 'T1' + i + ':30:00.000Z' }));
  const events = calendar.map(({ id }, i) => ({ eventId: id,
    affectDuring: i === 1 ? 5 : 2, arousalDuring: 2, meaningRating: 4, affectNow: 5, arousalNow: 3 }));
  const eventReflections = Object.fromEntries(events.map(({ eventId, ...ratings }) => [eventId, ratings]));
  const doc = { participant: { source: 'preview' }, sessions: {},
    onboarding: { calendarByDate: { [day]: { events: calendar, savedAt: day + 'T13:00:00.000Z' } } } };
  const db = admin.firestore();
  const get = async () => ({ exists: true, data: () => doc });
  t.mock.method(Object.getPrototypeOf(db.doc('users/test')), 'get', get);
  t.mock.method(db, 'runTransaction', fn => fn({ get, update(_ref, patch) {
    for (const [path, value] of Object.entries(patch)) {
      const parts = path.split('.');
      const leaf = parts.pop();
      const target = parts.reduce((obj, key) => obj[key] ??= {}, doc);
      if (value === admin.firestore.FieldValue.delete()) delete target[leaf];
      else target[leaf] = value;
    }
  }}));
  const checkpoint = messages => studySaveReflectionActiveDraft.run({ auth,
    data: { data: { day, phase: 'chat', eventReflections, messages, comparison: { eventId: 'made-up' } } } });
  const open = eventId => studyReflectionTurn.run({ auth, data: { day, messages: [], focus: { eventId, view: 'day' } } });
  await checkpoint([]);
  assert.equal(doc.reflectionActiveDraft.comparison, undefined);
  const start = await open('writing');
  assert.equal(start.comparison.eventId, 'writing');
  assert.equal(start.comparison.otherEventId, 'walk');
  assert.match(start.reply, /writing.*walk/);
  assert.deepEqual(await open('work'), start);
  const pending = [...start.messages, { role: 'user', content: 'Different surroundings.' }];
  await checkpoint(pending);
  assert.deepEqual(doc.reflectionActiveDraft.comparison, start.comparison);
  // Stand in for a generated follow-up without calling a model.
  const messages = [...pending, { role: 'assistant', content: 'What else might fit?' }];
  doc.reflectionActiveDraft.messages = messages;
  doc.reflectionActiveDraft.suggestedTakeaway = 'My surroundings mattered.';
  const resumed = await checkpoint(messages);
  assert.equal(resumed.reflectionActiveDraft.suggestedTakeaway, 'My surroundings mattered.');
  const save = comparison => studySaveSession.run({ auth, data: { key: 'reflection_active',
    data: { day, events, chatStatus: 'completed', messages, comparison, takeaway: { status: 'dismissed' } } } });
  await assert.rejects(save({ ...start.comparison, otherEventId: 'work' }), /comparison changed/);
  const saved = (await save(start.comparison)).sessions.reflection_active.data;
  assert.deepEqual(saved.comparison, start.comparison);
  assert.deepEqual(saved.takeaway, { status: 'dismissed' });
  assert.equal(saved.suggestedTakeaway, undefined);
});
