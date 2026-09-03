'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles, X, Send, ShieldAlert } from 'lucide-react';
import { streamSSE } from '@/lib/sse';
import { adminAuth } from '@/lib/auth';
import AssistantActionModal, { type AssistantAction } from './AssistantActionModal';

interface Msg { role: 'user' | 'assistant'; text: string }
interface Pending { pendingId: string; actions: AssistantAction[] }

export default function AssistantWidget() {
  const [open, setOpen]       = useState(false);
  const [msgs, setMsgs]       = useState<Msg[]>([]);
  const [input, setInput]     = useState('');
  const [busy, setBusy]       = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const sessionId = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, open, pending]);

  function appendDelta(text: string) {
    setMsgs((m) => {
      const next = [...m];
      const last = next[next.length - 1];
      if (last?.role === 'assistant') next[next.length - 1] = { role: 'assistant', text: last.text + text };
      else next.push({ role: 'assistant', text });
      return next;
    });
  }

  async function runStream(path: string, body: unknown) {
    setBusy(true);
    await streamSSE(path, body, adminAuth.getToken(), {
      onEvent: (event, data) => {
        if (event === 'session' && typeof data.sessionId === 'number') {
          sessionId.current = data.sessionId;
        } else if (event === 'delta' && typeof data.text === 'string') {
          appendDelta(data.text);
        } else if (event === 'tool' && typeof data.name === 'string') {
          appendDelta(`\n_⚙️ ${data.name}_\n`);
        } else if (event === 'confirm') {
          setPending({ pendingId: String(data.pendingId), actions: (data.actions as AssistantAction[]) ?? [] });
        } else if (event === 'error') {
          appendDelta(`\n⚠️ ${data.message ?? 'Something went wrong.'}`);
        }
      },
      onError: (message) => appendDelta(`\n⚠️ ${message}`),
    });
    setBusy(false);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    setMsgs((m) => [...m, { role: 'user', text }, { role: 'assistant', text: '' }]);
    await runStream('/admin/assistant', { message: text, sessionId: sessionId.current });
  }

  /**
   * M-49: `edits` carries whatever the admin changed in the review form. The
   * server merges it against each tool's own schema, so what runs is what was
   * approved rather than what the model first proposed.
   */
  async function resolve(approved: boolean, edits?: Record<string, Record<string, unknown>>) {
    if (!pending) return;
    const { pendingId } = pending;
    setPending(null);
    setMsgs((m) => [...m, { role: 'assistant', text: '' }]);
    await runStream('/admin/assistant/confirm', { pendingId, approved, edits });
  }

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-50 size-14 rounded-full bg-brand text-white shadow-lg flex items-center justify-center hover:bg-brand-light transition-colors"
        aria-label="AI Assistant"
      >
        {open ? <X size={22} /> : <Sparkles size={22} />}
      </button>

      {open && (
        <div className="fixed bottom-24 right-5 z-50 w-[24rem] max-w-[calc(100vw-2.5rem)] h-[32rem] flex flex-col rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-brand text-white">
            <p className="font-serif font-semibold flex items-center gap-2"><Sparkles size={16} /> AI Assistant</p>
            <p className="text-xs text-white/70">Create products, publish articles, update orders…</p>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {msgs.length === 0 && (
              <p className="text-sm text-text-muted">Try: “Create a product called Jade Tiger in Dragon Figures” or “How many orders are pending?”</p>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm whitespace-pre-wrap ${
                  m.role === 'user' ? 'bg-brand text-white rounded-br-sm' : 'bg-surface-alt text-text rounded-bl-sm'
                }`}>
                  {m.text || <span className="inline-block animate-pulse text-text-muted">…</span>}
                </div>
              </div>
            ))}

            {pending && (
              <div className="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
                <p className="mb-1 flex items-center gap-1.5 font-medium text-text">
                  <ShieldAlert size={15} className="text-warning" />
                  {pending.actions.length > 1
                    ? `${pending.actions.length} actions need your review`
                    : 'This action needs your review'}
                </p>
                <p className="text-xs text-text-muted">
                  Check the values the assistant filled in — you can change them before it runs.
                </p>
              </div>
            )}
          </div>

          <form onSubmit={send} className="p-3 border-t border-border flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!!pending}
              placeholder={pending ? 'Resolve the action above first…' : 'Ask the assistant…'}
              className="flex-1 px-3 py-2 text-sm border border-border rounded-lg bg-surface focus:outline-none focus:border-brand disabled:opacity-50"
            />
            <button type="submit" disabled={busy || !!pending || !input.trim()} className="size-9 shrink-0 rounded-lg bg-brand text-white flex items-center justify-center disabled:opacity-40 hover:bg-brand-light transition-colors" aria-label="Send">
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      <AssistantActionModal
        open={!!pending}
        actions={pending?.actions ?? []}
        busy={busy}
        onCancel={() => resolve(false)}
        onApprove={(edits) => resolve(true, edits)}
      />
    </>
  );
}
