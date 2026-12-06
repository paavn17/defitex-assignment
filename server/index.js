import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { seedDemo } from './demo.js';
import { openStore } from './store.js';

const demo = process.env.DEMO_MODE === 'true';
const credentials = {
  recruiter: process.env.RECRUITER_PASSWORD || (demo ? 'recruiter-demo' : ''),
  viewer: process.env.VIEWER_PASSWORD || (demo ? 'viewer-demo' : ''),
};
if (!credentials.recruiter || !credentials.viewer) {
  throw new Error('Set RECRUITER_PASSWORD and VIEWER_PASSWORD, or enable DEMO_MODE for local evaluation.');
}
const store = openStore(process.env.DATABASE_PATH || './data/fieldnote.sqlite');
if (demo) seedDemo(store);
const app = createApp({
  store, credentials, demo,
  assistantOptions: { apiKey: process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL || undefined },
  clientDir: fileURLToPath(new URL('../dist', import.meta.url)),
});
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log('Fieldnote is listening on port ' + port));
