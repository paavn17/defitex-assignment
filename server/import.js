import { parse } from 'csv-parse/sync';
import { STAGES } from '../shared/stages.js';
import { candidateFields, cleanText, HttpError, requireValue } from './validation.js';

const aliases = new Map(Object.entries({
  name: 'name', fullname: 'name', candidatename: 'name',
  email: 'email', emailaddress: 'email',
  job: 'job', jobtitle: 'job', role: 'job', position: 'job',
  stage: 'stage', status: 'stage', hiringstage: 'stage',
  notice: 'noticeDays', noticeperiod: 'noticeDays', noticedays: 'noticeDays', availability: 'noticeDays',
  notes: 'notes',
}));
const stageAliases = new Map(Object.entries({
  new: 'Applied', application: 'Applied', 'phone screen': 'Screening', interviewing: 'Interview', offered: 'Offer',
}));

function readNotice(value) {
  const notice = cleanText(value).toLowerCase();
  if (['', 'unknown', 'n/a', 'na', 'tbd', '-'].includes(notice)) return null;
  if (['immediate', 'immediately', 'asap'].includes(notice)) return 0;
  const match = /^(\d+)\s*(days?|weeks?|d|w)?$/.exec(notice);
  requireValue(match, 'Unrecognized notice period. Use days, weeks, immediate, or unknown.');
  return Number(match[1]) * (/^w/.test(match[2] ?? '') ? 7 : 1);
}

export function importCandidates(store, content) {
  requireValue(typeof content === 'string' && content.length > 0 && content.length <= 500_000, 'Provide a CSV file of up to 500,000 characters.');
  let records;
  try {
    records = parse(content.replace(/\r\n?/g, '\n'), { bom: true, trim: true, skip_empty_lines: true, relax_column_count: true, info: true });
  } catch (error) {
    throw new HttpError(400, 'Invalid CSV near line ' + (error.lines ?? '?') + '. Check quoting and separators.');
  }
  requireValue(records.length >= 2 && records.length <= 1001, 'Provide a header and 1–1,000 rows.');
  const headers = records[0].record.map((item) => aliases.get(item.toLowerCase().replace(/[^a-z]/g, '')));
  const recognized = headers.filter(Boolean);
  requireValue(['name', 'email', 'job'].every((field) => headers.includes(field)), 'CSV requires name, email and job title columns.');
  requireValue(new Set(recognized).size === recognized.length, 'CSV contains duplicate recognized columns.');
  const report = { imported: 0, rejected: [] };

  return store.transaction(() => {
    for (const { record, info } of records.slice(1)) {
      try {
        requireValue(record.length === headers.length, 'Column count does not match the header.');
        const row = Object.fromEntries(recognized.map((field) => [field, record[headers.indexOf(field)]]));
        const stageText = cleanText(row.stage).toLowerCase();
        const stage = STAGES.find((value) => value.toLowerCase() === stageText) ?? stageAliases.get(stageText);
        requireValue(!stageText || stage, 'Unknown hiring stage.');
        const job = store.jobByTitle(cleanText(row.job));
        requireValue(job, 'Unknown job title. Add the job before importing.');
        const fields = candidateFields({ ...row, jobId: job.id, stage, noticeDays: readNotice(row.noticeDays) });
        store.saveCandidate(fields);
        report.imported++;
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        report.rejected.push({ line: info.lines, reason: error.message });
      }
    }
    return report;
  });
}
