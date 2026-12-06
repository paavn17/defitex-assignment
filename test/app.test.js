import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { seedDemo } from '../server/demo.js';
import { openStore } from '../server/store.js';

async function setup(t, assistantOptions) {
  const store = openStore(':memory:');
  seedDemo(store);
  const app = createApp({ store, credentials: { recruiter: 'recruiter-demo', viewer: 'viewer-demo' }, assistantOptions, demo: true });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  const origin = 'http://127.0.0.1:' + server.address().port + '/api';
  async function request(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(origin + path, { method, headers, body: body && JSON.stringify(body) });
    return { status: response.status, data: response.status === 204 ? null : await response.json() };
  }
  async function login(role) {
    const { data } = await request('/login', { method: 'POST', body: { username: role, password: role + '-demo' } });
    assert.ok(data.token);
    return data.token;
  }
  return { request, login, store };
}

test('REST CRUD, access control and relational constraints', async (t) => {
  const { request, login } = await setup(t);
  assert.equal((await request('/jobs')).status, 401);
  const token = await login('recruiter');
  const viewer = await login('viewer');
  const job = { title: 'QA Engineer', department: 'Engineering', location: 'Remote' };
  assert.equal((await request('/jobs', { method: 'POST', body: job, token: viewer })).status, 403);
  const created = await request('/jobs', { method: 'POST', body: job, token });
  assert.equal(created.status, 201);
  const path = '/jobs/' + created.data.id;
  assert.equal((await request(path, { token: viewer })).data.title, job.title);
  assert.equal((await request(path, { method: 'PUT', token, body: { ...job, status: 'Closed' } })).data.status, 'Closed');
  const candidate = { name: 'Test Person', email: 'TEST@example.com', jobId: created.data.id, stage: 'Applied', noticeDays: 0 };
  const added = await request('/candidates', { method: 'POST', body: candidate, token });
  assert.equal(added.status, 201);
  assert.equal(added.data.email, 'test@example.com');
  assert.equal(added.data.noticeDays, 0);
  const candidatePath = '/candidates/' + added.data.id;
  assert.equal((await request(candidatePath, { token })).data.jobTitle, job.title);
  assert.equal((await request(candidatePath, { method: 'PUT', token, body: { ...candidate, stage: 'Interview' } })).data.stage, 'Interview');
  assert.equal((await request(path, { method: 'DELETE', token })).status, 409);
  assert.equal((await request(candidatePath, { method: 'DELETE', token })).status, 204);
  assert.equal((await request(path, { method: 'DELETE', token })).status, 204);
});

test('messy CSV normalizes good rows, reports bad rows and is safe to retry', async (t) => {
  const { request, login, store } = await setup(t);
  const token = await login('recruiter');
  const content = readFileSync(new URL('../examples/messy-candidates.csv', import.meta.url), 'utf8');
  const options = { method: 'POST', body: { content }, token };
  const result = await request('/imports/candidates', options);
  assert.equal(result.status, 200);
  assert.equal(result.data.imported, 4);
  assert.deepEqual(result.data.rejected.map((row) => row.line), [5, 7, 8, 9]);
  const taylor = store.candidateByEmail('taylor.nguyen@example.com');
  assert.equal(taylor.name, 'Taylor Nguyen');
  assert.equal(taylor.noticeDays, 14);
  assert.equal(taylor.stage, 'Screening');
  assert.equal(store.candidateByEmail('amari.bell@example.com').noticeDays, 0);
  assert.equal(store.candidateByEmail('priya.shah@example.com').noticeDays, null);
  assert.equal((await request('/imports/candidates', options)).data.imported, 0);
});

