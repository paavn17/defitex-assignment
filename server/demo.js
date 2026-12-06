import { readFileSync } from 'node:fs';

export function seedDemo(store) {

  store.transaction(() => {
    if (store.demoSeeded()) return;
    store.markDemoSeeded();
    if (store.jobs().length) return;
    const engineering = store.saveJob({ title: 'Frontend Engineer', department: 'Engineering', location: 'Remote' });
    const design = store.saveJob({ title: 'Product Designer', department: 'Design', location: 'Remote' });
    const success = store.saveJob({ title: 'Customer Success Lead', department: 'Customer Success', location: 'Bengaluru' });
    const candidates = [
      ['Nina Brooks', 'nina.brooks', design.id, 'Hired', 7],
      ['Theo Martin', 'theo.martin', success.id, 'Applied', 30],
      ['Liam Chen', 'liam.chen', design.id, 'Screening', null],
      ['Zoe Williams', 'zoe.williams', engineering.id, 'Offer', 14],
      ['Arjun Mehta', 'arjun.mehta', engineering.id, 'Applied', 30],
      ['Maya Patel', 'maya.patel', engineering.id, 'Screening', 7],
      ['Elena Rodriguez', 'elena.rodriguez', design.id, 'Interview', 0],
    ];
    for (const [name, email, jobId, stage, noticeDays] of candidates) {
      store.saveCandidate({ name, email: email + '@example.com', jobId, stage, noticeDays });
    }
    store.saveDocument('hiring-policy.md', readFileSync(new URL('../examples/hiring-policy.md', import.meta.url), 'utf8').trim());
  });
}
