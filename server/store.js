import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { candidateFields, jobFields, requireValue } from './validation.js';
import { STAGES } from '../shared/stages.js';

const candidateSelect = "SELECT c.*, j.title AS jobTitle FROM candidates c JOIN jobs j ON j.id = c.jobId";
const digest = (token) => createHash('sha256').update(token).digest('hex');

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL COLLATE NOCASE UNIQUE,
      department TEXT NOT NULL, location TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Open','Closed'))
    );
    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      jobId INTEGER NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
      stage TEXT NOT NULL CHECK(stage IN ('Applied','Screening','Interview','Offer','Hired','Rejected')),
      noticeDays INTEGER CHECK(noticeDays BETWEEN 0 AND 365), notes TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, role TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chats (
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, title TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, chatId INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      question TEXT NOT NULL, result TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, sessionId TEXT NOT NULL, candidateId INTEGER NOT NULL,
      candidateName TEXT NOT NULL, revision INTEGER NOT NULL, previousStage TEXT NOT NULL,
      nextStage TEXT NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL
    );
  `);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const transaction = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const store = {
    close: () => db.close(),
    transaction,
    demoSeeded: () => Boolean(one("SELECT value FROM metadata WHERE key = 'demo-seeded'")),
    markDemoSeeded: () => run("INSERT INTO metadata VALUES ('demo-seeded', 'true')"),
    jobs: () => all('SELECT j.*, (SELECT COUNT(*) FROM candidates c WHERE c.jobId = j.id) AS candidateCount FROM jobs j ORDER BY j.id'),
    job: (id) => one('SELECT * FROM jobs WHERE id = ?', id),
    jobByTitle: (title) => one('SELECT * FROM jobs WHERE title = ?', title),
    saveJob(input, id) {
      const fields = jobFields(input);
      if (id != null) requireValue(store.job(id), 'Job not found.', 404);
      const existing = store.jobByTitle(fields.title);
      requireValue(!existing || existing.id === id, 'A job with that title already exists.', 409);
      const values = [fields.title, fields.department, fields.location, fields.status];
      if (id == null) {
        id = Number(run('INSERT INTO jobs (title, department, location, status) VALUES (?, ?, ?, ?)', ...values).lastInsertRowid);
      } else {
        run('UPDATE jobs SET title = ?, department = ?, location = ?, status = ? WHERE id = ?', ...values, id);
      }
      return store.job(id);
    },
    deleteJob(id) {
      requireValue(!one('SELECT id FROM candidates WHERE jobId = ?', id), 'Move or delete this job’s candidates first.', 409);
      requireValue(run('DELETE FROM jobs WHERE id = ?', id).changes, 'Job not found.', 404);
    },
    candidates: () => all(candidateSelect + ' ORDER BY c.id DESC'),
    candidate: (id) => one(candidateSelect + ' WHERE c.id = ?', id),
    candidateByEmail: (email) => one(candidateSelect + ' WHERE c.email = ?', email),
    saveCandidate(input, id) {
      const fields = candidateFields(input);
      requireValue(store.job(fields.jobId), 'The selected job does not exist.');
      if (id != null) requireValue(store.candidate(id), 'Candidate not found.', 404);
      const existing = store.candidateByEmail(fields.email);
      requireValue(!existing || existing.id === id, 'A candidate with that email already exists.', 409);
      const values = [fields.name, fields.email, fields.jobId, fields.stage, fields.noticeDays, fields.notes];
      if (id == null) {
        id = Number(run('INSERT INTO candidates (name,email,jobId,stage,noticeDays,notes) VALUES (?,?,?,?,?,?)', ...values).lastInsertRowid);
      } else {
        run('UPDATE candidates SET name=?, email=?, jobId=?, stage=?, noticeDays=?, notes=?, revision=revision+1 WHERE id=?', ...values, id);
      }
      return store.candidate(id);
    },
    deleteCandidate(id) {
      requireValue(run('DELETE FROM candidates WHERE id = ?', id).changes, 'Candidate not found.', 404);
    },
    documents: () => all('SELECT id, name, length(content) AS characters FROM documents ORDER BY id DESC'),
    document: (id) => one('SELECT * FROM documents WHERE id = ?', id),
    allDocuments: () => all('SELECT * FROM documents ORDER BY id DESC'),
    saveDocument(name, content) {
      const id = Number(run('INSERT INTO documents (name, content) VALUES (?, ?)', name, content).lastInsertRowid);
      return store.document(id);
    },
    deleteDocument(id) {
      requireValue(run('DELETE FROM documents WHERE id = ?', id).changes, 'Document not found.', 404);
    },
    createSession(role) {
      run('DELETE FROM sessions WHERE expires <= ?', Date.now());
      const token = randomBytes(32).toString('hex');
      run('INSERT INTO sessions VALUES (?, ?, ?)', digest(token), role, Date.now() + 12 * 60 * 60_000);
      return token;
    },
    session: (token) => one('SELECT id, role FROM sessions WHERE id = ? AND expires > ?', digest(token), Date.now()),
    deleteSession: (id) => run('DELETE FROM sessions WHERE id = ?', id),
    chats: (owner) => all('SELECT id, title FROM chats WHERE owner = ? ORDER BY id DESC', owner),
    chat: (id, owner) => one('SELECT id, title FROM chats WHERE id = ? AND owner = ?', id, owner),
    newChat(owner, title) {
      const id = Number(run('INSERT INTO chats (owner, title) VALUES (?, ?)', owner, title).lastInsertRowid);
      return store.chat(id, owner);
    },
    deleteChat(id, owner) {
      requireValue(run('DELETE FROM chats WHERE id = ? AND owner = ?', id, owner).changes, 'Chat not found.', 404);
    },
    messages(id) {
      return all('SELECT id, question, result FROM messages WHERE chatId = ? ORDER BY id', id)
        .map((message) => ({ ...message, result: JSON.parse(message.result) }));
    },
    addMessage(id, question, result) {
      const resultId = Number(run('INSERT INTO messages (chatId, question, result) VALUES (?, ?, ?)', id, question, JSON.stringify(result)).lastInsertRowid);
      return { id: resultId, question, result };
    },
    proposal: (id) => one('SELECT * FROM proposals WHERE id = ?', id),
    propose(session, candidate, nextStage) {
      requireValue(session.role === 'recruiter', 'Only recruiters can propose stage changes.', 403);
      requireValue(STAGES.includes(nextStage) && candidate.stage !== nextStage, 'Choose a different hiring stage.');
      const id = randomBytes(24).toString('hex');
      run('INSERT INTO proposals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, session.role, session.id, candidate.id, candidate.name, candidate.revision, candidate.stage,
        nextStage, Date.now() + 10 * 60_000, 'pending');
      return store.proposal(id);
    },
    decide(session, id, decision) {
      requireValue(session.role === 'recruiter', 'Only recruiters can approve or decline stage changes.', 403);
      return transaction(() => {
        const action = store.proposal(id);
        requireValue(action && action.owner === session.role && action.sessionId === session.id, 'Proposal not found.', 404);
        requireValue(action.state === 'pending' && action.expires > Date.now(), 'This proposal has expired or was already decided.', 409);
        if (decision === 'approve') {
          const update = run('UPDATE candidates SET stage = ?, revision = revision + 1 WHERE id = ? AND revision = ?',
            action.nextStage, action.candidateId, action.revision);
          requireValue(update.changes, 'Candidate changed since this proposal was created. Ask for a new proposal.', 409);
        }
        run('UPDATE proposals SET state = ? WHERE id = ?', decision === 'approve' ? 'approved' : 'declined', id);
        return store.proposal(id);
      });
    },
  };
  return store;
}
