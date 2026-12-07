import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, ArrowUpRight, BriefcaseBusiness, ChevronDown, ChevronRight, ClipboardList, Eye, FileText, Layers3, LayoutGrid, LogOut, Plus, Search, Sparkles, Upload, UserRound, UsersRound } from 'lucide-react';
import { STAGES } from '../shared/stages.js';
import { RecordDialog, FileDialog, Notice, noticeLabel } from './records.jsx';
import { Assistant } from './assistant.jsx';
import './style.css';

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { status: response.status });
  return data;
}

function Brand() {
  return <div className="brand"><span className="brand-icon"><Layers3 size={21} strokeWidth={2.5} /></span><span>Fieldnote<small>Recruiting workspace</small></span></div>;
}
const navigation = [['Overview', LayoutGrid], ['Candidates', UsersRound], ['Jobs', BriefcaseBusiness], ['Documents', FileText], ['Assistant', Sparkles]];

function readLogin() {
  try { return JSON.parse(sessionStorage.getItem('fieldnote-session')); } catch { return null; }
}

function Login({ settings, onLogin, settingsError }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(values) {
    setError('');
    setPending(true);
    try { onLogin(await request('/login', { method: 'POST', body: values })); }
    catch (failure) { setError(failure.message); }
    finally { setPending(false); }
  }
  return <main className="login-shell">
    <section className="login-story"><Brand /><div>
      <span className="login-emblem"><UsersRound size={35} /></span>
      <h1>Good hires start with a clear pipeline.</h1>
      <p>Track candidates, keep hiring policies handy, and find answers with sources you can check.</p>
    </div></section>
    <section className="login-form"><div><h2>Sign in</h2><p>Open your recruiting workspace.</p>
      <form onSubmit={(event) => { event.preventDefault(); submit(Object.fromEntries(new FormData(event.currentTarget))); }}>
        <label>Username<input name="username" autoComplete="username" required /></label>
        <label>Password<input name="password" autoComplete="current-password" type="password" required /></label>
        {(error || settingsError) && <Notice>{error || settingsError}</Notice>}
        <button className="button primary" disabled={pending}>Sign in <ArrowRight size={16} /></button>
      </form>
      {settings.demo && <div className="demo-options">
        <span>Try the workspace with sample data</span>
        <button className="button" disabled={pending} onClick={() => submit({ username: 'recruiter', password: 'recruiter-demo' })}>Demo recruiter</button>
        <button className="button ghost" disabled={pending} onClick={() => submit({ username: 'viewer', password: 'viewer-demo' })}>Demo viewer</button>
      </div>}
    </div></section>
  </main>;
}

function Stage({ stage }) {
  return <span className={'stage stage-' + stage.toLowerCase()}><i />{stage}</span>;
}

