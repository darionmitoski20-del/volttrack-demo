import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Hand, MousePointer2, Plus, Maximize2, ZoomIn, ZoomOut, Check, X, Trash2, Pencil, Eraser, Undo2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select, Textarea } from '@/components/ui/form';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/supabase';
import { formatDate, formatTime } from '@/lib/datetime';
import type { PlanItem, PlanSheet } from '@/lib/database.types';
import { useAddPlanItem, useDeletePlanItem, useMarkWork, usePlanDrawings, useAddDrawing, useDeleteDrawing, usePlanIssues, useAddIssue, useSetIssueStatus, useDeleteIssue, type PlanIssueRow, type WorkState } from '@/hooks/usePlans';
import { usePunchLists } from '@/hooks/usePunch';
import { circuitLabel, useLinkDevices, usePanelLinks, usePanels } from '@/hooks/usePanels';
import { queueKey } from '@/features/punch/place';
import { CLASSES } from './engine';
import { roomLabel, isCountable } from './labels';

type Tool = 'pan' | 'select' | 'add' | 'draw' | 'erase' | 'issue';

const ISSUE = '#dc2626';
const PUNCH = '#ea580c';

// Pencil colours for drawn routes.
const PEN_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#ea580c', '#9333ea', '#111827'];
const PEN_WIDTH = 3;

const DONE = '#059669';
const OPEN = '#64748b';

const ADD_CHOICES = [
  ...Object.keys(CLASSES),
  'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'EM1', 'EM2', 'EM3',
];

