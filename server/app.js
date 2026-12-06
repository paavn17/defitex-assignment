import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAssistant, proposalForSession, publicProposal } from './assistant.js';
import { importCandidates } from './import.js';
import { cleanText, HttpError, requireValue, validId } from './validation.js';

const hash = (value) => createHash('sha256').update(value).digest();

export function createApp({ store, credentials, assistantOptions, demo = false, clientDir }) {
  const app = express();
  const api = express.Router();
  const assistant = createAssistant(store, assistantOptions);
  const failures = new Map();
  const inFlight = new Set();
  app.disable('x-powered-by');
  app.use('/api', api);
  api.use(express.json({ limit: '2mb' }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/settings', (_req, res) => res.json({ demo, assistantMode: assistantOptions?.apiKey ? 'groq' : 'local' }));
  api.post('/login', (req, res) => {
    const { username, password } = req.body ?? {};
    const now = Date.now();
    for (const [ip, entry] of failures) {
      if (entry.until <= now) failures.delete(ip);
    }
    const attempt = failures.get(req.ip) ?? { count: 0, until: now + 60_000 };
    requireValue(attempt.count < 12, 'Too many sign-in attempts. Try again in a minute.', 429);
    const role = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const expected = Object.hasOwn(credentials, role) ? credentials[role] : null;
    if (typeof password !== 'string' || !expected || !timingSafeEqual(hash(expected), hash(password))) {
      attempt.count++;
      failures.set(req.ip, attempt);
      throw new HttpError(401, 'Invalid username or password.');
    }
    failures.delete(req.ip);
    res.json({ token: store.createSession(role), role });
  });
  api.use((req, _res, next) => {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.get('Authorization') ?? '')?.[1];
    req.session = token && store.session(token);
    requireValue(req.session, 'Sign in to continue.', 401);
    next();
  });
  const recruiter = (req, _res, next) => {
    requireValue(req.session.role === 'recruiter', 'Only recruiters can change workspace records.', 403);
    next();
  };
  const read = (record, name) => {
    requireValue(record, name + ' not found.', 404);
    return record;
  };
  api.post('/logout', (req, res) => {
    store.deleteSession(req.session.id);
    res.sendStatus(204);
  });
  api.get('/me', (req, res) => res.json({ role: req.session.role }));
  api.get('/jobs', (_req, res) => res.json(store.jobs()));
  api.get('/jobs/:id', (req, res) => res.json(read(store.job(validId(req.params.id)), 'Job')));
  api.post('/jobs', recruiter, (req, res) => res.status(201).json(store.saveJob(req.body ?? {})));
  api.put('/jobs/:id', recruiter, (req, res) => res.json(store.saveJob(req.body ?? {}, validId(req.params.id))));
  api.delete('/jobs/:id', recruiter, (req, res) => {
    store.deleteJob(validId(req.params.id));
    res.sendStatus(204);
  });
  api.get('/candidates', (_req, res) => res.json(store.candidates()));
  api.get('/candidates/:id', (req, res) => res.json(read(store.candidate(validId(req.params.id)), 'Candidate')));
  api.post('/candidates', recruiter, (req, res) => res.status(201).json(store.saveCandidate(req.body ?? {})));
  api.put('/candidates/:id', recruiter, (req, res) => res.json(store.saveCandidate(req.body ?? {}, validId(req.params.id))));
  api.delete('/candidates/:id', recruiter, (req, res) => {
    store.deleteCandidate(validId(req.params.id));
    res.sendStatus(204);
  });
  api.post('/imports/candidates', recruiter, (req, res) => res.json(importCandidates(store, req.body?.content)));
  api.get('/documents', (_req, res) => res.json(store.documents()));
  api.get('/documents/:id', (req, res) => res.json(read(store.document(validId(req.params.id)), 'Document')));
  api.post('/documents', recruiter, (req, res) => {
    const { name, content } = req.body ?? {};
    requireValue(typeof name === 'string' && name.length <= 180 && /^[^/\\\x00-\x1f]+\.(md|txt)$/i.test(name), 'Upload a Markdown or plain-text policy.');
    requireValue(typeof content === 'string' && content.trim() && !content.includes('\0') && content.length <= 200_000,
      'Policy must contain text and be 200,000 characters or fewer.');
    res.status(201).json(store.saveDocument(name, content.trim()));
  });
  api.delete('/documents/:id', recruiter, (req, res) => {
    store.deleteDocument(validId(req.params.id));
    res.sendStatus(204);
  });
  api.get('/chats', (req, res) => res.json(store.chats(req.session.role)));
  api.get('/chats/:id', (req, res) => {
    const chat = read(store.chat(validId(req.params.id), req.session.role), 'Chat');
    const messages = store.messages(chat.id).map((message) => {
      const action = message.result.action;
      if (action) message.result.action = proposalForSession(store, action.id, req.session);
      return message;
    });
    res.json({ ...chat, messages });
  });
  api.delete('/chats/:id', (req, res) => {
    const id = validId(req.params.id);
    requireValue(!inFlight.has('chat:' + id), 'Wait until the assistant finishes before deleting this chat.', 409);
    store.deleteChat(id, req.session.role);
    res.sendStatus(204);
  });
  api.post('/messages', async (req, res) => {
    const question = cleanText(req.body?.question);
    requireValue(typeof req.body?.question === 'string' && question && question.length <= 1000, 'Enter a question of up to 1,000 characters.');
    const chat = req.body?.chatId == null ? null : read(store.chat(validId(req.body.chatId), req.session.role), 'Chat');
    const pendingKey = chat ? 'chat:' + chat.id : 'session:' + req.session.id;
    requireValue(!inFlight.has(pendingKey), 'Wait for the assistant to finish answering.', 409);
    inFlight.add(pendingKey);
    try {
      const result = await assistant(req.session, question, chat ? store.messages(chat.id) : []);
      const target = chat ?? store.newChat(req.session.role, question.slice(0, 54));
      res.json({ chat: target, message: store.addMessage(target.id, question, result) });
    } finally {
      inFlight.delete(pendingKey);
    }
  });
  api.post('/proposals/:id/decision', recruiter, (req, res) => {
    const { decision } = req.body ?? {};
    requireValue(['approve', 'decline'].includes(decision), 'Choose approve or decline.');
    res.json(publicProposal(store.decide(req.session, req.params.id, decision)));
  });
  api.use((_req, _res, next) => next(new HttpError(404, 'API route not found.')));

  if (clientDir && existsSync(resolve(clientDir, 'index.html'))) {
    app.use(express.static(clientDir));
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(clientDir, 'index.html')));
  }
  app.use((error, _req, res, _next) => {
    if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Unexpected server error.' });
  });
  return app;
}
