import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Upload, X } from 'lucide-react';
import { STAGES } from '../shared/stages.js';
import messyCsv from '../examples/messy-candidates.csv?url';
import policyExample from '../examples/hiring-policy.md?url';

export function Notice({ children }) { return <div className="notice" role="alert">{children}</div>; }
export function noticeLabel(days) {
  if (days == null) return 'Unknown';
  if (days === 0) return 'Immediate';
  return days + (days === 1 ? ' day' : ' days');
}

function Modal({ title, close, children }) {
  const element = useRef();
  useEffect(() => { element.current.showModal(); }, []);
  return <dialog ref={element} className="modal" onCancel={(event) => { event.preventDefault(); close(); }} aria-labelledby="modal-title">
    <div className="modal-title"><h2 id="modal-title">{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={close}><X size={21} /></button></div>
    {children}
  </dialog>;
}

export function RecordDialog({ kind, item, api, jobs, writable, updated, close }) {
  const [form, setForm] = useState(item ?? (kind === 'candidate'
    ? { name: '', email: '', jobId: jobs[0]?.id ?? '', stage: 'Applied', noticeDays: '', notes: '' }
    : { title: '', department: '', location: '', status: 'Open' }));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const collection = { candidate: 'candidates', job: 'jobs', document: 'documents' }[kind];
  const path = '/' + collection + (item ? '/' + item.id : '');
  const canEdit = writable && kind !== 'document';
  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });

  async function submit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      await api(path, { method: item ? 'PUT' : 'POST', body: form });
      updated(kind === 'candidate' ? 'Candidate saved.' : 'Job saved.');
    } catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }
  async function remove() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setError('');
    setPending(true);
    try { await api(path, { method: 'DELETE' }); updated('Record deleted.'); }
    catch (failure) { setError(failure.message); setConfirmDelete(false); }
    finally { setPending(false); }
  }
  const title = kind === 'document' ? item.name : item ? (kind === 'job' ? item.title : item.name) : 'Add ' + kind;
  return <Modal title={title} close={close}>
    <form onSubmit={submit}>
      <div className="modal-body">
        {error && <Notice>{error}</Notice>}
        {kind === 'document' && <pre className="document-text">{item.content}</pre>}
        {kind === 'candidate' && <fieldset disabled={!canEdit || pending}>
          <label>Full name<input name="name" value={form.name} onChange={change} maxLength={120} required /></label>
          <label>Email<input type="email" name="email" value={form.email} onChange={change} maxLength={254} required /></label>
          <div className="form-grid">
            <label>Job<select name="jobId" value={form.jobId} onChange={change} required><option value="" disabled>Select a job</option>{jobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}</select></label>
            <label>Hiring stage<select name="stage" value={form.stage} onChange={change}>{STAGES.map((stage) => <option key={stage}>{stage}</option>)}</select></label>
          </div>
          {!jobs.length && <Notice>Create a job before adding a candidate.</Notice>}
          <label>Notice period in days<input type="number" name="noticeDays" value={form.noticeDays ?? ''} onChange={change} min={0} max={365} placeholder="Leave blank if unknown" /></label>
          <label>Notes<textarea name="notes" value={form.notes} onChange={change} maxLength={2000} rows={3} /></label>
        </fieldset>}
        {kind === 'job' && <fieldset disabled={!canEdit || pending}>
          <label>Job title<input name="title" value={form.title} onChange={change} maxLength={120} required /></label>
          <label>Department<input name="department" value={form.department} onChange={change} maxLength={100} /></label>
          <label>Location<input name="location" value={form.location} onChange={change} maxLength={100} /></label>
          <label>Status<select name="status" value={form.status} onChange={change}><option>Open</option><option>Closed</option></select></label>
        </fieldset>}
        {confirmDelete && <Notice>Click Confirm delete to permanently remove this {kind}.</Notice>}
      </div>
      <div className="modal-actions">
        {item && writable && <button className="button danger" type="button" onClick={remove} disabled={pending}>{confirmDelete ? 'Confirm delete' : 'Delete'}</button>}
        {kind === 'document' && <a className="text-button" href={policyExample} download="hiring-policy.md"><Download size={15} /> Sample policy</a>}
        <button className="button push" type="button" onClick={close}>{canEdit ? 'Cancel' : 'Close'}</button>
        {canEdit && <button className="button primary" disabled={pending || (kind === 'candidate' && !jobs.length)}>{pending ? 'Saving…' : 'Save ' + kind}</button>}
      </div>
    </form>
  </Modal>;
}

export function FileDialog({ api, close, onImport, updated, kind }) {
  const importing = kind === 'import';
  const [file, setFile] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  async function handle(event) {
    event.preventDefault();
    if (!file) return;
    if (file.size > (importing ? 1_500_000 : 600_000)) { setError('This file exceeds the upload size limit.'); return; }
    setError('');
    setPending(true);
    try {
      const value = await api(importing ? '/imports/candidates' : '/documents', { method: 'POST', body: { name: file.name, content: await file.text() } });
      if (importing) { setReport(value); onImport(); }
      else updated('Policy uploaded.');
    } catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }
  return <Modal title={importing ? 'Import candidates' : 'Upload policy'} close={close}>
    <form onSubmit={handle}>
      <div className="modal-body">
        <p className="muted">{importing ? 'Your CSV needs candidate names, emails, and existing job titles. Invalid rows are reported after import.' : 'Choose a .md or .txt document to make its contents searchable in the assistant.'}</p>
        <label className="file-picker"><FileText size={22} /><span>{file?.name || 'Choose a file'}</span><input type="file" accept={importing ? '.csv,text/csv' : '.txt,.md,text/plain,text/markdown'} onChange={(event) => { setFile(event.target.files[0]); setReport(null); setError(''); }} required /></label>
        <a className="text-button" href={importing ? messyCsv : policyExample} download={importing ? 'messy-candidates.csv' : 'hiring-policy.md'}><Download size={15} /> {importing ? 'Download messy sample CSV' : 'Download sample policy'}</a>
        {error && <Notice>{error}</Notice>}
        {report && <div className="import-report" role="status"><strong>{report.imported} imported · {report.rejected.length} skipped</strong>
          {report.rejected.length > 0 && <ul>{report.rejected.map((row) => <li key={row.line}>Line {row.line}. {row.reason}</li>)}</ul>}
        </div>}
      </div>
      <div className="modal-actions"><button className="button push" type="button" onClick={close}>{report ? 'Done' : 'Cancel'}</button><button className="button primary" disabled={pending || !file || Boolean(report)}><Upload size={16} /> {pending ? 'Working…' : importing ? 'Import CSV' : 'Upload policy'}</button></div>
    </form>
  </Modal>;
}
