const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadSession } = require('./startup');

test('startup returns a restored session or an anonymous session', async () => {
  const session = { user: { id: 'user' } };
  assert.equal(await loadSession({ getSession: async () => ({ data: { session } }) }), session);
  assert.equal(await loadSession({ getSession: async () => ({ data: { session: null } }) }), null);
});
test('startup reports authentication failures', async () => {
  await assert.rejects(loadSession({ getSession: async () => ({ error: new Error('Network unavailable') }) }), /Network unavailable/);
});
test('startup stops waiting when authentication never settles', async () => {
  await assert.rejects(loadSession({ getSession: () => new Promise(() => {}) }, 5), /Supabase Project URL/);
});
