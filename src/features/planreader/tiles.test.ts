import { describe, it, expect } from 'vitest';
import { tileOf, type TileKey } from './tiles';

// Totals of the sample plan (0051_demo_plan.sql), grouped by discipline.
const DEMO: [string, string, number][] = [
  ['Lighting', 'Dimmer switch (D)', 6], ['Lighting', 'Emergency light EM1', 16], ['Lighting', 'Exit sign', 3],
  ['Lighting', 'Light fixture L1', 48], ['Lighting', 'Light fixture L2', 8], ['Lighting', 'Light fixture L3', 5],
  ['Lighting', 'Light fixture L4', 4], ['Lighting', 'Occupancy sensor (OS)', 11],
  ['Low voltage', 'Data outlet', 25], ['Low voltage', 'PA speaker + clock (SP)', 13],
  ['Low voltage', 'Telephone data outlet (48")', 7], ['Low voltage', 'Wireless access point (WAP)', 10],
  ['Power', 'Duplex receptacle (TR)', 46], ['Power', 'Equipment connection (VAV/mech.)', 2], ['Power', 'GFCI receptacle', 6],
  ['Power', 'Junction box (J)', 8], ['Power', 'Quad receptacle', 13], ['Power', 'Disconnect / equipment', 3],
];

describe('overview tiles', () => {
  it('sorts a plan that is grouped by discipline', () => {
    const n: Partial<Record<TileKey, number>> = {};
    for (const [category, item, count] of DEMO) { const k = tileOf({ category, item }); n[k] = (n[k] ?? 0) + count; }
    expect(n).toEqual({ Lighting: 84, 'Switches & controls': 17, Receptacles: 65, 'Data & low voltage': 55, 'Equipment & connections': 13 });
  });

  it('keeps the categories the AI answers with', () => {
    const keys: TileKey[] = ['Lighting', 'Switches & controls', 'Receptacles', 'Data & low voltage', 'Equipment & connections'];
    for (const k of keys) expect(tileOf({ category: k, item: 'Any device' })).toBe(k);
    expect(tileOf({ category: 'Other', item: 'Duplex receptacle' })).toBe('Equipment & connections');
    expect(tileOf({ category: 'Equipment & connections', item: 'Disconnect switch 30A' })).toBe('Equipment & connections');
  });

  it('keeps a fixture with a built-in sensor under lights, and a disconnect switch under equipment', () => {
    expect(tileOf({ category: 'Lighting', item: '2x4 LED troffer with occupancy sensor' })).toBe('Lighting');
    expect(tileOf({ category: 'Power', item: 'Disconnect switch 30A' })).toBe('Equipment & connections');
  });

  it('counts a device without a category as equipment', () => {
    expect(tileOf({ item: 'Something' })).toBe('Equipment & connections');
    expect(tileOf({})).toBe('Equipment & connections');
  });
});
