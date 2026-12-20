// Puts punch items the AI read from the punch list onto the plan, using what
// Plan Reader already knows: the room every device is in and what it is.
import type { PlanItem, PlanSheet } from '@/lib/database.types';

export interface AiPunchItem {
  text: string;
  room?: string | null;
  floor?: string | null;
  device?: string | null;
  discipline?: string | null;
}

export type Fit = 'device' | 'room' | 'none';

export interface PlacedPunch {
  key: string;
  text: string;
  fit: Fit;
  sheet: string | null;
  x: number;
  y: number;
  where: string; // "Rm 214 · E2.01 · receptacle"
}

const DISC: Record<string, string> = {
  power: 'Power',
  lighting: 'Lighting',
  low_voltage: 'Low voltage',
  fire_alarm: 'Fire alarm',
};

const DEVICE: Record<string, RegExp> = {
  receptacle: /recept|duplex|quad|outlet|gfci|gfi|usb/i,
  gfci: /gfci|gfi/i,
  data: /data|tel|wap|jack|cat ?6/i,
  switch: /switch|occupancy|dimmer/i,
  light: /light|fixture|luminaire|downlight|troffer/i,
  exit: /exit/i,
  emergency: /emergency|em light|bug ?eye/i,
  fire_alarm: /smoke|heat det|horn|strobe|pull|detector|fire|speaker strobe/i,
  panel: /panel/i,
};

const DEVICE_DISC: Record<string, string> = {
  receptacle: 'Power', gfci: 'Power', switch: 'Lighting', light: 'Lighting', exit: 'Lighting',
  emergency: 'Lighting', data: 'Low voltage', fire_alarm: 'Fire alarm', panel: 'Power',
};

const norm = (s: string) =>
  s.toUpperCase().replace(/^(RM\.?|ROOM)\s*/, '').replace(/[^A-Z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim();

/** Does a Plan Reader room ("214 CLASSROOM") match what the punch list says ("214", "Room 214", "Gym")? */
function roomMatches(planRoom: string, wanted: string): boolean {
  if (!planRoom) return false;
  const p = norm(planRoom);
  const w = norm(wanted);
  if (!w) return false;
  const pNum = p.split(' ')[0] ?? '';
  const wNum = w.split(' ')[0] ?? '';
  if (/\d/.test(wNum)) return pNum === wNum;
  return p.includes(w) || (w.length >= 3 && p.split(' ').some((t) => t.length >= 3 && w.includes(t)));
}

export function placePunch(ai: AiPunchItem[], sheets: PlanSheet[], items: PlanItem[]): PlacedPunch[] {
  const sheetBy = new Map(sheets.map((s) => [s.number, s]));
  return ai
    .filter((a) => a && typeof a.text === 'string' && a.text.trim())
    .map((a, n) => {
      const key = `${n}`;
      const text = a.text.trim();
      const device = a.device && DEVICE[a.device] ? a.device : null;
      const disc = DISC[a.discipline ?? ''] ?? (device ? DEVICE_DISC[device] : undefined);
      const none: PlacedPunch = { key, text, fit: 'none', sheet: null, x: 0, y: 0, where: a.room ? `Rm ${a.room} not found on the plan` : 'No room in the item' };
      if (!a.room) return none;

      let inRoom = items.filter((i) => !i.existing && roomMatches(i.room, a.room!));
      if (a.floor && inRoom.length) {
        const f = inRoom.filter((i) => (sheetBy.get(i.sheet)?.floor ?? '').includes(String(a.floor)));
        if (f.length) inRoom = f;
      }
      if (!inRoom.length) return none;

      // the sheet: the item's discipline first, else where the room has the most devices
      const count = new Map<string, number>();
      for (const i of inRoom) count.set(i.sheet, (count.get(i.sheet) ?? 0) + 1);
      const ranked = [...count.entries()].sort((x, y) => y[1] - x[1]).map(([s]) => s);
      const sheetNo = ranked.find((s) => disc && sheetBy.get(s)?.discipline === disc) ?? ranked[0]!;
      const onSheet = inRoom.filter((i) => i.sheet === sheetNo);
      const cx = onSheet.reduce((t, i) => t + i.x, 0) / onSheet.length;
      const cy = onSheet.reduce((t, i) => t + i.y, 0) / onSheet.length;
      const roomName = onSheet[0]!.room;

      if (device) {
        const re = DEVICE[device]!;
        const hits = inRoom.filter((i) => re.test(i.name) || re.test(i.cls));
        const hitsHere = hits.filter((i) => i.sheet === sheetNo);
        const pool = hitsHere.length ? hitsHere : hits;
        if (pool.length) {
          const best = pool.reduce((b, i) => (Math.hypot(i.x - cx, i.y - cy) < Math.hypot(b.x - cx, b.y - cy) ? i : b));
          return { key, text, fit: 'device' as Fit, sheet: best.sheet, x: Math.round(best.x), y: Math.round(best.y), where: `${roomName} · ${best.sheet} · ${best.name}` };
        }
      }
      return { key, text, fit: 'room' as Fit, sheet: sheetNo, x: Math.round(cx), y: Math.round(cy), where: `${roomName} · ${sheetNo} · middle of the room` };
    });
}

/** Items the AI found but could not place: the plan page asks for them one by one. */
export const queueKey = (punchId: string) => `punch-queue-${punchId}`;