test('chat combines live records and policies, admits unknowns, and saves history', async (t) => {
  const { request, login } = await setup(t);
  const token = await login('recruiter');
  const send = (question, chatId) => request('/messages', { method: 'POST', token, body: { question, chatId } });
  const answer = (await send('Who can join soon?')).data;
  assert.ok(answer.message.result.sources.some((source) => source.type === 'candidate' && source.title === 'Maya Patel'));
  assert.ok(answer.message.result.sources.some((source) => source.type === 'document' && source.location.includes('Start dates')));
  assert.ok(!answer.message.result.sources.some((source) => source.title === 'Nina Brooks'));
  const uploaded = await request('/documents', { method: 'POST', token, body: { name: 'travel.txt', content: 'Travel reimbursement receipts must be submitted within five days.' } });
  assert.equal(uploaded.status, 201);
  const policy = (await send('When are travel reimbursement receipts due?', answer.chat.id)).data.message.result;
  assert.equal(policy.sources[0].title, 'travel.txt');
  assert.match(policy.statements[0].text, /five days/);
  const missing = (await send('What is our annual revenue?', answer.chat.id)).data.message.result;
  assert.match(missing.statements[0].text, /I don't know/);
  assert.deepEqual(missing.sources, []);
  const viewer = await login('viewer');
  const chat = '/chats/' + answer.chat.id;
  assert.equal((await request(chat, { token: viewer })).status, 404);
  assert.equal((await request(chat, { token })).data.messages.length, 3);
  assert.equal((await request(chat, { method: 'DELETE', token })).status, 204);
  assert.equal((await request(chat, { token })).status, 404);
});

test('stage changes require explicit approval by the creating recruiter session', async (t) => {
  const { request, login, store } = await setup(t);
  const token = await login('recruiter');
  const viewer = await login('viewer');
  const secondSession = await login('recruiter');
  const ask = (question, actor = token, chatId) => request('/messages', { method: 'POST', token: actor, body: { question, chatId } });
  const decide = (id, decision, actor = token) => request('/proposals/' + id + '/decision', { method: 'POST', token: actor, body: { decision } });
  const action = (await ask('Move Maya Patel to Interview')).data;
  const { id, candidateId } = action.message.result.action;
  const stage = () => store.candidate(candidateId).stage;
  assert.equal(stage(), 'Screening');
  assert.equal((await ask('yes', token, action.chat.id)).status, 200);
  assert.equal(stage(), 'Screening');
  assert.equal((await decide(id, 'approve', viewer)).status, 403);
  assert.equal((await decide(id, 'approve', secondSession)).status, 404);
  assert.equal((await decide(id, 'approve')).data.state, 'approved');
  assert.equal(stage(), 'Interview');
  assert.equal((await decide(id, 'approve')).status, 409);
  assert.ok(!(await ask('Move Maya Patel to Offer', viewer)).data.message.result.action);
  const reject = (await ask('Move Maya Patel to Offer')).data.message.result.action;
  assert.equal((await decide(reject.id, 'decline')).data.state, 'declined');
  assert.equal(stage(), 'Interview');
  const stale = (await ask('Move Maya Patel to Offer')).data.message.result.action;
  store.saveCandidate({ ...store.candidate(candidateId), notes: 'Updated after proposal' }, candidateId);
  assert.equal((await decide(stale.id, 'approve')).status, 409);
  assert.equal(stage(), 'Interview');
  const expired = (await ask('Move Maya Patel to Offer')).data.message.result.action;
  t.mock.method(Date, 'now', () => expired.expires + 1);
  assert.equal((await decide(expired.id, 'approve')).status, 409);
  assert.equal(stage(), 'Interview');
});

test('Groq adapter executes server tools and rejects unregistered citations', async (t) => {
  let calls = 0;
  const { request, login } = await setup(t, {
    apiKey: 'mock-key',
    fetcher: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(options.headers.Authorization, 'Bearer mock-key');
      calls++;
      if (calls % 2 === 1) {
        assert.ok(body.tools.some((tool) => tool.function.name === 'find_candidates'));
        return { ok: true, json: async () => ({ choices: [{ message: { content: null, tool_calls: [{
          id: 'test-call', type: 'function', function: { name: 'find_candidates', arguments: '{"name":"Maya Patel"}' },
        }] } }] }) };
      }
      const tool = body.messages.at(-1);
      const candidate = JSON.parse(tool.content).items[0];
      assert.equal(candidate.title, 'Maya Patel');
      assert.ok(!tool.content.includes('@example.com'));
      const refs = calls === 2 ? [candidate.ref] : ['C999999'];
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
        statements: [{ text: 'Maya Patel has 7 days of notice.', refs }],
      }) } }] }) };
    },
  });
  const token = await login('recruiter');
  const ask = () => request('/messages', { method: 'POST', token, body: { question: 'When can Maya Patel start?' } });
  const correct = (await ask()).data.message.result;
  assert.equal(correct.mode, 'groq');
  assert.equal(correct.sources[0].title, 'Maya Patel');
  const invalid = (await ask()).data.message.result;
  assert.match(invalid.statements[0].text, /I don't know/);
  assert.deepEqual(invalid.sources, []);
});
