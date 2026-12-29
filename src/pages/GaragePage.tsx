import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Minus, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useJobSites } from '@/hooks/useJobSites';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import { DemoNote, useDemoPhotosLeft } from '@/hooks/useDemo';
import { compressImage } from '@/lib/imageCompression';
import { errorMessage } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import {
  GARAGE_CATEGORIES, fmtQty, isLow, uploadGaragePhoto, useAddGarageItems, useDeleteGarageItem, useGarageAsk,
  useGarageItems, useGarageMoves, useGaragePhotoUrls, useGarageScan, useGarageTake, useUpdateGarageItem,
  type GarageInput, type ScannedItem,
} from '@/hooks/useGarage';
import type { GarageItem } from '@/lib/database.types';

const norm = (s: string) => s.toLowerCase().replace(/["#]/g, '');

/** Storage (tables and files are still named garage): what the owner keeps in the shop. Same page for owner (/app/storage) and employee (/me/storage). */
export function GaragePage() {
  const { role } = useAuth();
  const isOwner = role === 'owner';
  const items = useGarageItems();
  const photos = useGaragePhotoUrls(items.data);
  const ask = useGarageAsk();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<File | true | null>(null);  // a file = the photo is already taken
  const [fresh, setFresh] = useState<string[]>([]);  // just added: first in the list, so they are easy to see
  const [asked, setAsked] = useState<{ q: string; answer: string; ids: string[] } | null>(null);

  const list = items.data ?? [];
  const lowN = list.filter(isLow).length;
  const cats = ['All', ...GARAGE_CATEGORIES.filter((c) => list.some((i) => i.category === c))];
  const q = norm(query).trim();
  const shown = list.filter((i) =>
    (cat === 'All' || (cat === 'Low' ? isLow(i) : i.category === cat))
    && (!q || q.split(/\s+/).every((w) => norm(`${i.name} ${i.unit} ${i.location ?? ''} ${i.category}`).includes(w)) || (asked?.q === query && asked.ids.includes(i.id))))
    .sort((a, b) => Number(fresh.includes(b.id)) - Number(fresh.includes(a.id)));
  const open = list.find((i) => i.id === openId) ?? null;
  const url = (i: GarageItem) => (i.photo_path ? photos.data?.[i.photo_path] : undefined);

  const doAsk = () => {
    const t = query.trim();
    if (t.length < 3) return;
    ask.mutate(t, { onSuccess: (r) => setAsked({ q: t, answer: r.answer, ids: r.item_ids }) });
  };

  return (
    <div className="-mx-4 -mt-5 min-h-full bg-white px-4 pb-28 pt-5 lg:mx-0 lg:mt-0 lg:rounded-2xl lg:p-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] font-extrabold tracking-tight text-ink">Storage</h1>
        <span className="text-[13px] font-medium text-ink-muted">
          {list.length} items{lowN > 0 && <b className="text-amber-700"> · {lowN} low</b>}
        </span>
      </div>

      {isOwner && <TryAi onPhoto={setAdding} />}

      <form onSubmit={(e) => { e.preventDefault(); doAsk(); }} className="mt-3 flex h-12 items-center gap-2.5 rounded-[14px] bg-[#f3f4f6] pl-3.5 pr-1.5">
        <Search className="h-5 w-5 shrink-0 text-ink-subtle" />
        <input
          value={query}
          onChange={(e) => { setQuery(e.target.value); if (asked && e.target.value !== asked.q) setAsked(null); }}
          placeholder={isOwner ? 'Search storage' : 'Do we have 12/2 MC 250 ft?'}
          aria-label="Search storage"
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[15px] focus:outline-none focus:ring-0"
        />
        {query.trim().length >= 3 && (
          <button type="submit" disabled={ask.isPending} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-navy-900 px-3 text-sm font-semibold text-white disabled:opacity-60">
            <Sparkles className="h-4 w-4 text-volt-500" /> {ask.isPending ? '…' : 'Ask'}
          </button>
        )}
      </form>

      <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {cats.map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)} className={cn('shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold', c === cat ? 'border-ink bg-ink text-white' : 'border-[#eceef3] bg-white text-ink-muted')}>{c}</button>
        ))}
        {isOwner && lowN > 0 && (
          <button type="button" onClick={() => setCat('Low')} className={cn('shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold', cat === 'Low' ? 'border-ink bg-ink text-white' : 'border-[#eceef3] bg-white text-amber-700')}>Running low</button>
        )}
      </div>

      {ask.isError && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errorMessage(ask.error)}</p>}
      {asked && asked.q === query && (
        <div className="mt-3 rounded-[18px] border border-[#eceef3] bg-[#f8fafc] p-3">
          <p className="text-sm leading-relaxed text-ink">{asked.answer || 'No answer.'}</p>
          {asked.ids.length > 0 && (
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {asked.ids.map((id) => list.find((i) => i.id === id)).filter(Boolean).map((i) => (
                <button key={i!.id} type="button" onClick={() => setOpenId(i!.id)} className="flex shrink-0 items-center gap-2 rounded-xl bg-white p-1.5 pr-3 text-left">
                  <Thumb item={i!} url={url(i!)} className="h-12 w-12 rounded-lg" />
                  <span className="text-sm font-semibold">{i!.name}<br /><span className="text-xs font-normal text-ink-muted">{fmtQty(i!.qty)} · {i!.location ?? '—'}</span></span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {items.isLoading ? (
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{[0, 1, 2, 3].map((k) => <div key={k} className="aspect-square animate-pulse rounded-[18px] bg-[#f3f4f6]" />)}</div>
      ) : !list.length ? (
        <div className="mt-10 text-center">
          <p className="text-base font-semibold text-ink">Storage is empty</p>
          <p className="mt-1 text-sm text-ink-muted">{isOwner ? 'Take a photo of a shelf and AI lists what is on it.' : 'The owner has not added anything yet.'}</p>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {shown.map((i) => (
            <button key={i.id} type="button" onClick={() => setOpenId(i.id)} className="text-left">
              <div className="relative">
                <Thumb item={i} url={url(i)} className="aspect-square w-full rounded-[18px]" />
                <span className={cn('absolute left-2 top-2 rounded-lg px-2 py-0.5 text-[11px] font-bold', isLow(i) || Number(i.qty) === 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>
                  {Number(i.qty) === 0 ? 'None left' : isLow(i) ? `Low · ${fmtQty(i.qty)}` : `${fmtQty(i.qty)} in stock`}
                </span>
                {fresh.includes(i.id) && <span className="absolute right-2 top-2 rounded-lg bg-navy-900 px-2 py-0.5 text-[11px] font-bold text-white">New</span>}
              </div>
              <p className="mt-2 text-sm font-bold leading-tight text-ink">{i.name}</p>
              <p className="mt-0.5 truncate text-xs text-ink-muted">{i.unit}{i.location ? ` · ${i.location}` : ''}</p>
            </button>
          ))}
          {!shown.length && <p className="col-span-full mt-6 text-center text-sm text-ink-muted">Nothing found{!isOwner && query.trim().length >= 3 ? ' — tap Ask to let AI look.' : '.'}</p>}
        </div>
      )}

      {/* on a phone a solid bar right on top of the menu (65px), like on Schedule */}
      {isOwner && (
        <div className="fixed inset-x-0 bottom-[calc(65px+env(safe-area-inset-bottom))] z-20 border-t border-[#eceef3] bg-white px-4 py-2.5 lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0">
          <button type="button" onClick={() => setAdding(true)} className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl bg-ink text-base font-bold text-white lg:h-14 lg:w-auto lg:rounded-[18px] lg:px-6">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-volt-500 text-ink"><Plus className="h-4 w-4" strokeWidth={3} /></span>
            Add with photo
          </button>
        </div>
      )}

      {open && <ItemSheet item={open} url={url(open)} isOwner={isOwner} onClose={() => setOpenId(null)} />}
      {adding && <AddSheet first={adding === true ? undefined : adding} onClose={() => setAdding(null)} onAdded={(ids) => { setFresh(ids); setQuery(''); setCat('All'); setAdding(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
    </div>
  );
}

/** Demo only: tells the visitor that AI can fill the storage from a photo, and opens the camera. */
function TryAi({ onPhoto }: { onPhoto: (photo: File) => void }) {
  const left = useDemoPhotosLeft();
  if (left === null) return null;
  if (left === 0) return <div className="mt-3 rounded-[18px] border border-[#e5e7eb] bg-[#f8fafc]"><DemoNote>You used your 2 AI photos in the demo.</DemoNote></div>;
  return (
    <section aria-label="Try the AI" className="mt-3 rounded-[18px] border border-[#e5e7eb] bg-[#f8fafc] p-3.5 sm:flex sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-navy-900"><Sparkles className="h-5 w-5 text-volt-500" aria-hidden /></span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-ink">Try the AI</h2>
          <p className="text-sm text-ink-muted">Take a photo of any item and AI adds it to your storage. {left === 1 ? '1 free try left.' : `${left} free tries.`}</p>
        </div>
      </div>
      <label className="mt-3 flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-volt-500 px-5 text-[15px] font-bold text-ink focus-within:ring-2 focus-within:ring-navy-900 focus-within:ring-offset-2 hover:bg-volt-400 sm:mt-0 sm:shrink-0">
        <Camera className="h-5 w-5" aria-hidden />
        <span className="lg:hidden">Take a photo</span><span className="hidden lg:inline">Choose a photo</span>
        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { const p = e.target.files?.[0]; e.target.value = ''; if (p) onPhoto(p); }} />
      </label>
    </section>
  );
}

function Thumb({ item, url, className }: { item: GarageItem; url?: string; className?: string }) {
  return url
    ? <img src={url} alt="" loading="lazy" className={cn('bg-[#f3f4f6] object-cover', className)} />
    : <div className={cn('grid place-items-center bg-[#f3f4f6] p-2 text-center text-xs font-semibold text-ink-subtle', className)}>{item.category}</div>;
}

function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-[28px] bg-white px-[18px] pb-6 pt-3 sm:max-w-md sm:rounded-[28px]" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-[#d1d5db] sm:hidden" />
        {children}
      </div>
    </div>
  );
}

function ItemSheet({ item, url, isOwner, onClose }: { item: GarageItem; url?: string; isOwner: boolean; onClose: () => void }) {
  const { companyId } = useCompanyContext();
  const take = useGarageTake();
  const update = useUpdateGarageItem();
  const del = useDeleteGarageItem();
  const moves = useGarageMoves(isOwner ? item.id : null);
  const mySites = useMyAssignedSites();
  const allSites = useJobSites();
  const sites = (isOwner ? allSites.data : mySites.data) ?? [];
  const [n, setN] = useState(1);
  const [site, setSite] = useState('');
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ name: item.name, unit: item.unit, category: item.category, location: item.location ?? '', min_qty: String(item.min_qty ?? 0), qty: Number(item.qty) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!site && sites[0]) setSite(sites[0].id); }, [sites, site]);

  const doTake = () => {
    setError(null);
    take.mutate({ itemId: item.id, qty: n, jobSiteId: site || null }, { onSuccess: onClose, onError: (e) => setError(errorMessage(e)) });
  };
  const save = async (photo?: File) => {
    setBusy(true); setError(null);
    try {
      const patch: Partial<GarageInput> = { name: f.name.trim() || item.name, unit: f.unit.trim() || 'each', category: f.category, location: f.location.trim() || null, min_qty: Math.max(0, Number(f.min_qty) || 0), qty: Math.max(0, f.qty) };
      if (photo) patch.photo_path = await uploadGaragePhoto(companyId, await compressImage(photo).catch(() => photo));
      await update.mutateAsync({ item, patch });
      if (!photo) onClose();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet onClose={onClose}>
      <div className="relative">
        <Thumb item={item} url={url} className="aspect-[4/3] w-full rounded-[20px]" />
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-ink"><X className="h-5 w-5" /></button>
        {isOwner && (
          <label className="absolute bottom-2 right-2 flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white/90 px-3 text-sm font-semibold text-ink">
            <Camera className="h-4 w-4" /> {url ? 'New photo' : 'Add photo'}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const p = e.target.files?.[0]; if (p) void save(p); }} />
          </label>
        )}
      </div>

      {!edit ? (
        <>
          <h2 className="mt-3.5 text-[22px] font-extrabold leading-tight text-ink">{item.name}</h2>
          <p className="text-sm text-ink-muted">{item.unit}</p>
          <div className="mt-3.5 grid grid-cols-3 gap-2">
            <Stat v={fmtQty(item.qty)} l="in stock" warn={isLow(item) || Number(item.qty) === 0} />
            <Stat v={item.location || '—'} l="where" />
            <Stat v={Number(item.min_qty) > 0 ? fmtQty(item.min_qty) : '—'} l="low under" />
          </div>
        </>
      ) : (
        <div className="mt-3.5 space-y-2.5">
          <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-11 w-full rounded-xl border border-[#e5e7eb] px-3 text-[15px]" /></Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Counted as"><input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} className="h-11 w-full rounded-xl border border-[#e5e7eb] px-3 text-[15px]" /></Field>
            <Field label="Where"><input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Shelf B" className="h-11 w-full rounded-xl border border-[#e5e7eb] px-3 text-[15px]" /></Field>
            <Field label="Category"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className="h-11 w-full rounded-xl border border-[#e5e7eb] bg-white px-2 text-[15px]">{GARAGE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Low under"><input value={f.min_qty} onChange={(e) => setF({ ...f, min_qty: e.target.value })} inputMode="decimal" className="h-11 w-full rounded-xl border border-[#e5e7eb] px-3 text-[15px]" /></Field>
          </div>
        </div>
      )}

      {isOwner ? (
        <>
          <div className="mt-4 flex items-center gap-3">
            <Step onClick={() => setF({ ...f, qty: Math.max(0, f.qty - 1) })} label="Less"><Minus className="h-5 w-5" /></Step>
            <b className="min-w-[48px] text-center text-[26px] tabular-nums">{fmtQty(f.qty)}</b>
            <Step onClick={() => setF({ ...f, qty: f.qty + 1 })} label="More"><Plus className="h-5 w-5" /></Step>
            <span className="text-sm text-ink-muted">count</span>
          </div>
          {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button type="button" onClick={() => void save()} disabled={busy} className="mt-4 h-[54px] w-full rounded-2xl bg-volt-500 text-base font-bold text-ink disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setEdit((v) => !v)} className="h-11 flex-1 rounded-xl bg-[#f3f4f6] text-sm font-semibold text-ink">{edit ? 'Hide details' : 'Edit details'}</button>
            <button type="button" onClick={() => { if (window.confirm(`Delete ${item.name} from storage?`)) del.mutate(item, { onSuccess: onClose, onError: (e) => setError(errorMessage(e)) }); }} className="flex h-11 items-center gap-1.5 rounded-xl bg-red-50 px-4 text-sm font-semibold text-red-700"><Trash2 className="h-4 w-4" /> Delete</button>
          </div>
          {(moves.data ?? []).length > 0 && (
            <div className="mt-4">
              <p className="text-[13px] font-bold text-ink-muted">Recent</p>
              <ul className="mt-1 divide-y divide-[#f0f2f6] text-sm">
                {(moves.data ?? []).map((m) => (
                  <li key={m.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">{m.kind === 'take' ? `${m.who?.full_name ?? 'Someone'} took` : m.kind === 'add' ? 'Added' : 'Count changed'}{m.site ? ` · ${m.site.name}` : ''}</span>
                    <span className={cn('shrink-0 font-semibold tabular-nums', Number(m.change) < 0 ? 'text-amber-700' : 'text-emerald-700')}>{Number(m.change) > 0 ? '+' : ''}{fmtQty(m.change)} · {new Date(m.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mt-4 flex items-center gap-3">
            <Step onClick={() => setN((x) => Math.max(1, x - 1))} label="Less"><Minus className="h-5 w-5" /></Step>
            <b className="min-w-[48px] text-center text-[26px] tabular-nums">{n}</b>
            <Step onClick={() => setN((x) => Math.min(Number(item.qty), x + 1))} label="More"><Plus className="h-5 w-5" /></Step>
            <span className="text-sm text-ink-muted">to take</span>
          </div>
          {sites.length > 0 && (
            <select value={site} onChange={(e) => setSite(e.target.value)} aria-label="For job site" className="mt-3 h-12 w-full rounded-[14px] border border-[#e5e7eb] bg-white px-3 text-[15px]">
              {sites.map((s) => <option key={s.id} value={s.id}>For {s.name}</option>)}
            </select>
          )}
          {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button type="button" onClick={doTake} disabled={take.isPending || Number(item.qty) <= 0} className="mt-3 h-[54px] w-full rounded-2xl bg-volt-500 text-base font-bold text-ink disabled:opacity-50">
            {Number(item.qty) <= 0 ? 'None left' : take.isPending ? 'Taking…' : 'Take from storage'}
          </button>
          <p className="mt-2 text-center text-xs text-ink-muted">The count goes down and the owner sees who took it.</p>
        </>
      )}
    </Sheet>
  );
}

function AddSheet({ first, onClose, onAdded }: { first?: File; onClose: () => void; onAdded: (ids: string[]) => void }) {
  const { companyId } = useCompanyContext();
  const scan = useGarageScan();
  const add = useAddGarageItems();
  const existing = useGarageItems();
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [rows, setRows] = useState<(ScannedItem & { key: number })[]>([]);
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const places = useMemo(() => [...new Set((existing.data ?? []).map((i) => i.location).filter(Boolean) as string[])], [existing.data]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  const pick = async (file?: File) => {
    if (!file) return;
    const small = await compressImage(file).catch(() => file);
    setPhoto(small); setPhotoUrl(URL.createObjectURL(small)); setError(null); setRows([]);
    scan.mutate(small, {
      onSuccess: (r) => { setRows(r.map((x, k) => ({ ...x, key: k }))); if (!r.length) setError('AI did not recognize anything. Try a closer photo, or add it by hand below.'); },
      onError: (e) => setError(errorMessage(e)),
    });
  };
  // Opened with a photo: read it right away (once).
  const started = useRef(false);
  useEffect(() => { if (first && !started.current) { started.current = true; void pick(first); } });
  const setRow = (key: number, patch: Partial<ScannedItem>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addEmpty = () => setRows((rs) => [...rs, { key: Date.now(), name: '', unit: 'each', count: 1, category: 'Other' }]);

  const save = async () => {
    const ok = rows.filter((r) => r.name.trim());
    if (!ok.length) { setError('Add at least one item.'); return; }
    setBusy(true); setError(null);
    try {
      const path = photo ? await uploadGaragePhoto(companyId, photo) : null;
      const ids = await add.mutateAsync(ok.map((r) => ({ name: r.name.trim(), unit: r.unit.trim() || 'each', category: r.category, qty: Math.max(0, r.count), min_qty: 0, location: location.trim() || null, photo_path: path })));
      onAdded(ids);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center justify-between">
        <h2 className="text-[22px] font-extrabold text-ink">{rows.length ? `${scan.isSuccess ? 'AI found' : 'Adding'} ${rows.length} item${rows.length === 1 ? '' : 's'}` : 'Add to storage'}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-[#f3f4f6] text-ink-muted"><X className="h-5 w-5" /></button>
      </div>

      {photoUrl ? (
        <img src={photoUrl} alt="" className="mt-3 aspect-[4/3] w-full rounded-[20px] object-cover" />
      ) : (
        <label className="mt-3 flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] bg-[#f3f4f6] text-center text-sm font-semibold text-ink-muted">
          <Camera className="h-8 w-8" />
          Take a photo of an item or a shelf
          <span className="text-xs font-normal">AI lists what it sees</span>
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      )}
      {scan.isPending && <p className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800">AI is looking at the photo…</p>}

      {rows.length > 0 && (
        <div className="mt-3 space-y-2">
          {rows.map((r) => (
            <div key={r.key} className="rounded-2xl border border-[#eceef3] p-2.5">
              <div className="flex gap-2">
                <input value={r.name} onChange={(e) => setRow(r.key, { name: e.target.value })} placeholder="Name, e.g. 12/2 MC cable" className="h-10 min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2.5 text-[15px] font-semibold" />
                <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label="Remove" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink-subtle hover:text-red-600"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-2 flex gap-2">
                <input value={r.count} onChange={(e) => setRow(r.key, { count: Math.max(0, Number(e.target.value) || 0) })} inputMode="numeric" aria-label="How many" className="h-10 w-16 rounded-lg border border-[#e5e7eb] text-center text-[15px] font-bold" />
                <input value={r.unit} onChange={(e) => setRow(r.key, { unit: e.target.value })} aria-label="Counted as" className="h-10 min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2.5 text-sm" />
                <select value={r.category} onChange={(e) => setRow(r.key, { category: e.target.value })} aria-label="Category" className="h-10 rounded-lg border border-[#e5e7eb] bg-white px-1.5 text-sm">{GARAGE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              </div>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={addEmpty} className="mt-2 text-sm font-semibold text-blue-700">+ Add an item by hand</button>

      {rows.length > 0 && (
        <>
          <label className="mt-3 block text-[13px] text-ink-muted">Where in storage</label>
          <input value={location} onChange={(e) => setLocation(e.target.value)} list="garage-places" placeholder="Shelf B" className="mt-1 h-12 w-full rounded-[14px] border border-[#e5e7eb] px-3 text-[15px]" />
          <datalist id="garage-places">{places.map((p) => <option key={p} value={p} />)}</datalist>
        </>
      )}
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {rows.length > 0 && <button type="button" onClick={() => void save()} disabled={busy} className="mt-4 h-[54px] w-full rounded-2xl bg-volt-500 text-base font-bold text-ink disabled:opacity-60">{busy ? 'Saving…' : 'Add to storage'}</button>}
    </Sheet>
  );
}

function Stat({ v, l, warn }: { v: string; l: string; warn?: boolean }) {
  return <div className="min-w-0 rounded-[14px] bg-[#f3f4f6] p-2.5"><b className={cn('block truncate text-lg', warn && 'text-amber-700')}>{v}</b><span className="text-xs text-ink-muted">{l}</span></div>;
}
function Step({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-label={label} className="grid h-11 w-12 place-items-center rounded-xl bg-[#f3f4f6] text-ink">{children}</button>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs text-ink-muted">{label}</span>{children}</label>;
}
