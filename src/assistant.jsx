import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUp, BriefcaseBusiness, FileText, MessageSquare, Plus, Sparkles, Trash2, UserRound } from 'lucide-react';
import { Notice } from './records.jsx';

const questions = ['Who can join soon?', 'When are interview scorecards due?', 'Which jobs are open?'];
const sourceIcons = { candidate: UserRound, document: FileText, job: BriefcaseBusiness };

function Answer({ message, onSource, decide, pendingAction }) {
  const { result } = message;
  const action = result.action;
  const mode = { groq: 'Groq', local: 'Local search', fallback: 'Local search · Groq unavailable' }[result.mode];
  return <div className="chat-turn">
    <div className="user-message">{message.question}</div>
    <div className="assistant-message"><span className="stat-icon violet"><Sparkles size={17} /></span><div className="answer">
      <div className="answer-heading"><strong>Fieldnote assistant</strong>{mode && <small>{mode}</small>}</div>
      {result.statements.map((item, index) => <p key={index}>{item.text}{item.refs.map((ref, refIndex) => {
        const source = result.sources.find((value) => value.ref === ref);
        if (!source) return null;
        return <button key={ref + refIndex} className="citation" onClick={() => onSource(source)} title={source.title} aria-label={'Open source ' + source.title}>[{result.sources.indexOf(source) + 1}]</button>;
      })}</p>)}
      {result.sources.length > 0 && <details className="sources"><summary>Sources ({result.sources.length})</summary>
        <div>{result.sources.map((source, index) => {
          const Icon = sourceIcons[source.type];
          return <button key={source.ref} className="source" onClick={() => onSource(source)}><Icon size={16} /><span><strong>{index + 1}. {source.title}</strong>{source.location && <small>{source.location}</small>}<small>{source.excerpt}</small></span></button>;
        })}</div>
      </details>}
      {action && <div className="approval">
        <strong>{action.candidateName}</strong>
        <div className="approval-stages">{action.previousStage}<ArrowRight size={15} />{action.nextStage}</div>
        {action.state === 'pending' ? <div className="button-group"><button className="button primary" disabled={pendingAction} onClick={() => decide(action, 'approve')}>Approve change</button><button className="button" disabled={pendingAction} onClick={() => decide(action, 'decline')}>Decline</button></div>
          : <small>{{ approved: 'Change approved', declined: 'Change declined', expired: 'Proposal expired', unavailable: 'Approval is available in the session that created this proposal' }[action.state]}</small>}
      </div>}
    </div></div>
  </div>;
}

export function Assistant({ api, settings, writable, onSource, onChange }) {
  const [chats, setChats] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [working, setWorking] = useState(false);
  const [pendingAction, setPendingAction] = useState(false);
  const [error, setError] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const end = useRef();
  const input = useRef();
  useEffect(() => { api('/chats').then(setChats).catch((failure) => setError(failure.message)); }, [api]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, pendingQuestion]);

  function reset() {
    setActive(null); setMessages([]); setError(''); setDraft(''); setDeleteConfirm(false);
    input.current?.focus();
  }
  async function openChat(id) {
    setWorking(true); setDeleteConfirm(false); setError('');
    try {
      const chat = await api('/chats/' + id);
      setActive(chat.id); setMessages(chat.messages); setDraft('');
    } catch (failure) { setError(failure.message); }
    finally { setWorking(false); }
  }
  async function send(raw = draft) {
    const question = raw.trim();
    if (!question || working) return;
    setDraft(''); setError(''); setWorking(true); setPendingQuestion(question);
    try {
      const { chat, message } = await api('/messages', { method: 'POST', body: { chatId: active, question } });
      setActive(chat.id);
      setChats((current) => current.some((item) => item.id === chat.id) ? current : [chat, ...current]);
      setMessages((current) => [...current, message]);
    } catch (failure) { setError(failure.message); setDraft(question); }
    finally { setWorking(false); setPendingQuestion(''); }
  }
  async function removeChat() {
    if (!deleteConfirm) { setDeleteConfirm(true); return; }
    setWorking(true); setError('');
    try {
      await api('/chats/' + active, { method: 'DELETE' });
      setChats((current) => current.filter((chat) => chat.id !== active));
      reset();
    } catch (failure) { setError(failure.message); }
    finally { setWorking(false); }
  }
  async function decide(action, decision) {
    setPendingAction(true); setError('');
    try {
      const next = await api('/proposals/' + action.id + '/decision', { method: 'POST', body: { decision } });
      setMessages((current) => current.map((message) => message.result.action?.id === next.id
        ? { ...message, result: { ...message.result, action: next } } : message));
      if (next.state === 'approved') onChange();
    } catch (failure) { setError(failure.message); }
    finally { setPendingAction(false); }
  }
  const busy = working || pendingAction;
  const suggestions = writable && settings.demo ? [...questions, 'Move Maya Patel to Interview'] : questions;
  return <>
    <div className="page-heading"><div><h1>Recruiting assistant</h1><p>{writable ? 'Ask about live records and policies, or propose a stage change.' : 'Ask about live candidate records, open jobs, and hiring policies.'}</p></div><span className="engine"><i />{settings.assistantMode === 'groq' ? 'Groq enabled' : 'Local search mode'}</span></div>
    <section className="card assistant-layout">
      <aside className="chat-history" aria-label="Chat history">
        <button className="button" disabled={busy} onClick={reset}><Plus size={16} /> New chat</button>
        <div className="chat-list"><h2>Recent chats</h2>{!chats.length && <p className="muted">Your chats will appear here.</p>}{chats.map((chat) => <button key={chat.id} disabled={busy} onClick={() => openChat(chat.id)} className={chat.id === active ? 'chat-link selected' : 'chat-link'} title={chat.title}><MessageSquare size={15} /><span>{chat.title}</span></button>)}</div>
      </aside>
      <div className="chat-main">
        {active && <div className="chat-top"><strong>{chats.find((chat) => chat.id === active)?.title ?? 'Chat'}</strong><button className={deleteConfirm ? 'button danger' : 'icon-button'} aria-label={deleteConfirm ? 'Confirm delete chat' : 'Delete chat'} disabled={busy} onClick={removeChat}><Trash2 size={16} />{deleteConfirm && 'Confirm delete'}</button></div>}
        <div className="chat-messages" role="log" aria-live="polite">
          {!messages.length && !pendingQuestion && <div className="chat-welcome"><span className="banner-icon"><Sparkles size={29} /></span><h2>What would you like to know?</h2><div className="suggestions">{suggestions.map((item) => <button className="button" key={item} disabled={busy} onClick={() => send(item)}>{item}<ArrowRight size={15} /></button>)}</div></div>}
          {messages.map((message) => <Answer key={message.id} {...{ message, onSource, decide, pendingAction }} />)}
          {pendingQuestion && <div className="chat-turn"><div className="user-message">{pendingQuestion}</div><p className="muted">Checking the workspace…</p></div>}
          <div ref={end} />
        </div>
        <div className="composer">
          {error && <Notice>{error}</Notice>}
          <form onSubmit={(event) => { event.preventDefault(); send(); }}><input ref={input} aria-label="Message the recruiting assistant" placeholder="Ask about your hiring pipeline…" maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} /><button type="submit" className="button primary send" disabled={busy || !draft.trim()} aria-label="Send message"><ArrowUp size={19} /></button></form>
          {writable && <p>Stage changes require your approval.</p>}
        </div>
      </div>
    </section>
  </>;
}