export function PlanViewer({
  jobSiteId,
  versionId,
  sheets,
  items,
  work,
  images,
  isOwner,
  timezone,
}: {
  jobSiteId: string;
  versionId: string;
  sheets: PlanSheet[];
  items: PlanItem[];
  work: Map<string, WorkState>;
  images: Record<string, string>;
  isOwner: boolean;
  timezone: string;
}) {
  const { showToast } = useToast();
  const mark = useMarkWork(jobSiteId);
  const addItem = useAddPlanItem(jobSiteId);
  const delItem = useDeletePlanItem(jobSiteId);
  const drawingsQ = usePlanDrawings(jobSiteId);
  const addDrawing = useAddDrawing(jobSiteId);
  const delDrawing = useDeleteDrawing(jobSiteId);
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0]!);
  const [stroke, setStroke] = useState<number[] | null>(null);
  const [myStrokes, setMyStrokes] = useState<string[]>([]);
  const [showRoutes, setShowRoutes] = useState(true);
  const { userId } = useCompanyContext();
  const issuesQ = usePlanIssues(jobSiteId);
  const addIssue = useAddIssue(jobSiteId);
  const setIssue = useSetIssueStatus();
  const delIssue = useDeleteIssue();
  const [issueAt, setIssueAt] = useState<{ x: number; y: number } | null>(null);
  const [issueNote, setIssueNote] = useState('');
  const [issueTip, setIssueTip] = useState<{ issue: PlanIssueRow; x: number; y: number } | null>(null);
  // ?punch=<list id>: the owner is marking punch items; ?issue=<id>: show that item.
  const [params] = useSearchParams();
  const location = useLocation();
  const punchId = params.get('punch');
  const focusId = params.get('issue');
  const punchQ = usePunchLists(punchId ? jobSiteId : '');
  const punch = punchId ? punchQ.data?.find((p) => p.id === punchId) : undefined;
  const punchUrl = location.pathname.replace(/\/plans$/, '/punch');
  const [flash, setFlash] = useState<string | null>(null);
  // Panels: ?pick=<breaker id> ties devices to a breaker; ?circuit=<breaker id> shows its devices.
  const pickId = params.get('pick');
  const circuitId = params.get('circuit');
  const panelsQ = usePanels(jobSiteId);
  const linksQ = usePanelLinks(jobSiteId);
  const linkDevices = useLinkDevices(jobSiteId);
  const breakers = useMemo(() => (panelsQ.data ?? []).flatMap((p) => p.breakers.map((b) => ({ ...b, panel: p.name, label: `${p.name}-${circuitLabel(b)}` }))), [panelsQ.data]);
  const breakerOf = useMemo(() => {
    const byId = new Map(breakers.map((b) => [b.id, b]));
    const m = new Map<string, (typeof breakers)[number]>();
    for (const l of linksQ.data ?? []) { const b = byId.get(l.breaker_id); if (b) m.set(l.item_uid, b); }
    return m;
  }, [breakers, linksQ.data]);
  const panelFocus = breakers.find((b) => b.id === (pickId ?? circuitId));
  const panelUids = useMemo(() => new Set([...breakerOf.entries()].filter(([, b]) => b.id === (pickId ?? circuitId)).map(([u]) => u)), [breakerOf, pickId, circuitId]);
  const panelsUrl = `${location.pathname.replace(/\/plans$/, '/panels')}${panelFocus ? `?panel=${panelFocus.panel_id}&n=${panelFocus.n}` : ''}`;
  // Punch items the AI could not place: asked for one by one.
  const [queue, setQueue] = useState<string[]>(() => {
    if (!punchId) return [];
    try { return JSON.parse(sessionStorage.getItem(queueKey(punchId)) ?? '[]') as string[]; } catch { return []; }
  });
  const saveQueue = (q: string[]) => {
    setQueue(q);
    try { if (punchId) { if (q.length) sessionStorage.setItem(queueKey(punchId), JSON.stringify(q)); else sessionStorage.removeItem(queueKey(punchId)); } } catch { /* ignore */ }
  };

  const storageKey = `plan-sheet-${jobSiteId}`;
  const [sheetNo, setSheetNo] = useState<string>(() => {
    try {
      const s = localStorage.getItem(storageKey);
      if (s && sheets.some((x) => x.number === s)) return s;
    } catch { /* storage unavailable */ }
    return sheets[0]?.number ?? '';
  });
  const sheet = sheets.find((s) => s.number === sheetNo) ?? sheets[0];
  const [tool, setTool] = useState<Tool>(() => (punchId && isOwner ? 'issue' : 'pan'));
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [tip, setTip] = useState<{ item: PlanItem; x: number; y: number } | null>(null);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const [addCls, setAddCls] = useState('DUP');

  const vpRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 0.3, x: 0, y: 0 });

  const sheetDrawings = useMemo(
    () => (drawingsQ.data ?? []).filter((d) => d.sheet === sheet?.number),
    [drawingsQ.data, sheet],
  );
  const sheetItems = useMemo(() => items.filter((i) => i.sheet === sheet?.number), [items, sheet]);
  const sheetIssues = useMemo(() => (issuesQ.data ?? []).filter((x) => x.sheet === sheet?.number), [issuesQ.data, sheet]);
  const visible = useMemo(
    () => sheetItems.filter((i) => !hidden.has(i.name) && (!onlyOpen || !work.get(i.uid)?.done)),
    [sheetItems, hidden, onlyOpen, work],
  );

  const fit = useCallback(() => {
    const vp = vpRef.current;
    if (!vp || !sheet) return;
    const L = sheetItems.length ? sheetItems : [{ x: 0, y: 0 }, { x: sheet.width, y: sheet.height }];
    const x0 = Math.min(...L.map((i) => i.x)) - 60, x1 = Math.max(...L.map((i) => i.x)) + 60;
    const y0 = Math.min(...L.map((i) => i.y)) - 60, y1 = Math.max(...L.map((i) => i.y)) + 60;
    const s = Math.min(vp.clientWidth / (x1 - x0), vp.clientHeight / (y1 - y0));
    setView({ s, x: -x0 * s + (vp.clientWidth - (x1 - x0) * s) / 2, y: -y0 * s + (vp.clientHeight - (y1 - y0) * s) / 2 });
  }, [sheet, sheetItems]);

  useEffect(() => {
    try { localStorage.setItem(storageKey, sheet?.number ?? ''); } catch { /* ignore */ }
    setSel(new Set());
    setTip(null);
    setIssueTip(null);
    requestAnimationFrame(fit);
  }, [sheet?.number]); // eslint-disable-line react-hooks/exhaustive-deps

  const centerOn = (x: number, y: number) => {
    const vp = vpRef.current;
    if (!vp) return;
    setView((v) => {
      const s = Math.max(v.s, 0.6);
      return { s, x: vp.clientWidth / 2 - x * s, y: vp.clientHeight / 2 - y * s };
    });
  };

  // The dialog takes focus when it opens; put it in the text box so you can type right away.
  useEffect(() => {
    if (!issueAt) return;
    const t = setTimeout(() => document.getElementById('issue-note')?.focus(), 80);
    return () => clearTimeout(t);
  }, [issueAt]);

  // ?circuit=: open the sheet with most of its devices and center on them.
  useEffect(() => {
    if (!circuitId || !panelUids.size) return;
    const mine = items.filter((i) => panelUids.has(i.uid));
    const count = new Map<string, number>();
    for (const i of mine) count.set(i.sheet, (count.get(i.sheet) ?? 0) + 1);
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) setSheetNo(best);
  }, [circuitId, panelUids.size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open the sheet of ?issue= and center on it.
  const focusIssue = focusId ? (issuesQ.data ?? []).find((x) => x.id === focusId) : undefined;
  useEffect(() => {
    if (focusIssue && sheets.some((x) => x.number === focusIssue.sheet)) setSheetNo(focusIssue.sheet);
  }, [focusIssue?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusIssue || sheet?.number !== focusIssue.sheet) return;
    const t = setTimeout(() => {
      const vp = vpRef.current;
      if (vp) setView({ s: 1, x: vp.clientWidth / 2 - focusIssue.x, y: vp.clientHeight / 2 - focusIssue.y });
      setFlash(focusIssue.id);
    }, 250);
    const t2 = setTimeout(() => setFlash(null), 3500);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [focusIssue?.id, sheet?.number]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = (factor: number, cx: number, cy: number) =>
    setView((v) => {
      const s = Math.min(5, Math.max(0.08, v.s * factor));
      return { s, x: cx - ((cx - v.x) * s) / v.s, y: cy - ((cy - v.y) * s) / v.s };
    });

  useEffect(() => {
    const vp = vpRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, []);

  // pointer handling: pan, rectangle select, pinch zoom, tap
  const ptrs = useRef(new Map<number, [number, number]>());
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; target: EventTarget | null } | null>(null);
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const [rect, setRect] = useState<[number, number, number, number] | null>(null);

  const toPlan = (cx: number, cy: number) => {
    const r = vpRef.current!.getBoundingClientRect();
    return [(cx - r.left - view.x) / view.s, (cy - r.top - view.y) / view.s] as const;
  };

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-ui]')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()] as [[number, number], [number, number]];
      pinch.current = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.s };
      drag.current = null;
      setStroke(null); // a second finger means zoom, not drawing
      return;
    }
    if (tool === 'draw') {
      const [x, y] = toPlan(e.clientX, e.clientY);
      setStroke([x, y]);
      drag.current = null;
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, target: e.target };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.current && ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()] as [[number, number], [number, number]];
      const r = vpRef.current!.getBoundingClientRect();
      const target = (pinch.current.s * Math.hypot(a[0] - b[0], a[1] - b[1])) / pinch.current.d;
      zoomAt(target / view.s, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      return;
    }
    if (tool === 'draw' && ptrs.current.size === 1) {
      const [x, y] = toPlan(e.clientX, e.clientY);
      setStroke((st) => {
        if (!st) return st;
        const lx = st[st.length - 2] ?? x, ly = st[st.length - 1] ?? y;
        return Math.hypot(x - lx, y - ly) * view.s < 3 ? st : [...st, x, y];
      });
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 6) d.moved = true;
    if (!d.moved) return;
    if (tool === 'select') {
      const [x0, y0] = toPlan(d.x, d.y), [x1, y1] = toPlan(e.clientX, e.clientY);
      setRect([Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)]);
    } else {
      setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (tool === 'draw') {
      if (stroke && stroke.length >= 4 && sheet && ptrs.current.size === 0) void saveStroke(stroke);
      setStroke(null);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) return tap(d.target, e.clientX, e.clientY);
    if (tool === 'select' && rect) {
      const [rx, ry, rw, rh] = rect;
      setSel((prev) => {
        const n = new Set(prev);
        for (const i of visible) if (isCountable(i) && i.x >= rx && i.x <= rx + rw && i.y >= ry && i.y <= ry + rh) n.add(i.uid);
        return n;
      });
      setRect(null);
    }
  };

  const saveStroke = async (pts: number[]) => {
    if (!sheet) return;
    try {
      const row = await addDrawing.mutateAsync({
        sheet: sheet.number,
        points: pts.map((v) => Math.round(v * 10) / 10),
        color: penColor,
        width: PEN_WIDTH,
      });
      setMyStrokes((m) => [...m, row.id]);
    } catch (err) {
      showToast('Could not save the line', errorMessage(err, 'Try again.'));
    }
  };

  const undo = async () => {
    const id = myStrokes[myStrokes.length - 1];
    if (!id) return;
    try {
      await delDrawing.mutateAsync(id);
      setMyStrokes((m) => m.slice(0, -1));
    } catch (err) {
      showToast('Could not undo', errorMessage(err, 'Try again.'));
    }
  };

  const tap = (target: EventTarget | null, cx: number, cy: number) => {
    if (tool === 'erase') {
      const did = (target as SVGElement | null)?.dataset?.draw;
      if (did) {
        delDrawing.mutate(did, { onError: (err) => showToast('Could not erase', errorMessage(err, 'Try again.')) });
        setMyStrokes((m) => m.filter((x) => x !== did));
      }
      return;
    }
    const iid = (target as SVGElement | null)?.dataset?.issue;
    const issue = iid ? sheetIssues.find((x) => x.id === iid) : undefined;
    if (issue) {
      setTip(null);
      setIssueTip({ issue, x: cx, y: cy });
      return;
    }
    setIssueTip(null);
    if (tool === 'issue') {
      const [x, y] = toPlan(cx, cy);
      setIssueNote(punchId && queue.length ? queue[0]! : '');
      setIssueAt({ x, y });
      return;
    }
    const id = (target as SVGElement | null)?.dataset?.id;
    const item = id ? sheetItems.find((i) => i.id === id) : undefined;
    if (tool === 'add' && !item) {
      const [x, y] = toPlan(cx, cy);
      setAddAt({ x, y });
      return;
    }
    if (!item) return setTip(null);
    if (pickId && panelFocus && tool !== 'select') {
      const on = breakerOf.get(item.uid)?.id === pickId;
      linkDevices.mutate({ uids: [item.uid], breakerId: on ? null : pickId }, { onError: (err) => showToast('Could not save', errorMessage(err, 'Try again.')) });
      return;
    }
    if (tool === 'select' && isCountable(item)) {
      setSel((prev) => {
        const n = new Set(prev);
        if (n.has(item.uid)) n.delete(item.uid);
        else n.add(item.uid);
        return n;
      });
      return;
    }
    setTip({ item, x: cx, y: cy });
  };

  const act = async (done: boolean) => {
    try {
      await mark.mutateAsync({ uids: [...sel], done });
      setSel(new Set());
    } catch (err) {
      showToast('Could not save', errorMessage(err, 'Try again.'));
    }
  };

  const saveIssue = async () => {
    if (!issueAt || !sheet) return;
    try {
      await addIssue.mutateAsync({ sheet: sheet.number, x: Math.round(issueAt.x), y: Math.round(issueAt.y), note: issueNote.trim() || null, punch_list_id: punch?.id ?? null });
      if (punch && queue.length) saveQueue(queue.slice(1));
      setIssueAt(null);
    } catch (err) {
      showToast('Could not save the problem', errorMessage(err, 'Try again.'));
    }
  };

  const confirmAdd = async () => {
    if (!addAt || !sheet) return;
    const near = sheetItems.reduce<PlanItem | null>((b, i) => (!b || Math.hypot(i.x - addAt.x, i.y - addAt.y) < Math.hypot(b.x - addAt.x, b.y - addAt.y) ? i : b), null);
    try {
      await addItem.mutateAsync({ versionId, sheet: sheet.number, cls: addCls, x: Math.round(addAt.x), y: Math.round(addAt.y), room: near && Math.hypot(near.x - addAt.x, near.y - addAt.y) < 120 ? near.room : '' });
      setAddAt(null);
    } catch (err) {
      showToast('Could not add', errorMessage(err, 'Try again.'));
    }
  };

  // legend + rooms for this sheet
  const names = useMemo(() => {
    const m = new Map<string, { total: number; done: number }>();
    for (const i of sheetItems) {
      if (i.cls === 'UNKNOWN') continue;
      const r = m.get(i.name) ?? { total: 0, done: 0 };
      r.total++;
      if (work.get(i.uid)?.done) r.done++;
      m.set(i.name, r);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [sheetItems, work]);
  const rooms = useMemo(() => {
    const m = new Map<string, { total: number; done: number }>();
    for (const i of sheetItems) {
      if (!isCountable(i)) continue;
      const r = m.get(i.room) ?? { total: 0, done: 0 };
      r.total++;
      if (work.get(i.uid)?.done) r.done++;
      m.set(i.room, r);
    }
    return [...m.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [sheetItems, work]);

  if (!sheet) return null;
  const img = sheet.image_path ? images[sheet.image_path] : undefined;
  const r = 9 / Math.max(0.6, Math.min(1.6, view.s * 2.2));

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_300px]">
      {panelFocus && (pickId || circuitId) && (
        <div className={`flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3 lg:col-span-2 ${pickId ? 'border-emerald-400 bg-emerald-50' : 'border-orange-300 bg-orange-50'}`}>
          <div className="min-w-0 flex-1 text-sm text-ink">
            <b>{pickId ? 'Pick on plan' : 'On the plan'} · {panelFocus.panel} breaker {circuitLabel(panelFocus)}</b>{panelFocus.description ? ` · ${panelFocus.description}` : ''}
            <span className="block text-ink-muted">
              {pickId ? 'Tap every device this breaker feeds (tap again to take it off). With Select you can box a whole room, then “Put on breaker”.' : 'Its devices are circled.'}
              {' '}{panelUids.size} devices{pickId ? ' picked' : ''} in all sheets.
            </span>
          </div>
          {pickId && sel.size > 0 && (
            <Button size="sm" variant="success" loading={linkDevices.isPending} onClick={() => linkDevices.mutate({ uids: [...sel], breakerId: pickId }, { onSuccess: () => { setSel(new Set()); setTool('pan'); } })}>Put {sel.size} on breaker</Button>
          )}
          <Link to={panelsUrl} className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-3 text-sm font-semibold text-white hover:bg-navy-800">{pickId ? 'Done · back to panel' : 'Back to panel'}</Link>
        </div>
      )}
      {punchId && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-orange-300 bg-orange-50 px-4 py-3 lg:col-span-2">
          <div className="min-w-0 flex-1 text-sm text-ink">
            <b>Punch list: {punch?.title ?? '…'}</b>
            <span className="block text-ink-muted">
              {isOwner ? 'Pick the sheet, then tap the plan where each item is and type it in.' : 'Orange P = punch item. Tap one to mark it fixed.'}
              {' '}{(issuesQ.data ?? []).filter((x) => x.punch_list_id === punchId).length} items marked.
            </span>
            {isOwner && queue.length > 0 && (
              <span className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2">
                <span className="text-xs font-bold uppercase tracking-wide text-orange-700">Next ({queue.length} left, AI could not find where):</span>
                <b className="min-w-0 flex-1">{queue[0]}</b>
                <button type="button" className="text-xs font-semibold text-ink-muted underline" onClick={() => saveQueue(queue.slice(1))}>Skip</button>
              </span>
            )}
          </div>
          <Link to={punchUrl} className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-3 text-sm font-semibold text-white hover:bg-navy-800">Done · back to punch list</Link>
        </div>
      )}
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Select aria-label="Sheet" value={sheet.number} onChange={(e) => setSheetNo(e.target.value)} className="w-full sm:max-w-xs">
            {sheets.map((s) => (
              <option key={s.number} value={s.number}>
                {s.number} · {s.discipline} · {s.floor}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 text-sm text-ink-muted">
            <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Only not done
          </label>
          {sheetDrawings.length > 0 && (
            <label className="flex items-center gap-1.5 text-sm text-ink-muted">
              <input type="checkbox" checked={showRoutes} onChange={(e) => setShowRoutes(e.target.checked)} /> Show routes
            </label>
          )}
          <span className="hidden items-center gap-3 text-xs text-ink-muted sm:flex">
            <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full border-2" style={{ borderColor: OPEN }} />Not done</span>
            <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full" style={{ background: DONE }} />Done</span>
          </span>
        </div>

        <div
          ref={vpRef}
          className="relative h-[calc(100dvh-300px)] min-h-[360px] touch-none select-none overflow-hidden rounded-xl border border-navy-100 bg-white lg:h-[calc(100vh-230px)]"
          style={{ cursor: tool === 'pan' ? 'grab' : tool === 'erase' ? 'pointer' : 'crosshair' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
            {img ? (
              <img src={img} alt={sheet.number} draggable={false} style={{ width: sheet.width, height: sheet.height, maxWidth: 'none', opacity: 0.55 }} />
            ) : (
              <div style={{ width: sheet.width, height: sheet.height }} className="bg-navy-50" />
            )}
            <svg className="absolute left-0 top-0 overflow-visible" width={sheet.width} height={sheet.height} viewBox={`0 0 ${sheet.width} ${sheet.height}`}>
              {(showRoutes || tool === 'draw' || tool === 'erase') &&
                sheetDrawings.map((d) => (
                  <g key={d.id}>
                    <polyline points={d.points.join(' ')} fill="none" stroke={d.color} strokeWidth={d.width} strokeLinecap="round" strokeLinejoin="round" />
                    {tool === 'erase' && (
                      <polyline data-draw={d.id} points={d.points.join(' ')} fill="none" stroke="transparent" strokeWidth={Math.max(16, 24 / view.s)} strokeLinecap="round" strokeLinejoin="round" style={{ cursor: 'pointer' }} />
                    )}
                  </g>
                ))}
              {stroke && stroke.length >= 4 && (
                <polyline points={stroke.join(' ')} fill="none" stroke={penColor} strokeWidth={PEN_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
              )}
              {visible.map((i) => {
                if (i.cls === 'UNKNOWN') {
                  return <rect key={i.id} data-id={i.id} x={i.x - r} y={i.y - r} width={2 * r} height={2 * r} fill="transparent" stroke="#dc2626" strokeWidth={2} strokeDasharray="4 3" />;
                }
                const st = work.get(i.uid);
                const on = sel.has(i.uid);
                return (
                  <circle
                    key={i.id}
                    data-id={i.id}
                    cx={i.x}
                    cy={i.y}
                    r={on ? r * 1.35 : r}
                    fill={st?.done ? DONE : '#fff'}
                    fillOpacity={st?.done ? 0.85 : 0.6}
                    stroke={on ? '#f59e0b' : st?.done ? DONE : OPEN}
                    strokeWidth={on ? 4 : 2.2}
                    strokeDasharray={i.existing ? '3 2' : undefined}
                  />
                );
              })}
              {rect && <rect x={rect[0]} y={rect[1]} width={rect[2]} height={rect[3]} fill="rgba(245,158,11,0.12)" stroke="#f59e0b" strokeWidth={2 / view.s} />}
              {addAt && <circle cx={addAt.x} cy={addAt.y} r={r * 1.3} fill="none" stroke="#2563eb" strokeWidth={3} strokeDasharray="4 3" />}
              {sheetIssues.filter((x) => x.status === 'open' || x.id === flash).map((x) => (
                <g key={x.id}>
                  {x.id === flash && <circle cx={x.x} cy={x.y} r={r * 4} fill="none" stroke={x.punch_list_id ? PUNCH : ISSUE} strokeWidth={6} strokeOpacity={0.6} />}
                  <circle cx={x.x} cy={x.y} r={r * 1.9} fill={x.status === 'fixed' ? DONE : x.punch_list_id ? PUNCH : ISSUE} fillOpacity={0.18} stroke={x.status === 'fixed' ? DONE : x.punch_list_id ? PUNCH : ISSUE} strokeWidth={4} />
                  <text x={x.x} y={x.y} textAnchor="middle" dominantBaseline="central" fontSize={r * 1.9} fontWeight={800} fill={x.status === 'fixed' ? DONE : x.punch_list_id ? PUNCH : ISSUE} style={{ pointerEvents: 'none' }}>{x.status === 'fixed' ? '✓' : x.punch_list_id ? 'P' : '!'}</text>
                  <circle data-issue={x.id} cx={x.x} cy={x.y} r={Math.max(r * 2.2, 18 / view.s)} fill="transparent" style={{ cursor: 'pointer' }} />
                </g>
              ))}
              {panelUids.size > 0 && sheetItems.filter((i) => panelUids.has(i.uid)).map((i) => (
                <circle key={`pl-${i.id}`} cx={i.x} cy={i.y} r={r * 2} fill={pickId ? '#16a34a' : '#ea580c'} fillOpacity={0.22} stroke={pickId ? '#16a34a' : '#ea580c'} strokeWidth={4} style={{ pointerEvents: 'none' }} />
              ))}
              {issueAt && <circle cx={issueAt.x} cy={issueAt.y} r={r * 1.9} fill={punch ? PUNCH : ISSUE} fillOpacity={0.18} stroke={punch ? PUNCH : ISSUE} strokeWidth={4} strokeDasharray="6 4" />}
            </svg>
          </div>

          <div data-ui className="absolute left-2 top-2 flex gap-1">
            <ToolButton on={tool === 'pan'} onClick={() => setTool('pan')} icon={<Hand className="h-4 w-4" />} label="Move" />
            <ToolButton on={tool === 'select'} onClick={() => setTool('select')} icon={<MousePointer2 className="h-4 w-4" />} label="Select" />
            <ToolButton on={tool === 'issue'} onClick={() => setTool('issue')} icon={<AlertCircle className="h-4 w-4 text-red-600" />} label="Problem" />
            {isOwner && <ToolButton on={tool === 'add'} onClick={() => setTool('add')} icon={<Plus className="h-4 w-4" />} label="Add device" />}
            {isOwner && <ToolButton on={tool === 'draw'} onClick={() => setTool('draw')} icon={<Pencil className="h-4 w-4" />} label="Draw" />}
            {isOwner && sheetDrawings.length > 0 && <ToolButton on={tool === 'erase'} onClick={() => setTool('erase')} icon={<Eraser className="h-4 w-4" />} label="Erase" />}
          </div>
          {isOwner && tool === 'draw' && (
            <div data-ui className="absolute left-2 top-12 flex items-center gap-1.5 rounded-lg border border-navy-100 bg-white p-1.5 shadow-sm">
              {PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  onClick={() => setPenColor(c)}
                  className={`h-7 w-7 rounded-full border-2 ${penColor === c ? 'border-navy-900 ring-2 ring-amber-400' : 'border-white'}`}
                  style={{ background: c }}
                />
              ))}
              <button
                type="button"
                aria-label="Undo last line"
                disabled={myStrokes.length === 0 || delDrawing.isPending}
                onClick={undo}
                className="ml-1 grid h-7 w-7 place-items-center rounded-md border border-navy-100 text-ink disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
              </button>
            </div>
          )}
          <div data-ui className="absolute right-2 top-2 flex flex-col gap-1">
            <IconBtn label="Zoom in" onClick={() => zoomAt(1.3, vpRef.current!.clientWidth / 2, vpRef.current!.clientHeight / 2)}><ZoomIn className="h-4 w-4" /></IconBtn>
            <IconBtn label="Zoom out" onClick={() => zoomAt(1 / 1.3, vpRef.current!.clientWidth / 2, vpRef.current!.clientHeight / 2)}><ZoomOut className="h-4 w-4" /></IconBtn>
            <IconBtn label="Fit" onClick={fit}><Maximize2 className="h-4 w-4" /></IconBtn>
          </div>

          {sel.size > 0 && (
            <div data-ui className="absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl bg-navy-900 p-2 text-white shadow-lg">
              <span className="px-2 text-sm font-medium">{sel.size} selected</span>
              <Button size="sm" variant="success" icon={<Check className="h-4 w-4" />} loading={mark.isPending} onClick={() => act(true)}>Done</Button>
              <Button size="sm" variant="secondary" loading={mark.isPending} onClick={() => act(false)}>Not done</Button>
              <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" icon={<X className="h-4 w-4" />} onClick={() => setSel(new Set())} aria-label="Clear selection" />
            </div>
          )}
          {tool === 'select' && sel.size === 0 && (
            <div data-ui className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-ink-muted shadow">
              Tap devices or drag a box around them, or pick a room on the right
            </div>
          )}
          {tool === 'draw' && (
            <div data-ui className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-ink-muted shadow">
              Draw with one finger · two fingers to zoom · saved automatically
            </div>
          )}
          {tool === 'erase' && (
            <div data-ui className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-ink-muted shadow">
              Tap a line to delete it
            </div>
          )}
          {tool === 'issue' && (
            <div data-ui className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-ink-muted shadow">
              {punch ? 'Tap the plan where each punch item is' : 'Tap the plan where the problem is'}
            </div>
          )}
          {tool === 'add' && (
            <div data-ui className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-white/90 px-3 py-1.5 text-xs text-ink-muted shadow">
              Tap the plan where the missing device is
            </div>
          )}
        </div>
      </div>

      <aside className="max-h-[calc(100vh-200px)] overflow-auto rounded-xl border border-navy-100 bg-white p-3">
        {pickId && panelFocus && (
          <div className="mb-3 rounded-xl border-2 border-emerald-300 bg-emerald-50 p-2.5">
            <p className="text-sm font-semibold text-ink">Put all at once on {panelFocus.label}</p>
            <p className="mb-1.5 text-xs text-ink-muted">This sheet. Or tap a room below, then “Put on breaker”.</p>
            {names.map(([n]) => {
              const uids = sheetItems.filter((i) => i.name === n && !i.existing).map((i) => i.uid);
              const mine = uids.filter((u) => breakerOf.get(u)?.id === pickId).length;
              if (!uids.length) return null;
              return (
                <div key={`pk-${n}`} className="flex items-center gap-2 py-1 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink">{n}</span>
                  <span className="tabular-nums text-xs text-ink-muted">{mine}/{uids.length}</span>
                  {mine < uids.length ? (
                    <button type="button" className="rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white" disabled={linkDevices.isPending}
                      onClick={() => linkDevices.mutate({ uids: uids.filter((u) => breakerOf.get(u)?.id !== pickId), breakerId: pickId }, { onError: (err) => showToast('Could not save', errorMessage(err, 'Try again.')) })}>
                      + All
                    </button>
                  ) : (
                    <button type="button" className="rounded-md border border-navy-200 px-2 py-1 text-xs font-semibold" disabled={linkDevices.isPending}
                      onClick={() => linkDevices.mutate({ uids, breakerId: null })}>
                      Take off
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <h3 className="mb-2 text-sm font-semibold text-ink">{sheet.number} · {sheet.discipline}</h3>
        {names.map(([n, c]) => (
          <label key={n} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              checked={!hidden.has(n)}
              onChange={(e) =>
                setHidden((h) => {
                  const x = new Set(h);
                  if (e.target.checked) x.delete(n);
                  else x.add(n);
                  return x;
                })
              }
            />
            <span className="flex-1 text-ink">{n}</span>
            <span className="tabular-nums text-ink-muted">{c.done}/{c.total}</span>
          </label>
        ))}
        {sheetIssues.length > 0 && (
          <>
            <h3 className="mb-1 mt-4 flex items-center gap-1.5 text-sm font-semibold text-ink">
              <AlertCircle className="h-4 w-4 text-red-600" /> Problems &amp; punch
              <span className="font-normal text-ink-subtle">({sheetIssues.filter((x) => x.status === 'open').length} open)</span>
            </h3>
            {sheetIssues.map((x) => (
              <div key={x.id} className={`border-b border-navy-100 py-1.5 text-sm ${x.status === 'fixed' ? 'opacity-60' : ''}`}>
                <button type="button" className="block w-full text-left" onClick={() => centerOn(x.x, x.y)}>
                  <span className={x.status === 'fixed' ? 'text-ink line-through' : 'text-ink'}>{x.punch_list_id && <b className="mr-1 text-orange-600">P</b>}{x.note || (x.punch_list_id ? 'Punch item' : 'Problem (no note)')}</span>
                  <span className="block text-xs text-ink-muted">
                    {x.author?.full_name ?? 'Someone'} · {formatDate(x.created_at, timezone)}
                    {x.status === 'fixed' && ` · fixed${x.fixer ? ` by ${x.fixer.full_name}` : ''}`}
                  </span>
                </button>
                <div className="mt-1 flex gap-3 text-xs">
                  <button type="button" className="font-medium text-emerald-700 underline" onClick={() => setIssue.mutate({ id: x.id, fixed: x.status !== 'fixed' })}>
                    {x.status === 'fixed' ? 'Open again' : 'Mark fixed'}
                  </button>
                  {(isOwner || x.created_by === userId) && (
                    <button type="button" className="text-red-600 underline" onClick={() => delIssue.mutate(x.id)}>Delete</button>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
        <h3 className="mb-1 mt-4 text-sm font-semibold text-ink">Rooms <span className="font-normal text-ink-subtle">(tap to select all)</span></h3>
        {rooms.map(([room, c]) => (
          <button
            key={room || '-'}
            type="button"
            className="block w-full border-b border-navy-100 py-1.5 text-left text-sm hover:bg-navy-50"
            onClick={() => {
              setTool('select');
              setSel(new Set(visible.filter((i) => i.room === room && isCountable(i)).map((i) => i.uid)));
            }}
          >
            <div className="flex justify-between">
              <span className="text-ink">{roomLabel(room)}</span>
              <span className="tabular-nums text-ink-muted">{c.done}/{c.total}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-navy-100">
              <div className="h-full rounded bg-emerald-600" style={{ width: `${c.total ? (100 * c.done) / c.total : 0}%` }} />
            </div>
          </button>
        ))}
      </aside>

      {tip && (
        <div className="fixed z-50 max-w-[280px] rounded-lg bg-navy-900 px-3 py-2 text-sm text-white shadow-lg" style={{ left: Math.min(tip.x + 12, window.innerWidth - 290), top: tip.y + 12 }}>
          <p className="font-semibold">{tip.item.name}</p>
          <p className="text-white/80">{roomLabel(tip.item.room)} · {tip.item.sheet}</p>
          {tip.item.existing ? (
            <p className="mt-1 text-white/80">Existing to remain</p>
          ) : (() => {
            const st = work.get(tip.item.uid);
            if (!st) return <p className="mt-1 text-white/80">Not done</p>;
            return (
              <p className="mt-1">
                {st.done ? '✓ Done' : 'Marked not done'} by <b>{st.by}</b>
                <br />
                <span className="text-white/70">{formatDate(st.at, timezone)} · {formatTime(st.at, timezone)}</span>
              </p>
            );
          })()}
          {!tip.item.existing && breakers.length > 0 && (
            <div className="mt-2 border-t border-white/15 pt-2">
              <label htmlFor="tip-brk" className="text-xs text-white/70">Breaker</label>
              <select
                id="tip-brk"
                className="mt-0.5 w-full rounded-md bg-white/10 px-2 py-1.5 text-sm text-white"
                value={breakerOf.get(tip.item.uid)?.id ?? ''}
                onChange={(e) => linkDevices.mutate({ uids: [tip.item.uid], breakerId: e.target.value || null }, { onError: (err) => showToast('Could not save', errorMessage(err, 'Try again.')) })}
              >
                <option value="" className="text-ink">— none —</option>
                {(panelsQ.data ?? []).map((p) => (
                  <optgroup key={p.id} label={p.name} className="text-ink">
                    {breakers.filter((b) => b.panel_id === p.id && b.type !== 'Space').map((b) => (
                      <option key={b.id} value={b.id} className="text-ink">{b.label}{b.description ? ` · ${b.description}` : ''}{b.room ? ` · ${b.room}` : ''}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {breakerOf.get(tip.item.uid) && (
                <Link to={`${location.pathname.replace(/\/plans$/, '/panels')}?panel=${breakerOf.get(tip.item.uid)!.panel_id}&n=${breakerOf.get(tip.item.uid)!.n}`} className="mt-1 inline-block text-xs underline">Open {breakerOf.get(tip.item.uid)!.label} on the panel</Link>
              )}
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <button type="button" className="text-xs underline" onClick={() => setTip(null)}>Close</button>
            {isOwner && (
              <button
                type="button"
                className="ml-auto flex items-center gap-1 text-xs text-red-300 underline"
                onClick={async () => {
                  await delItem.mutateAsync(tip.item.id);
                  setTip(null);
                }}
              >
                <Trash2 className="h-3 w-3" /> Remove (wrong)
              </button>
            )}
          </div>
        </div>
      )}

      {issueTip && (
        <div className="fixed z-50 max-w-[280px] rounded-lg bg-white px-3 py-2 text-sm text-ink shadow-lg ring-2 ring-red-500" style={{ left: Math.max(8, Math.min(issueTip.x + 12, window.innerWidth - 290)), top: Math.min(issueTip.y + 12, window.innerHeight - 170) }}>
          <p className="flex items-center gap-1.5 font-semibold text-red-700"><AlertCircle className="h-4 w-4" /> Problem</p>
          <p className="mt-1 whitespace-pre-wrap">{issueTip.issue.note || 'No note'}</p>
          <p className="mt-1 text-xs text-ink-muted">{issueTip.issue.author?.full_name ?? 'Someone'} · {formatDate(issueTip.issue.created_at, timezone)} · {formatTime(issueTip.issue.created_at, timezone)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="success" icon={<Check className="h-4 w-4" />} onClick={() => { setIssue.mutate({ id: issueTip.issue.id, fixed: true }); setIssueTip(null); }}>Fixed</Button>
            {(isOwner || issueTip.issue.created_by === userId) && (
              <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => { delIssue.mutate(issueTip.issue.id); setIssueTip(null); }}>Delete</Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setIssueTip(null)}>Close</Button>
          </div>
        </div>
      )}

      <Modal open={!!issueAt} onClose={() => setIssueAt(null)} title={punch ? `Punch item · ${punch.title}` : 'Mark a problem'}>
        <div className="space-y-3">
          <Textarea id="issue-note" aria-label={punch ? 'Punch item' : 'What is wrong?'} rows={3} autoFocus value={issueNote} onChange={(e) => setIssueNote(e.target.value)} placeholder={punch ? 'Write the item as it is on the punch list, e.g. Rm 214 – cover plate missing' : 'e.g. Outlet missing, box in the wrong place, damaged…'} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIssueAt(null)}>Cancel</Button>
            <Button variant={punch ? 'primary' : 'danger'} icon={<AlertCircle className="h-4 w-4" />} loading={addIssue.isPending} onClick={saveIssue}>{punch ? 'Add punch item' : 'Mark problem'}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={!!addAt} onClose={() => setAddAt(null)} title="Add a missing device">
        <div className="space-y-3">
          <Select aria-label="Device type" value={addCls} onChange={(e) => setAddCls(e.target.value)}>
            {ADD_CHOICES.map((c) => (
              <option key={c} value={c}>{CLASSES[c] ?? (c.startsWith('L') ? `Light fixture ${c}` : `Emergency light ${c}`)}</option>
            ))}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAddAt(null)}>Cancel</Button>
            <Button variant="primary" loading={addItem.isPending} onClick={confirmAdd}>Add</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function ToolButton({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium shadow-sm ${on ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-100 bg-white text-ink'}`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid h-9 w-9 place-items-center rounded-lg border border-navy-100 bg-white text-ink shadow-sm">
      {children}
    </button>
  );
}
