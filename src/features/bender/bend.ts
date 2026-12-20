/**
 * Conduit bending math for a hand bender (EMT). Values are the usual field
 * tables; the take-up differs a little between benders, so it is editable.
 * All lengths are inches.
 */

export const SIZES = ['1/2"', '3/4"', '1"', '1-1/4"'] as const;
export type Size = (typeof SIZES)[number];

/** 90° take-up (deduct) from the bender's arrow, by EMT size. */
export const TAKE_UP: Record<Size, number> = { '1/2"': 5, '3/4"': 6, '1"': 8, '1-1/4"': 11 };

export const ANGLES = [10, 22.5, 30, 45, 60] as const;
export type Angle = (typeof ANGLES)[number];

/** Distance between bends = offset height × multiplier. */
export const MULTIPLIER: Record<Angle, number> = { 10: 6, 22.5: 2.6, 30: 2, 45: 1.4, 60: 1.2 };
/** Shrink (pipe lost) per inch of offset height. */
export const SHRINK: Record<Angle, number> = { 10: 1 / 16, 22.5: 3 / 16, 30: 1 / 4, 45: 3 / 8, 60: 1 / 2 };

export type BendType = 'offset' | 'stub' | 'back2back' | 'saddle3' | 'saddle4';

export const BEND_TYPES: { key: BendType; label: string; hint: string }[] = [
  { key: 'offset', label: 'Offset', hint: 'Go around something or off the wall to a box' },
  { key: 'stub', label: '90° stub-up', hint: 'Turn up the wall to a set height' },
  { key: 'back2back', label: 'Back-to-back 90', hint: 'Two 90s a set distance apart' },
  { key: 'saddle3', label: '3-point saddle', hint: 'Cross over a round pipe' },
  { key: 'saddle4', label: '4-point saddle', hint: 'Cross over a wide obstacle (box, beam, duct)' },
];

export interface BendInput {
  type: BendType;
  size: Size;
  takeUp: number;
  height: number;     // offset / stub / saddle height
  angle: Angle;
  distance: number;   // from pipe end to the obstacle (or its center); 0 = not given
  width: number;      // 4-point saddle obstacle width
  length: number;     // back-to-back: end of pipe to back of 2nd 90
}

export interface Mark { label: string; at: number | null; note: string }
export interface BendResult {
  marks: Mark[];
  steps: string[];
  facts: { label: string; value: string }[];
  warnings: string[];
}

/** Inches → nearest 1/16 as a fraction, e.g. 27.4375 → 27-7/16". */
export function inch(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const neg = v < 0;
  let n = Math.round(Math.abs(v) * 16);
  const whole = Math.floor(n / 16);
  n -= whole * 16;
  let frac = '';
  if (n) {
    let num = n, den = 16;
    while (num % 2 === 0) { num /= 2; den /= 2; }
    frac = `${num}/${den}`;
  }
  return `${neg ? '−' : ''}${whole}${frac ? (whole ? '-' : '') + frac : whole ? '' : '0'}"`;
}
/** Inches → feet and inches when 12" or more, e.g. 3' 4-1/2". */
export function feetInch(v: number): string {
  if (Math.abs(v) < 12) return inch(v);
  const ft = Math.floor(v / 12);
  return `${ft}' ${inch(v - ft * 12)}`;
}

