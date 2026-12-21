import jsPDF from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import type { AiCount, AiInstall, AiLight, AiMaterial, AiReport } from './ai';

/**
 * "Materials by room" PDF, made from a plan the AI already read (no new AI call):
 * every floor → every room → what goes there and why (height / spec / sheet from the plan notes),
 * then one shopping list for the whole project.
 */

const STOP = new Set(['with', 'and', 'the', 'for', 'of', 'in', 'on', 'to', 'a', 'an', 'new', 'type', 'ea']);
const words = (s?: string) => new Set((s ?? '').toLowerCase().replace(/^~\s*/, '').replace(/[^a-z0-9"]+/g, ' ').split(' ').filter((w) => w.length > 1 && !STOP.has(w)));
const clean = (s?: string) => (s ?? '').replace(/^~\s*/, '').trim();
const uncertain = (s?: string) => (s ?? '').trim().startsWith('~');
const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : Number(n) || 0);
const realHeight = (h?: string | null) => { const t = (h ?? '').trim(); return t && !/^null$|not (stated|specified|shown|given)/i.test(t) ? t : ''; };

/** Short label of a room for the shopping list: "202" from "202 Science lab", else the name. */
function roomShort(room?: string) {
  const r = clean(room);
  const m = r.match(/^([A-Z]?\d{1,4}[A-Z]?)\b/i);
  return m ? m[1]! : r;
}

function matchInstall(item: string | undefined, install: AiInstall[]): AiInstall | null {
  const a = words(item);
  if (!a.size) return null;
  const sym = clean(item).toUpperCase();
  let best: AiInstall | null = null;
  let score = 0;
  for (const it of install) {
    if (it.symbol && it.symbol.toUpperCase() === sym) return it;
    const b = words(it.device);
    if (!b.size) continue;
    let common = 0;
    a.forEach((w) => { if (b.has(w)) common++; });
    const s = common / Math.min(a.size, b.size);
    if (s > score) { score = s; best = it; }
  }
  return score >= 0.6 ? best : null;
}

/** Light fixture whose type tag starts the item name, e.g. "L6 wall luminaire" -> type L6. */
function matchLight(item: string | undefined, lights: AiLight[]): AiLight | null {
  const first = clean(item).split(/[\s,(]+/)[0]?.toUpperCase() ?? '';
  if (!first) return null;
  return lights.find((l) => (l.type ?? '').trim().toUpperCase() === first) ?? null;
}

export interface MaterialsPdfInput {
  report: AiReport;
  companyName?: string;
  /** Company mounting standards, key = standardKey(device). */
  standards?: Record<string, string>;
  standardKey?: (device?: string) => string;
}

export function materialsPdf({ report: r, companyName, standards = {}, standardKey }: MaterialsPdfInput) {
  const el = r.electrical ?? {};
  const floors = (el.floors ?? r.floors ?? []).map((f) => ({ ...f, totals: (f.totals ?? []).filter((t) => t.category !== 'Fire alarm') }));
  const install = el.install ?? [];
  const materials: AiMaterial[] = el.materials ?? r.materials ?? [];
  const fa = r.fire_alarm;
  const faFloors = fa?.floors ?? (fa?.devices?.length ? [{ name: 'All floors', devices: fa.devices }] : []);
  const project = typeof r.project === 'string' ? { name: r.project } : r.project ?? {};
  const pname = clean(project.name) || 'Plan';

  const lights = el.lighting ?? r.lighting ?? [];
  const why = (item?: string) => {
    const m = matchInstall(item, install);
    if (!m) {
      const l = matchLight(item, lights);
      if (l) return [clean(l.description).replace(/[;,]?\s*(total\s+)?count (was )?not (reliably )?(resolved|clear)[^,;]*/gi, ''), l.mounting, l.watts ? `${l.watts} W` : '', [l.manufacturer, l.catalog].filter(Boolean).join(' ')].filter(Boolean).join(', ') + ' (fixture schedule)';
      return uncertain(item) ? 'AI was not sure - check the drawings' : 'Counted on the floor plan';
    }
    const planH = realHeight(m.mount_height);
    const std = !planH && standardKey ? standards[standardKey(m.device)] : '';
    const h = planH || (std ? `${std} (company standard)` : 'height not on plan');
    const parts = [h, m.spec].filter(Boolean).join(', ');
    return m.source ? `${parts} (${m.source})` : parts;
  };

  // shopping list: every item added up across rooms, with where it goes
  const shop = new Map<string, { name: string; qty: number; where: Map<string, number>; check: boolean }>();
  const addShop = (item: AiCount, where: string) => {
    const name = clean(item.item);
    const n = num(item.count);
    if (!name || n <= 0) return;
    const k = name.toLowerCase();
    const row = shop.get(k) ?? { name, qty: 0, where: new Map(), check: false };
    row.qty += n;
    row.where.set(where, (row.where.get(where) ?? 0) + n);
    row.check ||= uncertain(item.item);
    shop.set(k, row);
  };

  let roomCount = 0;
  let pcs = 0;
  for (const f of floors) {
    const rooms = (f.rooms ?? []).filter((rm) => (rm.items ?? []).length);
    if (rooms.length) {
      for (const rm of rooms) { roomCount++; for (const it of rm.items ?? []) { pcs += num(it.count); addShop(it, roomShort(rm.room)); } }
    } else {
      for (const it of f.totals ?? []) { pcs += num(it.count); addShop(it, clean(f.name) || 'Floor'); }
    }
  }
  for (const f of faFloors) for (const it of f.devices ?? []) addShop({ ...it, item: `Fire alarm: ${clean(it.item)}` }, clean(f.name) || 'Floor');

  const extra = materials.filter((m) => clean(m.item));
  const shopRows = [...shop.values()].sort((a, b) => b.qty - a.qty);

  // ---- document ----
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const M = 40;
  const NAVY: [number, number, number] = [15, 31, 58];
  const MUTED: [number, number, number] = [102, 112, 133];
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80;

  // cover header
  doc.setFillColor(245, 197, 24).roundedRect(M, 34, 26, 26, 5, 5, 'F');
  doc.setTextColor(...NAVY).setFont('helvetica', 'bold').setFontSize(15).text('V', M + 8.5, 52);
  doc.setFontSize(14).text(companyName || 'Materials by room', M + 36, 46);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED).text('Materials by room', M + 36, 58);
  doc.text(['Made with VoltTracking', new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), clean(project.issue_date)].filter(Boolean), W - M, 42, { align: 'right' });
  doc.setDrawColor(...NAVY).setLineWidth(2).line(M, 72, W - M, 72);

  doc.setTextColor(27, 35, 51).setFont('helvetica', 'bold').setFontSize(20);
  const title = doc.splitTextToSize(pname, W - 2 * M) as string[];
  doc.text(title, M, 102);
  let y = 102 + (title.length - 1) * 22;
  const sub = [clean(project.address), r.sheets?.length ? `${r.sheets.length} sheets` : ''].filter(Boolean).join(' · ');
  if (sub) { doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED).text(sub, M, y + 18); y += 18; }

  // stats
  const stats: [string, string][] = [[String(floors.length), 'floors'], [String(roomCount), 'rooms'], [String(pcs), 'devices & fixtures'], [String(shopRows.length + extra.length), 'items to order']];
  const bw = (W - 2 * M - 3 * 10) / 4;
  stats.forEach(([n, l], i) => {
    const x = M + i * (bw + 10);
    doc.setDrawColor(228, 231, 238).setLineWidth(1).roundedRect(x, y + 16, bw, 46, 8, 8, 'S');
    doc.setTextColor(27, 35, 51).setFont('helvetica', 'bold').setFontSize(17).text(n, x + 10, y + 38);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED).text(l, x + 10, y + 52);
  });
  y += 80;

  const ensure = (need: number) => { if (y + need > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 50; } };
  const banner = (text: string, right: string) => {
    ensure(70);
    doc.setFillColor(...NAVY).roundedRect(M, y, W - 2 * M, 24, 5, 5, 'F');
    doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(11).text(text, M + 10, y + 16);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(184, 194, 214).text(right, W - M - 10, y + 16, { align: 'right' });
    y += 30;
  };

  type Row = RowInput;
  const table = (body: Row[]) => {
    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M },
      body,
      theme: 'plain',
      styles: { fontSize: 9, cellPadding: { top: 4, bottom: 4, left: 4, right: 4 }, textColor: [27, 35, 51], lineColor: [238, 240, 244], lineWidth: { bottom: 0.5 } },
      columnStyles: { 0: { cellWidth: 40, halign: 'right', fontStyle: 'bold', fontSize: 11 }, 1: { cellWidth: 215, fontStyle: 'bold' }, 2: { textColor: MUTED, fontSize: 8 } },
    });
    y = lastY() + 14;
  };
  const roomHead = (name: string, n: number): Row => [{ content: `${name}   ·   ${n} pcs`, colSpan: 3, styles: { fontStyle: 'bold', fontSize: 10.5, fillColor: [244, 246, 250], textColor: NAVY, halign: 'left' } }];
  const line = (it: AiCount, forWhat: string): Row => [String(num(it.count) || '—'), `${clean(it.item)}${uncertain(it.item) ? ' (check)' : ''} for ${forWhat}`, why(it.item)];

  for (const f of floors) {
    const fname = clean(f.name) || 'Floor';
    const rooms = (f.rooms ?? []).filter((rm) => (rm.items ?? []).length);
    const fpcs = rooms.length ? rooms.reduce((a, rm) => a + (rm.items ?? []).reduce((b, it) => b + num(it.count), 0), 0) : (f.totals ?? []).reduce((a, it) => a + num(it.count), 0);
    banner(fname, rooms.length ? `${rooms.length} rooms · ${fpcs} pcs` : `${fpcs} pcs (no room breakdown on the plan)`);
    const body: Row[] = [];
    if (rooms.length) {
      for (const rm of rooms) {
        const rn = clean(rm.room) || 'Room';
        body.push(roomHead(rn, (rm.items ?? []).reduce((a, it) => a + num(it.count), 0)));
        for (const it of rm.items ?? []) if (clean(it.item)) body.push(line(it, `room ${rn}`));
      }
    } else {
      for (const it of f.totals ?? []) if (clean(it.item)) body.push(line(it, fname.toLowerCase()));
    }
    table(body);
  }

  if (faFloors.some((f) => (f.devices ?? []).length)) {
    banner('Fire alarm', 'by floor');
    const body: Row[] = [];
    for (const f of faFloors) {
      if (!(f.devices ?? []).length) continue;
      body.push(roomHead(clean(f.name) || 'Floor', (f.devices ?? []).reduce((a, it) => a + num(it.count), 0)));
      for (const it of f.devices ?? []) if (clean(it.item)) body.push([String(num(it.count) || '—'), `${clean(it.item)} for ${clean(f.name) || 'this floor'}`, 'Fire alarm plan']);
    }
    table(body);
  }

  if (!floors.length && !faFloors.length) {
    doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...MUTED).text('The AI report has no floors or rooms for this plan. Only the shopping list is below.', M, y);
    y += 20;
  }

  // shopping list
  doc.addPage();
  y = 50;
  doc.setTextColor(27, 35, 51).setFont('helvetica', 'bold').setFontSize(17).text('Shopping list - whole project', M, y);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...MUTED)
    .text('All floors added up. Wire and conduit are an estimate (+10% extra) - check them before you order.', M, y + 16);
  const box = { content: '', styles: { cellWidth: 18 } };
  const body: Row[] = shopRows.map((s) => [
    box, `${s.name}${s.check ? ' (check)' : ''}`,
    [...s.where.entries()].map(([w, n]) => (s.where.size > 1 ? `${w} (${n})` : w)).join(', '),
    String(s.qty),
  ]);
  for (const m of extra) {
    const q = num(m.quantity);
    const ft = /^(ft|feet|lf)$/i.test((m.unit ?? '').trim());
    const qty = q > 0 ? (ft ? `${Math.ceil(q * 1.1).toLocaleString('en-US')} ft` : `${q.toLocaleString('en-US')}${m.unit && !/^ea$/i.test(m.unit) ? ` ${m.unit}` : ''}`) : (m.quantity ? String(m.quantity) : '—');
    body.push([box, `${clean(m.item)}${ft ? ' (est. +10%)' : ''}${uncertain(m.item) ? ' (check)' : ''}`, [m.category, m.basis].filter(Boolean).join(' · '), qty]);
  }
  autoTable(doc, {
    startY: y + 30,
    margin: { left: M, right: M },
    head: [['', 'Item', 'Where it goes', 'Qty']],
    body: body.length ? body : [['', 'Nothing to list', '', '']],
    theme: 'plain',
    headStyles: { fontSize: 8, textColor: MUTED, fontStyle: 'bold', lineColor: [228, 231, 238], lineWidth: { bottom: 1.5 } },
    styles: { fontSize: 9, cellPadding: 5, textColor: [27, 35, 51], lineColor: [238, 240, 244], lineWidth: { bottom: 0.5 } },
    columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 210 }, 2: { textColor: MUTED, fontSize: 8 }, 3: { halign: 'right', fontStyle: 'bold', cellWidth: 62 } },
    didDrawCell: (c) => {
      if (c.section === 'body' && c.column.index === 0 && body.length) {
        doc.setDrawColor(152, 162, 179).setLineWidth(1).roundedRect(c.cell.x + 3, c.cell.y + 5, 10, 10, 2, 2, 'S');
      }
    },
  });
  y = lastY() + 18;
  ensure(40);
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...MUTED)
    .text(doc.splitTextToSize('Read by AI from the plan. Counts marked (check) were uncertain. Heights and specs come from the plan notes; "height not on plan" means the drawings do not say.', W - 2 * M) as string[], M, y);

  // footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    const h = doc.internal.pageSize.getHeight();
    doc.setDrawColor(228, 231, 238).setLineWidth(0.5).line(M, h - 30, W - M, h - 30);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(152, 162, 179);
    doc.text(`${pname} · Materials by room`, M, h - 18);
    doc.text(`Page ${p} of ${pages}`, W - M, h - 18, { align: 'right' });
  }

  doc.save(`${pname.replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'plan'}-materials-by-room.pdf`);
}
