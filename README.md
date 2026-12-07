# Fieldnote Recruiting

Fieldnote is a small recruitment workspace for jobs, candidates, hiring policies, and an approval-gated chat assistant.

## Run with Docker

```sh
docker compose up --build
```

Open the React frontend at [http://localhost:3000](http://localhost:3000) and choose **Demo recruiter** or **Demo viewer**. Docker Compose starts the frontend and API together on port **3000**. Set `APP_PORT` in `.env` to use a different host port.

Compose binds to localhost and stores the workspace in a named SQLite volume. Use `docker compose down` to stop the app and keep the data.

## Run with Node.js

Use Node.js 22.12 or newer. Copy `.env.example` to `.env`, then run:

```sh
npm ci
npm test
npm run build
npm start
```

After `npm start`, open the built frontend at [http://localhost:3000](http://localhost:3000).

For hot reload, run `npm run dev` for the API on port **3000** and `npm run client` for the Vite frontend on port **5173** in separate terminals. Open [http://localhost:5173](http://localhost:5173) to use the app.

## Try the workflows

1. Sign in as a recruiter. Create a job and a candidate, open the candidate, and change their stage.
2. In **Candidates → Import CSV**, use [the messy sample](examples/messy-candidates.csv). On fresh demo data, four candidates are imported and four rows are skipped. The report gives the affected line and reason. The importer normalizes header names, whitespace, email casing, stage aliases, and notice periods such as “2 weeks” or “immediate.” It skips duplicate emails, unknown roles or stages, and invalid addresses.
3. Open **Documents** to view the seeded [hiring policy](examples/hiring-policy.md) or upload a Markdown or plain-text policy. Ask **Who can join soon?** to see current candidates and the policy definition of “soon.” Try **What is our annual revenue?** for an unknown answer.
4. Ask **Move Maya Patel to Interview**. The answer shows the current and proposed stages. Choose **Approve change** or **Decline**, then check the candidate’s record. You can start, reopen, and delete chats from the assistant. A viewer can read records and ask questions.

For hosted AI, put a Groq API key in `.env` as `GROQ_API_KEY` before starting the app. The default model is `openai/gpt-oss-20b`, configurable via `GROQ_MODEL`. Without the key or when Groq is unavailable, the UI identifies the local search mode. The local search covers common pipeline questions and retrieves policy passages by keyword. Groq receives user questions and selected tool data, including candidate names, job, stage, notice period and matching policy excerpts. The candidate tool leaves out email addresses and notes.

## Design decisions

- React shares the hiring-stage definitions with Express. SQLite stores jobs, candidate records, policies, sessions, chat history and proposals in a single database.
- There are two workspace accounts, `recruiter` and `viewer`. A recruiter can write records and a viewer can read records. Each account gets separate chat history. Demo passwords are `recruiter-demo` and `viewer-demo`. For a shared instance, disable demo mode, configure both passwords, and serve the app through HTTPS.
- The Groq integration calls a bounded set of server-side read tools. Sources come from the tool results and the API validates each returned source ID. This checks provenance, while the cited record or excerpt lets the reader verify the answer’s interpretation.
- The assistant handles stage proposals using a constrained command with a full name or email and a stage. The server binds proposals to the creating recruiter session for ten minutes. A separate endpoint checks role, ownership, expiry, and candidate revision. A database transaction applies an approved change once.
- Policy search uses lexical matching over heading-aware excerpts, with a line number for each cited passage. The keyless demo mode supports the sample policy’s “join soon” wording.

`npm test` runs HTTP integration tests using an isolated SQLite database. It covers CRUD, CSV cleanup, policy and record citations, unknown answers, chat history, approval state and permissions, and the Groq tool round trip with a mocked provider.
