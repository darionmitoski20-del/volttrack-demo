import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Sparkles, Mic, AlertTriangle, Camera, X } from 'lucide-react';
import { compressImage } from '@/lib/imageCompression';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { PageHeader } from '@/components/ui/widgets';
import { Button } from '@/components/ui/Button';
import {
  ANGLES, BEND_TYPES, MULTIPLIER, SIZES, TAKE_UP, calculate, feetInch,
  type Angle, type BendInput, type BendType, type Size,
} from '@/features/bender/bend';

interface AiBend {
  type?: BendType; size?: Size; angle?: number;
  height?: number | null; distance?: number | null; width?: number | null; length?: number | null;
  summary?: string; assumptions?: string[]; question?: string | null;
}

const FIELDS: Record<'height' | 'distance' | 'width' | 'length', Partial<Record<BendType, [string, string]>>> = {
  height: { offset: ['Offset height', 'how far it has to move'], stub: ['Stub height', 'floor to top of the stub'], saddle3: ['Pipe to cross', 'outside diameter'], saddle4: ['Saddle height', 'how high the obstacle sticks out'] },
  distance: { offset: ['To the obstacle', 'from the end of the pipe (optional)'], saddle3: ['To center of pipe', 'from the end of the pipe (optional)'], saddle4: ['To the obstacle', 'from the end of the pipe (optional)'] },
  width: { saddle4: ['Obstacle width', 'how wide it is'] },
  length: { back2back: ['Outside to outside', 'back of 1st 90 to back of 2nd'] },
};

function pipePath(i: BendInput): string {
  switch (i.type) {
    case 'stub': return 'M10 96 L250 96 Q290 96 290 56 L290 10';
    case 'back2back': return 'M40 10 L40 56 Q40 96 80 96 L260 96 Q300 96 300 56 L300 10';
    case 'saddle3': return 'M10 96 L110 96 L170 50 L230 96 L330 96';
    case 'saddle4': return 'M10 96 L80 96 L120 44 L220 44 L260 96 L330 96';
    default: {
      const rise = Math.min(70, 12 + i.height * 6);
      const run = Math.max(16, (rise / Math.tan((i.angle * Math.PI) / 180)) * 0.6);
      return `M10 96 L130 96 L${130 + run} ${96 - rise} L330 ${96 - rise}`;
    }
  }
}

const pill = (on: boolean) =>
  `h-10 whitespace-nowrap rounded-lg border px-3 text-sm font-bold transition-colors ${on ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-200 bg-white text-ink hover:border-navy-400'}`;