function CandidateTable({ candidates, jobs, onOpen, compact }) {
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const [job, setJob] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = candidates.filter((candidate) => (!stage || candidate.stage === stage) &&
    (!job || candidate.jobId === Number(job)) && [candidate.name, candidate.email, candidate.jobTitle].some((value) => value.toLowerCase().includes(query)));
  return <>
    {!compact && <div className="filters">
      <label className="search"><Search size={16} /><input aria-label="Search candidates" placeholder="Search candidates…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label className="select-shell"><select aria-label="Filter by job" value={job} onChange={(event) => setJob(event.target.value)}><option value="">All jobs</option>{jobs.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><ChevronDown size={14} /></label>
      <label className="select-shell"><select aria-label="Filter by stage" value={stage} onChange={(event) => setStage(event.target.value)}><option value="">All stages</option>{STAGES.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={14} /></label>
    </div>}
    <div className="table-scroll"><table>
      <thead><tr><th>Candidate</th><th>Job</th><th>Stage</th><th>Availability</th><th aria-label="Open candidate" /></tr></thead>
      <tbody>{filtered.map((candidate) => <tr key={candidate.id}>
        <td><button className="person" onClick={() => onOpen(candidate)}><span className={'avatar avatar-' + candidate.id % 5}>{candidate.name.split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('')}</span><span><strong>{candidate.name}</strong><small>{candidate.email}</small></span></button></td>
        <td>{candidate.jobTitle}</td><td><Stage stage={candidate.stage} /></td><td>{noticeLabel(candidate.noticeDays)}</td>
        <td><button className="icon-button" aria-label={'Open ' + candidate.name} onClick={() => onOpen(candidate)}><ChevronRight size={16} /></button></td>
      </tr>)}</tbody>
    </table></div>
    {!filtered.length && <div className="empty"><UsersRound size={24} /><p>{candidates.length ? 'No candidates match your filters.' : 'No candidates yet.'}</p></div>}
    {!compact && <div className="table-footer">{filtered.length} of {candidates.length} candidates</div>}
  </>;
}

function Overview({ candidates, jobs, open, go, writable }) {
  const stats = [
    ['Total candidates', candidates.length, UsersRound, 'violet'],
    ['In interview', candidates.filter((item) => item.stage === 'Interview').length, ClipboardList, 'blue'],
    ['Offers out', candidates.filter((item) => item.stage === 'Offer').length, FileText, 'amber'],
    ['Open jobs', jobs.filter((item) => item.status === 'Open').length, BriefcaseBusiness, 'green'],
  ];
  return <>
    <div className="page-heading">
      <div>
        <h1>{writable ? 'Recruiting overview' : 'Hiring pipeline'}</h1>
        <p>{writable ? 'See where candidates stand in your hiring pipeline.' : 'Browse candidates, open roles, and hiring policies with read-only access.'}</p>
      </div>
      {writable && <button className="button primary" onClick={() => open('candidate')}><Plus size={17} /> Add candidate</button>}
    </div>
    <div className="stats-grid">{stats.map(([label, number, Icon, color]) => <div className="stat card" key={label}><span className={'stat-icon ' + color}><Icon size={19} /></span><span><span className="stat-label">{label}</span><strong>{number}</strong></span></div>)}</div>
    <button className="assistant-banner" onClick={() => go('Assistant')}>
      <span className="banner-icon"><Sparkles size={24} /></span><span><strong>Who can join soon?</strong><small>Check candidate availability against your hiring policy.</small></span><span className="banner-link">Open assistant <ArrowUpRight size={17} /></span>
    </button>
    <section className="card records">
      <div className="section-heading"><h2>Recent candidates</h2><button className="button ghost" onClick={() => go('Candidates')}>View all <ArrowRight size={15} /></button></div>
      <CandidateTable candidates={candidates.slice(0, 5)} jobs={jobs} onOpen={(item) => open('candidate', item)} compact />
    </section>
  </>;
}

function Workspace({ login, settings, signOut }) {
  const [page, setPage] = useState('Overview');
  const [data, setData] = useState({ jobs: [], candidates: [], documents: [] });
  const [dialog, setDialog] = useState(null);
  const [failure, setFailure] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const writable = login.role === 'recruiter';

  const api = useCallback(async (path, options) => {
    try { return await request(path, { ...options, token: login.token }); }
    catch (error) {
      if (error.status === 401) signOut();
      throw error;
    }
  }, [login.token, signOut]);
  const refresh = useCallback(async () => {
    try {
      const [jobs, candidates, documents] = await Promise.all(['/jobs', '/candidates', '/documents'].map((path) => api(path)));
      setData({ jobs, candidates, documents });
      setFailure('');
    } catch (error) { setFailure(error.message); }
    finally { setLoading(false); }
  }, [api]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  function open(kind, item) { setDialog({ kind, item }); }
  async function openSource(source) {
    try {
      const path = { candidate: '/candidates/', job: '/jobs/', document: '/documents/' }[source.type];
      open(source.type, await api(path + source.id));
    } catch { setToast('This source is no longer available.'); }
  }
  function updated(message) { setDialog(null); setToast(message); refresh(); }
  async function logout() {
    try { await api('/logout', { method: 'POST' }); } catch { /* The local session can still be cleared. */ } finally { signOut(); }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Workspace"><span className="nav-label">WORKSPACE</span>{navigation.map(([title, Icon]) => <button key={title} onClick={() => setPage(title)} className={page === title ? 'nav-item active' : 'nav-item'} aria-label={title} aria-current={page === title ? 'page' : undefined}><Icon size={19} /><span>{title}</span></button>)}</nav>
      <div className="profile"><span className="avatar avatar-0"><UserRound size={17} /></span><span className="profile-label"><strong>{writable ? 'Recruiter' : 'Viewer'}</strong><small>{settings.demo ? 'Demo account' : 'Fieldnote account'}</small></span><button className="icon-button" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div><span>{writable ? 'Workspace' : 'Viewer workspace'}</span><ChevronRight size={14} /><strong>{page}</strong></div>
        {writable
          ? settings.demo && <span className="workspace-status"><i /> Demo workspace</span>
          : <span className="workspace-status read-only"><Eye size={14} /> Read-only</span>}
      </header>
      <main className="main">
        {failure && <Notice>{failure} <button className="text-button" onClick={refresh}>Retry</button></Notice>}
        {loading ? <div className="empty" role="status">Loading workspace…</div> : <>
          {page === 'Overview' && <Overview {...data} open={open} go={setPage} writable={writable} />}
          {page === 'Candidates' && <>
            <div className="page-heading"><div><h1>Candidates</h1><p>{writable ? 'View applicants and move them through your hiring stages.' : 'Browse applicants, current hiring stages, and availability.'}</p></div>{writable && <div className="button-group"><button className="button" onClick={() => open('import')}><Upload size={16} /> Import CSV</button><button className="button primary" onClick={() => open('candidate')}><Plus size={17} /> Add candidate</button></div>}</div>
            <section className="card records"><CandidateTable {...data} onOpen={(item) => open('candidate', item)} /></section>
          </>}
          {page === 'Jobs' && <>
            <div className="page-heading"><div><h1>Jobs</h1><p>{writable ? 'Manage roles and see how many candidates are assigned to each.' : 'Browse roles and see how many candidates are assigned to each.'}</p></div>{writable && <button className="button primary" onClick={() => open('job')}><Plus size={17} /> Add job</button>}</div>
            <section className="card records">{data.jobs.length ? data.jobs.map((item) => <button className="record-row" key={item.id} onClick={() => open('job', item)}><span className="stat-icon violet"><BriefcaseBusiness size={19} /></span><span><strong>{item.title}</strong><small>{[item.department, item.location].filter(Boolean).join(' · ') || 'No department or location'}</small></span><span className="list-meta">{item.candidateCount} {item.candidateCount === 1 ? 'candidate' : 'candidates'}</span><span className={'stage stage-' + (item.status === 'Open' ? 'hired' : 'applied')}><i />{item.status}</span><ChevronRight size={16} /></button>) : <div className="empty"><BriefcaseBusiness size={24} /><p>No jobs yet.</p></div>}</section>
          </>}
          {page === 'Documents' && <>
            <div className="page-heading"><div><h1>Documents</h1><p>{writable ? 'Upload Markdown or text policies that the assistant can cite.' : 'Read the hiring policies available to the assistant.'}</p></div>{writable && <button className="button primary" onClick={() => open('upload')}><Upload size={16} /> Upload policy</button>}</div>
            <section className="card records">{data.documents.length ? data.documents.map((item) => <button className="record-row" key={item.id} onClick={() => openSource({ type: 'document', id: item.id })}><span className="stat-icon violet"><FileText size={19} /></span><span><strong>{item.name}</strong><small>{item.characters.toLocaleString()} characters</small></span><ChevronRight className="end" size={16} /></button>) : <div className="empty"><FileText size={24} /><p>No policies uploaded.</p></div>}</section>
          </>}
          {page === 'Assistant' && <Assistant api={api} settings={settings} writable={writable} onSource={openSource} onChange={refresh} />}
        </>}
      </main>
    </div>
    {dialog && (['import', 'upload'].includes(dialog.kind)
      ? <FileDialog kind={dialog.kind} api={api} close={() => setDialog(null)} onImport={refresh} updated={updated} />
      : <RecordDialog {...dialog} api={api} jobs={data.jobs} writable={writable} updated={updated} close={() => setDialog(null)} />)}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function App() {
  const [login, setLogin] = useState(readLogin);
  const [settings, setSettings] = useState({ demo: false, assistantMode: 'local' });
  const [settingsError, setSettingsError] = useState('');
  const signOut = useCallback(() => { sessionStorage.removeItem('fieldnote-session'); setLogin(null); }, []);
  useEffect(() => { request('/settings').then(setSettings).catch(() => setSettingsError('The workspace API is currently unavailable.')); }, []);
  function signIn(session) {
    sessionStorage.setItem('fieldnote-session', JSON.stringify(session));
    setLogin(session);
  }
  return login ? <Workspace login={login} settings={settings} signOut={signOut} /> : <Login settings={settings} settingsError={settingsError} onLogin={signIn} />;
}

createRoot(document.getElementById('root')).render(<App />);
