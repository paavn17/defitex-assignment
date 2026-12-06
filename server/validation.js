import { STAGES } from '../shared/stages.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireValue(condition, message, status = 400) {
  if (!condition) throw new HttpError(status, message);
}

export function cleanText(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function validId(value) {
  const id = Number(value);
  requireValue(Number.isSafeInteger(id) && id > 0, 'Invalid record ID.');
  return id;
}

export function jobFields(input) {
  const title = cleanText(input.title);
  const department = cleanText(input.department);
  const location = cleanText(input.location);
  const status = input.status ?? 'Open';
  requireValue(title && title.length <= 120, 'Enter a job title of up to 120 characters.');
  requireValue(department.length <= 100 && location.length <= 100, 'Department and location must be 100 characters or fewer.');
  requireValue(['Open', 'Closed'].includes(status), 'Invalid job status.');
  return { title, department, location, status };
}

export function candidateFields(input) {
  const name = cleanText(input.name);
  const email = cleanText(input.email).toLowerCase();
  const jobId = validId(input.jobId);
  const stage = input.stage ?? 'Applied';
  const noticeDays = input.noticeDays === '' || input.noticeDays == null ? null : Number(input.noticeDays);
  const notes = String(input.notes ?? '').trim();
  requireValue(name && name.length <= 120, 'Enter a candidate name of up to 120 characters.');
  requireValue(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
  requireValue(STAGES.includes(stage), 'Unknown hiring stage.');
  requireValue(noticeDays === null || (Number.isInteger(noticeDays) && noticeDays >= 0 && noticeDays <= 365), 'Notice period must be a whole number between 0 and 365 days.');
  requireValue(notes.length <= 2000, 'Notes must be 2,000 characters or fewer.');
  return { name, email, jobId, stage, noticeDays, notes };
}