export function calculate(i: BendInput): BendResult {
  const warnings: string[] = [];
  const mult = MULTIPLIER[i.angle];
  const shrinkPer = SHRINK[i.angle];
  const hasDist = i.distance > 0;

  if (i.type === 'stub') {
    const mark = i.height - i.takeUp;
    if (mark <= 0) warnings.push(`The stub is shorter than the take-up (${inch(i.takeUp)}): it cannot be bent with this bender.`);
    return {
      marks: [{ label: 'Mark', at: mark, note: 'from the end of the pipe' }],
      facts: [{ label: 'Stub height', value: inch(i.height) }, { label: 'Take-up', value: inch(i.takeUp) }],
      steps: [
        `Measure ${inch(mark)} from the end of the pipe and mark it (stub ${inch(i.height)} − take-up ${inch(i.takeUp)}).`,
        'Put the pipe in the bender with the end pointing toward you and the hook toward the end.',
        'Line the mark up with the ARROW on the bender.',
        'Bend to 90°. Check with a level: the end should measure the stub height to the back of the pipe.',
      ],
      warnings,
    };
  }

  if (i.type === 'back2back') {
    return {
      marks: [{ label: 'First 90', at: null, note: 'bend first (stub-up as usual)' }, { label: 'Second mark', at: i.length, note: 'to the back of the 2nd 90' }],
      facts: [{ label: 'Outside to outside', value: feetInch(i.length) }],
      steps: [
        'Bend the first 90 like a normal stub-up.',
        `From the BACK of the first 90, measure ${feetInch(i.length)} and mark.`,
        'Turn the bender around (hook away from the first 90).',
        'Line the mark up with the STAR / back-of-bend mark on the bender, not the arrow.',
        'Bend to 90° so both 90s point the same way. Check the outside-to-outside length.',
      ],
      warnings,
    };
  }

  if (i.type === 'offset') {
    const between = i.height * mult;
    const shrink = i.height * shrinkPer;
    const second = hasDist ? i.distance + shrink : null;
    const first = second !== null ? second - between : null;
    if (first !== null && first < 6) warnings.push('The first mark is very close to the end of the pipe: the bender may not grip it. Bend from the other end or use a longer stick.');
    if (i.height > 0 && i.height < 2 && i.angle >= 30) warnings.push('Small offset: 10° or 22.5° bends are easier and look better.');
    return {
      marks: [
        { label: 'Mark 1', at: first, note: hasDist ? 'from the end of the pipe' : 'any point' },
        { label: 'Mark 2', at: second, note: hasDist ? `Mark 1 + ${inch(between)}` : `${inch(between)} after Mark 1` },
      ],
      facts: [
        { label: 'Offset', value: inch(i.height) },
        { label: 'Angle', value: `${i.angle}° × 2` },
        { label: 'Between bends', value: inch(between) },
        { label: 'Shrink', value: inch(shrink) },
      ],
      steps: [
        hasDist
          ? `Mark 2 = distance to the obstacle ${feetInch(i.distance)} + shrink ${inch(shrink)} = ${feetInch(second!)} from the end.`
          : 'Make Mark 1 where the offset should start.',
        `Mark 1 is ${inch(between)} before Mark 2 (offset ${inch(i.height)} × ${mult}).`,
        `Bend ${i.angle}° at Mark 1 (arrow on the mark).`,
        `Turn the pipe 180° (use a level or a line on the pipe) and bend ${i.angle}° at Mark 2.`,
        `Check: the two straight parts should be parallel and ${inch(i.height)} apart.`,
      ],
      warnings,
    };
  }

  if (i.type === 'saddle3') {
    const out = i.height * 2.5;
    const shrink = i.height * (3 / 16);
    const center = hasDist ? i.distance + shrink : null;
    return {
      marks: [
        { label: 'Outer 1', at: center !== null ? center - out : null, note: `${inch(out)} before center` },
        { label: 'Center', at: center, note: hasDist ? 'from the end of the pipe' : 'center of the obstacle' },
        { label: 'Outer 2', at: center !== null ? center + out : null, note: `${inch(out)} after center` },
      ],
      facts: [
        { label: 'Saddle height', value: inch(i.height) },
        { label: 'Angles', value: '45° center · 22.5° each side' },
        { label: 'Outer marks', value: `${inch(out)} from center` },
        { label: 'Shrink', value: inch(shrink) },
      ],
      steps: [
        hasDist ? `Center mark = distance to the center of the obstacle ${feetInch(i.distance)} + shrink ${inch(shrink)} = ${feetInch(center!)}.` : 'Mark the center of where the saddle goes.',
        `Make the outer marks ${inch(out)} on each side of the center (height ${inch(i.height)} × 2.5).`,
        'Bend 45° at the center mark (use the notch / teardrop on the bender for the center).',
        'Turn the pipe 180° and bend 22.5° at each outer mark, so both ends come back in line.',
        `Check: the top of the saddle clears the obstacle by ${inch(i.height)}.`,
      ],
      warnings,
    };
  }

  // 4-point saddle = two offsets with the obstacle width between them
  const between = i.height * mult;
  const shrink = i.height * shrinkPer * 2;
  const m2 = hasDist ? i.distance + i.height * shrinkPer : null;
  const m1 = m2 !== null ? m2 - between : null;
  const m3 = m2 !== null ? m2 + i.width : null;
  const m4 = m3 !== null ? m3 + between : null;
  return {
    marks: [
      { label: 'Mark 1', at: m1, note: `${inch(between)} before Mark 2` },
      { label: 'Mark 2', at: m2, note: hasDist ? 'start of the obstacle' : 'start of the obstacle' },
      { label: 'Mark 3', at: m3, note: `Mark 2 + width ${inch(i.width)}` },
      { label: 'Mark 4', at: m4, note: `${inch(between)} after Mark 3` },
    ],
    facts: [
      { label: 'Saddle height', value: inch(i.height) },
      { label: 'Angle', value: `${i.angle}° × 4` },
      { label: 'Between bends', value: inch(between) },
      { label: 'Total shrink', value: inch(shrink) },
    ],
    steps: [
      hasDist ? `Mark 2 = distance to the start of the obstacle ${feetInch(i.distance)} + shrink of the first offset ${inch(i.height * shrinkPer)}.` : 'Mark 2 = where the obstacle starts.',
      `Mark 1 is ${inch(between)} before Mark 2. Mark 3 is the obstacle width ${inch(i.width)} after Mark 2. Mark 4 is ${inch(between)} after Mark 3.`,
      `Bend ${i.angle}° at Mark 1, turn 180°, bend ${i.angle}° at Mark 2 (first offset up).`,
      `Bend ${i.angle}° at Mark 3, turn 180°, bend ${i.angle}° at Mark 4 (second offset back down).`,
      'Keep all four bends in the same plane. Check the height over the obstacle.',
    ],
    warnings,
  };
}
