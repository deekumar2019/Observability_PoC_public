import { useRef, useState } from 'react';
import { useData } from '@/lib/data';
import { errorText } from '@/lib/format';
import { useAuth } from '@/hooks/auth.context';

type Message = { id: number; role: 'user' | 'agent' | 'error'; text: string };

/** Free-form chat backed by the same Data Agent. Answers render as text only, never as chart data. */
export function AskPanel({ onClose }: { onClose: () => void }) {
  const { filters, backend } = useData();
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);
  const MAX = 600;

  const submit = async () => {
    const q = question.trim();
    if (!q || busy) return;
    setQuestion('');
    setBusy(true);
    setMessages((m) => [...m, { id: nextId.current++, role: 'user', text: q }]);
    try {
      const r = await backend.ask(q, filters);
      setMessages((m) => [...m, r.errorCode ? { id: nextId.current++, role: 'error', text: errorText(r.errorCode) } : { id: nextId.current++, role: 'agent', text: r.answer }]);
    } catch {
      setMessages((m) => [...m, { id: nextId.current++, role: 'error', text: errorText('unavailable') }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside aria-label="Ask Observability" className="flex h-full w-full flex-col border-l border-[#223256] bg-[#0e182e] md:w-96">
      <header className="flex items-center justify-between border-b border-[#223256] px-3 py-2">
        <h2 className="text-sm font-semibold text-[#e6ecf8]">Ask Observability</h2>
        <button type="button" onClick={onClose} aria-label="Close Ask Observability" className="rounded px-2 text-[#8ea0c4] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#4cc2ff]">
          ✕
        </button>
      </header>
      <p className="px-3 pt-2 text-xs text-[#8ea0c4]">Answers come from the published Observability Data Agent for the selected UTC range{filters.agent ? ` and agent “${filters.agent}”` : ''}. A response may take up to a few minutes.</p>
      <div className="flex-1 space-y-2 overflow-y-auto p-3" role="log" aria-live="polite" aria-label="Conversation">
        {messages.map((m) => (
          <div key={m.id} className={`whitespace-pre-wrap rounded px-3 py-2 text-sm ${m.role === 'user' ? 'ml-6 bg-[#1b2e55] text-[#e6ecf8]' : m.role === 'error' ? 'border border-[#f0616d]/40 text-[#f0616d]' : 'mr-6 bg-[#111d36] text-[#e6ecf8]'}`} role={m.role === 'error' ? 'alert' : undefined}>
            {m.text}
          </div>
        ))}
        {busy ? (
          <p role="status" className="text-xs text-[#8ea0c4]">
            Waiting for the Data Agent… this can take up to 10 minutes for complex questions.
          </p>
        ) : null}
      </div>
      <form
        className="border-t border-[#223256] p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="sr-only" htmlFor="ask-input">
          Question
        </label>
        <textarea id="ask-input" value={question} maxLength={MAX} onChange={(e) => setQuestion(e.target.value)} rows={3} placeholder="e.g. Which agent has the most failed transactions?" className="w-full resize-none rounded border border-[#223256] bg-[#0b1426] p-2 text-sm text-[#e6ecf8]" />
        <div className="mt-1 flex items-center justify-between text-xs text-[#8ea0c4]">
          <span>
            {question.length}/{MAX}
          </span>
          <button type="submit" disabled={busy || !question.trim()} className="rounded bg-[#4cc2ff] px-3 py-1 font-medium text-[#0b1426] disabled:opacity-40">
            Ask
          </button>
        </div>
      </form>
    </aside>
  );
}

export function UserChip() {
  const auth = useAuth();
  const label = auth.session?.user?.email ?? 'Signed in';
  return <span className="max-w-40 truncate text-xs text-[#8ea0c4]" title={label}>{label}</span>;
}
