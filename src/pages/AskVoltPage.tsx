import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Camera, Copy, Check, List, Mic, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { compressImage } from '@/lib/imageCompression';
import { errorMessage } from '@/lib/supabase';
import { Markdown, plainText } from '@/features/askvolt/Markdown';
import { askVoltPhotoUrl, useAiChats, useAiMessages, useAiUsageToday, useAskVolt, useDeleteAiChat } from '@/hooks/useAskVolt';
import { DemoNote, useDemoAiLeft } from '@/hooks/useDemo';
import type { AiChat } from '@/lib/database.types';

interface SpeechRec {
  lang: string; interimResults: boolean; start: () => void; stop: () => void;
  onresult: (e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
  onend: () => void; onerror: () => void;
}

const Q_LIMIT = 50;
const P_LIMIT = 10;

/** Ask Volt — the AI assistant. Same page for owner (/app/ask) and employee (/me/ask). */
export function AskVoltPage() {
  const { role } = useAuth();
  const isOwner = role === 'owner';
  const chats = useAiChats();
  const usage = useAiUsageToday();
  const demoLeft = useDemoAiLeft();
  const demoDone = demoLeft === 0;
  const ask = useAskVolt();
  const del = useDeleteAiChat();
  const [chatId, setChatId] = useState<string | null>(null);
  const msgs = useAiMessages(chatId);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceAsked, setVoiceAsked] = useState(false);
  const [pending, setPending] = useState<{ text: string; photoUrl: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs.data, pending]);
  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return; }
    const u = URL.createObjectURL(photo); setPhotoUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const q = usage.data?.questions ?? 0;
  const p = usage.data?.photos ?? 0;
  const photosLeft = isOwner ? Infinity : Math.max(0, P_LIMIT - p);

  const send = async (fromVoice = voiceAsked) => {
    const t = text.trim();
    if ((!t && !photo) || ask.isPending || demoDone) return;
    setError(null);
    setPending({ text: t, photoUrl });
    setText('');
    const ph = photo;
    setPhoto(null);
    setVoiceAsked(false);
    try {
      const r = await ask.mutateAsync({ chatId, text: t, photo: ph, voice: fromVoice });
      setChatId(r.chat_id);
      if (fromVoice) speak(r.message.content);
    } catch (e) {
      const id = (e as { chatId?: string }).chatId;
      if (id) setChatId(id);
      setError(errorMessage(e));
      if (!t && ph) setPhoto(ph); else setText(t);
    } finally {
      setPending(null);
    }
  };

  const mic = () => {
    if (listening) return;
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const SR = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!SR) { setError('Voice is not supported in this browser. Type your question instead.'); return; }
    window.speechSynthesis?.cancel();
    const rec = new SR();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => { setText((x) => `${x} ${e.results[0]?.[0]?.transcript ?? ''}`.trim()); setVoiceAsked(true); };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const pickPhoto = async (f?: File) => {
    if (!f) return;
    if (photosLeft <= 0) { setError(`You used your ${P_LIMIT} photos for today. Ask in words, or try again tomorrow.`); return; }
    try { setPhoto(await compressImage(f)); } catch { setPhoto(f); }
  };

  const openChat = (id: string | null) => { setChatId(id); setShowList(false); setError(null); window.speechSynthesis?.cancel(); };

  const list = (
    <ChatList chats={chats.data ?? []} current={chatId} onOpen={openChat}
      onDelete={(c) => { if (window.confirm(`Delete "${c.title}"?`)) del.mutate(c, { onSuccess: () => { if (c.id === chatId) setChatId(null); } }); }} />
  );

  return (
    <div className="-mb-6 flex h-[calc(100dvh-11rem-var(--bar,0px)-env(safe-area-inset-bottom))] overflow-hidden rounded-2xl border border-navy-100 bg-white lg:mb-0 lg:h-[calc(100dvh-7.5rem-var(--bar,0px))]">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-navy-100 bg-white lg:flex">{list}</aside>

      {showList && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-label="Chats">
          <div className="flex w-72 flex-col bg-white shadow-pop">{list}</div>
          <button type="button" aria-label="Close" className="flex-1 bg-navy-900/40" onClick={() => setShowList(false)} />
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-navy-100 bg-white px-4 py-3">
          <button type="button" onClick={() => setShowList(true)} className="rounded-lg p-1.5 text-ink-muted hover:bg-navy-50 lg:hidden" aria-label="Chats"><List className="h-5 w-5" /></button>
          <h1 className="text-lg font-bold text-ink">Ask Volt</h1>
          <button type="button" onClick={() => openChat(null)} className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-ink-muted hover:bg-navy-50 lg:hidden"><Plus className="h-4 w-4" /> New</button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-5">
          <div className="mx-auto flex max-w-3xl flex-col gap-3.5">
            {chatId && (msgs.data ?? []).map((m) => (m.role === 'user'
              ? <UserBubble key={m.id} text={m.content} imagePath={m.image_path} />
              : <AnswerBubble key={m.id} text={m.content} />))}
            {pending && <UserBubble text={pending.text} localUrl={pending.photoUrl} />}
            {pending && <div className="self-start rounded-2xl rounded-bl-md border border-navy-100 bg-white px-4 py-3 text-sm text-ink-muted">Ask Volt is thinking…</div>}
            <div ref={endRef} />
          </div>
        </div>

        <div className="border-t border-navy-100 bg-navy-50/50 px-3 pb-3 pt-2.5 sm:px-4" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto max-w-3xl">
            {demoDone && !ask.isPending && <div className="mb-2"><DemoNote>You used your 2 demo questions.</DemoNote></div>}
            {error && !demoDone && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            {photoUrl && (
              <div className="relative mb-2 inline-block">
                <img src={photoUrl} alt="" className="h-20 rounded-xl border border-navy-100 object-cover" />
                <button type="button" onClick={() => setPhoto(null)} aria-label="Remove photo" className="absolute -right-2 -top-2 rounded-full bg-white p-1 shadow"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
            <div className="flex items-end gap-2 rounded-2xl border border-navy-100 bg-white p-2">
              <label className={`grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-navy-100 text-ink-muted hover:bg-navy-50 ${photosLeft <= 0 ? 'opacity-40' : ''}`} aria-label="Add a photo">
                <Camera className="h-5 w-5" />
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <textarea
                rows={1}
                disabled={demoDone}
                value={text}
                onChange={(e) => { setText(e.target.value); if (!e.target.value) setVoiceAsked(false); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                placeholder={demoDone ? 'No demo questions left' : listening ? 'Listening…' : 'Ask anything…'}
                className="max-h-36 min-h-[40px] min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2 text-[15px] focus:outline-none focus:ring-0"
              />
              <button type="button" onClick={mic} aria-label="Speak" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${listening ? 'border-red-200 bg-red-50 text-red-600' : 'border-navy-100 text-ink-muted hover:bg-navy-50'}`}><Mic className="h-5 w-5" /></button>
              <button type="button" onClick={() => void send()} disabled={demoDone || ask.isPending || (!text.trim() && !photo)} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-volt-500 text-navy-900 disabled:opacity-40"><ArrowUp className="h-5 w-5" strokeWidth={2.5} /></button>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-ink-subtle">
              {demoLeft !== null
                ? `Demo: ${demoLeft} of 2 questions left. Answers can be wrong, check before you act.`
                : isOwner
                ? 'Ask Volt only reads your data. Answers can be wrong — check before you act.'
                : `${q < Q_LIMIT ? `${Q_LIMIT - q} of ${Q_LIMIT} questions left today` : `${Q_LIMIT} used today · simpler answers until tomorrow`} · ${photosLeft} of ${P_LIMIT} photos · your chats are private`}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function ChatList({ chats, current, onOpen, onDelete }: { chats: AiChat[]; current: string | null; onOpen: (id: string | null) => void; onDelete: (c: AiChat) => void }) {
  return (
    <>
      <div className="p-3"><button type="button" onClick={() => onOpen(null)} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-volt-500 text-sm font-bold text-navy-900 hover:bg-volt-400"><Plus className="h-4 w-4" /> New chat</button></div>
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {chats.length > 0 && <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Earlier</p>}
        {chats.map((c) => (
          <div key={c.id} className={`group flex items-center rounded-lg ${c.id === current ? 'bg-navy-50' : 'hover:bg-navy-50/60'}`}>
            <button type="button" onClick={() => onOpen(c.id)} className={`min-w-0 flex-1 truncate px-2.5 py-2 text-left text-sm ${c.id === current ? 'font-semibold text-ink' : 'text-ink'}`}>{c.title}</button>
            <button type="button" onClick={() => onDelete(c)} aria-label="Delete chat" className="p-2 text-ink-subtle opacity-100 hover:text-red-600 lg:opacity-0 lg:group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </>
  );
}

function UserBubble({ text, imagePath, localUrl }: { text: string; imagePath?: string | null; localUrl?: string | null }) {
  const [url, setUrl] = useState<string | null>(localUrl ?? null);
  useEffect(() => { if (imagePath && !localUrl) void askVoltPhotoUrl(imagePath).then(setUrl); }, [imagePath, localUrl]);
  return (
    <div className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-navy-900 px-4 py-2.5 text-[15px] text-white sm:max-w-[70%]">
      {url && <img src={url} alt="" className="mb-1.5 max-h-56 rounded-lg" />}
      {(imagePath || localUrl) && !url && <p className="mb-1 text-xs text-navy-300">Photo</p>}
      {text && <p className="whitespace-pre-wrap">{text}</p>}
    </div>
  );
}

function AnswerBubble({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="max-w-[92%] self-start rounded-2xl rounded-bl-md border border-navy-100 bg-white px-4 py-3 text-[15px] text-ink sm:max-w-[80%]">
      <Markdown text={text} />
      <div className="mt-1.5 flex justify-end">
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(plainText(text)); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-subtle hover:bg-navy-50 hover:text-ink">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

/** Reads the answer aloud with the phone's own voice (free). */
function speak(md: string) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(plainText(md).slice(0, 1500));
  u.lang = navigator.language || 'en-US';
  synth.speak(u);
}
