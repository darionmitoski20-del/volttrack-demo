import { useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { clientRpc } from '@/features/clients/api';
import { errorMessage } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

const CATEGORIES = ['General feedback', 'Something is not working', 'Idea for a feature', 'Question'];
const MAX = 5000;
const FIELD = 'w-full rounded-xl border border-navy-200 bg-white px-3.5 text-base text-ink placeholder:text-ink-subtle focus:border-volt-500 focus:outline-none focus:ring-2 focus:ring-volt-500/40 sm:text-sm';

/** A message to the people who make VoltTracking. */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { access } = useAuth();
  const [category, setCategory] = useState(CATEGORIES[0]!);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) { setError('Please write a message.'); return; }
    setBusy(true);
    setError(null);
    try {
      await clientRpc('send_feedback', { p_category: category, p_message: message, p_email: email.trim() || null, p_page: window.location.pathname });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not send. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Send feedback" className="max-w-md">
      {sent ? (
        <div role="status" className="space-y-4 py-2 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden />
          <div>
            <p className="text-lg font-semibold text-ink">Thank you!</p>
            <p className="mt-1 text-sm text-ink-muted">We got your message and we read every one.</p>
          </div>
          <Button variant="primary" fullWidth onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-4" noValidate>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink">Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${FIELD} h-12`}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink">Message</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MAX} rows={5} placeholder="Tell us what's on your mind…" aria-invalid={!!error && !message.trim()} className={`${FIELD} resize-y py-3`} />
            <span className="mt-1 block text-right text-xs tabular-nums text-ink-muted">{message.length} / {MAX}</span>
          </label>
          {!access && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-ink">Your email <span className="font-normal text-ink-muted">(if you want a reply)</span></span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={`${FIELD} h-12`} />
            </label>
          )}
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} icon={<Send className="h-4 w-4" aria-hidden />}>Send feedback</Button>
        </form>
      )}
    </Modal>
  );
}
