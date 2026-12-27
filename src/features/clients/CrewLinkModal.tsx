import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { Modal } from '@/components/ui/Modal';
import { clientRpc, linkUrl } from './api';

interface CrewLink { token: string; limit: number | null; people: { user_id: string; name: string; pin: boolean }[] }

/** Owner of a client company: one link for the whole crew, and a new PIN for somebody who forgot it. */
export function CrewLinkModal({ onClose }: { onClose: () => void }) {
  const { access } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['crew-link', access?.company], queryFn: () => clientRpc<CrewLink>('client_crew_link') });
  const url = q.data ? linkUrl(q.data.token) : '';
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;

  const share = () => { void navigator.share({ title: 'VoltTracking', text: `Join ${access?.company} on VoltTracking:`, url }).catch(() => undefined); };
  const reset = async (id: string) => {
    setBusy(id);
    setError(null);
    try { await clientRpc('client_reset_pin', { p_user: id }); await qc.invalidateQueries({ queryKey: ['crew-link'] }); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };

  return (
    <Modal open onClose={onClose} title="Add your crew">
      {q.isError ? <p role="alert" className="text-sm text-red-700">{errorMessage(q.error)}</p> : (
        <div className="space-y-6">
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">Send this link to your crew. Each person enters their name and chooses a PIN.</p>
            <p className="select-all break-all rounded-xl bg-navy-50 px-4 py-3 text-sm text-ink">{url || 'Loading…'}</p>
            <div className="flex flex-wrap gap-2">
              {canShare && <Button variant="primary" disabled={!url} onClick={share} icon={<Share2 className="h-4 w-4" aria-hidden />}>Share link</Button>}
              <CopyButton value={url} label="Copy link" />
            </div>
            {q.data?.limit && <p className="text-sm text-ink-muted">Your plan has room for {q.data.limit} workers.</p>}
          </div>
          {!!q.data?.people.length && (
            <div>
              <h3 className="mb-1 text-base font-semibold text-ink">Somebody forgot their PIN?</h3>
              {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
              <ul className="divide-y divide-navy-100">
                {q.data.people.map((p) => (
                  <li key={p.user_id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 truncate text-sm text-ink">{p.name}</span>
                    {p.pin ? <Button size="sm" loading={busy === p.user_id} onClick={() => void reset(p.user_id)}>Reset PIN</Button> : <span className="text-sm text-ink-muted">Chooses a new PIN next time</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