/** Conduit bending calculator for the crew, with "describe it in words" through AI. */
export function BenderPage() {
  const { companyId } = useCompanyContext();
  const [input, setInput] = useState<BendInput>({ type: 'offset', size: '3/4"', takeUp: TAKE_UP['3/4"'], height: 6, angle: 30, distance: 48, width: 12, length: 60 });
  const [text, setText] = useState('');
  const [chat, setChat] = useState<{ q: string; a: string }[]>([]);
  const [reply, setReply] = useState('');
  const [ai, setAi] = useState<AiBend | null>(null);
  const [listening, setListening] = useState(false);
  const [photo, setPhoto] = useState<{ url: string; data: string; mime: string } | null>(null);

  const pickPhoto = async (f: File | undefined) => {
    if (!f || !f.type.startsWith('image/')) return;
    let use: File = f;
    try { use = await compressImage(f); } catch { /* keep original */ }
    const data = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] ?? '');
      r.onerror = () => rej(r.error);
      r.readAsDataURL(use);
    });
    setPhoto({ url: URL.createObjectURL(use), data, mime: use.type || 'image/jpeg' });
  };
  const r = useMemo(() => calculate(input), [input]);
  const set = (patch: Partial<BendInput>) => setInput((p) => ({ ...p, ...patch }));

  const ask = useMutation({
    mutationFn: async (t: string): Promise<AiBend> => {
      const { data, error } = await supabase.functions.invoke('plan-ai', {
        body: { action: 'bend', company_id: companyId, text: t, ...(photo ? { image: photo.data, mime: photo.mime } : {}) },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? await ctx.json().then((j) => j?.error).catch(() => null) : null;
        throw new Error(msg || error.message);
      }
      if (data?.error) throw new Error(data.error);
      return data.bend as AiBend;
    },
    onSuccess: (b) => {
      setAi(b);
      const norm = `${String(b.size ?? '').replace(/["”\s]|in(ch)?/gi, '')}"`;
      const size = (SIZES as readonly string[]).includes(norm) ? (norm as Size) : input.size;
      const angle = (ANGLES as readonly number[]).includes(Number(b.angle)) ? (Number(b.angle) as Angle) : input.angle;
      const num = (v: number | null | undefined, keep: number) => (typeof v === 'number' && v >= 0 ? v : keep);
      setInput((p) => ({
        ...p,
        type: b.type && BEND_TYPES.some((x) => x.key === b.type) ? b.type : p.type,
        size, takeUp: TAKE_UP[size], angle,
        height: num(b.height, p.height), distance: num(b.distance, 0), width: num(b.width, p.width), length: num(b.length, p.length),
      }));
    },
  });

  const speak = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const SR = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!SR) { alert('Voice is not supported in this browser. Type it instead.'); return; }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => setText((t) => `${t} ${e.results[0]?.[0]?.transcript ?? ""}`.trim());
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const fields = (['height', 'distance', 'width', 'length'] as const).filter((k) => FIELDS[k][input.type]);
  const showAngle = input.type === 'offset' || input.type === 'saddle4';

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-8">
      <PageHeader title="Conduit bender" subtitle="Marks for offsets, 90s and saddles (EMT, hand bender)" />

      <section className="rounded-2xl bg-navy-900 p-4 text-white">
        <label htmlFor="bend-text" className="flex items-center gap-2 text-sm font-semibold">
          <span className="rounded-md bg-volt-500 px-1.5 py-0.5 text-[11px] font-extrabold text-navy-900">AI</span>
          Describe the job in words
        </label>
        <textarea
          id="bend-text"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='e.g. 3/4 pipe on the wall, go around a 4" box that starts 5 feet from the end'
          className="mt-2 w-full rounded-xl border-0 bg-white/10 px-3 py-2 text-[15px] text-white placeholder:text-navy-300 focus:outline-none focus:ring-2 focus:ring-volt-500"
        />
        {photo && (
          <div className="relative mt-2 inline-block">
            <img src={photo.url} alt="Photo of the spot" className="h-24 rounded-lg object-cover" />
            <button type="button" aria-label="Remove photo" onClick={() => setPhoto(null)} className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-navy-900 shadow">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <p className="mt-1 text-xs text-navy-300">Tip: hold an open tape measure in the photo, or write the measurements.</p>
        <div className="mt-2 flex gap-2">
          <label className="flex h-10 w-12 cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-white/5" aria-label="Take a photo">
            <Camera className="h-5 w-5" />
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <Button variant="primary" className="flex-1" icon={<Sparkles className="h-4 w-4" />} loading={ask.isPending} disabled={text.trim().length < 4 && !photo} onClick={() => { setChat([]); ask.mutate(text); }}>
            Ask AI
          </Button>
          <button type="button" onClick={speak} aria-label="Speak" className={`flex h-10 w-12 items-center justify-center rounded-xl border ${listening ? 'border-red-400 bg-red-500/20' : 'border-white/20 bg-white/5'}`}>
            <Mic className="h-5 w-5" />
          </button>
        </div>
        {ask.isError && <p className="mt-2 text-sm text-red-300">{(ask.error as Error).message}</p>}
        {ai && !ask.isPending && (
          <div className="mt-3 space-y-1.5 rounded-xl bg-white/10 p-3 text-sm">
            {ai.summary && <p className="font-semibold">{ai.summary}</p>}
            {(ai.assumptions ?? []).map((a, i) => <p key={i} className="text-navy-200">• {a}</p>)}
            {chat.map((c, i) => (
              <div key={i} className="space-y-1 text-xs">
                <p className="text-navy-300">? {c.q}</p>
                <p className="font-semibold text-white">→ {c.a}</p>
              </div>
            ))}
            {ai.question && (
              <form
                className="space-y-2 rounded-lg bg-volt-500/15 p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const a = reply.trim();
                  if (!a || !ai.question) return;
                  const next = [...chat, { q: ai.question, a }];
                  setChat(next);
                  setReply('');
                  ask.mutate(`${text}\n\nAnswers to your earlier questions:\n${next.map((c) => `Q: ${c.q}\nA: ${c.a}`).join('\n')}`);
                }}
              >
                <label htmlFor="bend-reply" className="block font-semibold text-volt-300">? {ai.question}</label>
                <div className="flex gap-2">
                  <input
                    id="bend-reply"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder="Your answer, e.g. 3 inches"
                    autoFocus
                    className="h-10 min-w-0 flex-1 rounded-lg border-0 bg-white/10 px-3 text-[15px] text-white placeholder:text-navy-300 focus:outline-none focus:ring-2 focus:ring-volt-500"
                  />
                  <Button type="submit" variant="primary" size="sm" loading={ask.isPending} disabled={!reply.trim()}>Answer</Button>
                </div>
              </form>
            )}
            <p className="text-xs text-navy-300">The calculator below is filled in. Check the numbers.</p>
          </div>
        )}
      </section>

      <div className="flex flex-wrap gap-1.5">
        {BEND_TYPES.map((t) => (
          <button key={t.key} type="button" className={pill(input.type === t.key)} onClick={() => set({ type: t.key })}>{t.label}</button>
        ))}
      </div>
      <p className="-mt-2 text-sm text-ink-muted">{BEND_TYPES.find((t) => t.key === input.type)?.hint}</p>

      <section className="space-y-3 rounded-2xl border border-navy-100 bg-white p-4">
        <div>
          <p className="mb-1.5 text-xs font-bold text-ink-muted">EMT SIZE</p>
          <div className="grid grid-cols-4 gap-1.5">
            {SIZES.map((s) => <button key={s} type="button" className={pill(input.size === s)} onClick={() => set({ size: s, takeUp: TAKE_UP[s] })}>{s}</button>)}
          </div>
        </div>
        {showAngle && (
          <div>
            <p className="mb-1.5 text-xs font-bold text-ink-muted">BEND ANGLE <span className="font-medium">(multiplier × {MULTIPLIER[input.angle]})</span></p>
            <div className="grid grid-cols-5 gap-1.5">
              {ANGLES.map((a) => <button key={a} type="button" className={pill(input.angle === a)} onClick={() => set({ angle: a })}>{a}°</button>)}
            </div>
          </div>
        )}
        {fields.map((k) => (
          <NumberRow key={k} label={FIELDS[k][input.type]![0]} help={FIELDS[k][input.type]![1]} value={input[k]} onChange={(v) => set({ [k]: v } as Partial<BendInput>)} />
        ))}
        {input.type === 'stub' && (
          <NumberRow label={`Take-up ${input.size}`} help="from your bender (arrow)" value={input.takeUp} onChange={(v) => set({ takeUp: v })} />
        )}
      </section>

      <section className="rounded-2xl bg-navy-900 p-4 text-white">
        <p className="mb-1 text-xs font-bold text-navy-300">MARKS ON THE PIPE</p>
        {r.marks.map((m) => (
          <div key={m.label} className="flex items-baseline justify-between gap-3 border-t border-navy-700 py-2">
            <span>
              <span className="block text-[15px] font-bold">{m.label}</span>
              <span className="block text-xs text-navy-300">{m.note}</span>
            </span>
            <span className="whitespace-nowrap text-2xl font-extrabold text-volt-400">{m.at === null ? '—' : feetInch(m.at)}</span>
          </div>
        ))}
        <svg viewBox="0 0 340 110" className="mt-2 h-28 w-full" role="img" aria-label="Drawing of the bent pipe">
          <line x1="0" y1="96" x2="340" y2="96" stroke="#2f3d5a" strokeDasharray="4 4" />
          <path d={pipePath(input)} fill="none" stroke="#f5c400" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </section>

      <div className="grid grid-cols-2 gap-2">
        {r.facts.map((f) => (
          <div key={f.label} className="rounded-xl border border-navy-100 bg-white px-3 py-2.5">
            <p className="text-[11px] font-semibold text-ink-muted">{f.label}</p>
            <p className="text-base font-bold text-ink">{f.value}</p>
          </div>
        ))}
      </div>

      {r.warnings.map((w) => (
        <p key={w} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}
        </p>
      ))}

      <section className="rounded-2xl border border-navy-100 bg-white p-4">
        <p className="mb-1 text-xs font-bold text-ink-muted">HOW TO BEND IT</p>
        <ol>
          {r.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 border-t border-navy-50 py-2 text-sm leading-relaxed">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-bold text-white">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </section>

      <p className="text-xs text-ink-subtle">Common field values for a hand bender. Check the take-up and marks on your own bender. AI only fills in the numbers: the marks are always worked out by the calculator.</p>
    </div>
  );
}

interface SpeechRec {
  lang: string; interimResults: boolean; start: () => void;
  onresult: (e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
  onend: () => void;
}

function NumberRow({ label, help, value, onChange }: { label: string; help: string; value: number; onChange: (v: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setRaw(String(value)); }
  return (
    <label className="flex items-center justify-between gap-3">
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="block text-[11px] text-ink-muted">{help}</span>
      </span>
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          step="0.25"
          min="0"
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            const v = parseFloat(e.target.value);
            const n = Number.isFinite(v) && v >= 0 ? v : 0;
            setLast(n);
            onChange(n);
          }}
          className="h-11 w-24 rounded-lg border border-navy-200 px-2.5 text-right text-lg font-bold focus:border-navy-500 focus:outline-none"
        />
        <span className="w-4 text-sm text-ink-muted">in</span>
      </span>
    </label>
  );
}
