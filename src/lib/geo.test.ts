import { describe, it, expect } from 'vitest';
import { fmtDist } from './geo';

describe('fmtDist (metres in, US units out)', () => {
  it('shows feet when it is close', () => {
    expect(fmtDist(0)).toBe('0 ft');
    expect(fmtDist(50)).toBe('160 ft');
    expect(fmtDist(300)).toBe('980 ft');
  });
  it('shows miles from 1,000 ft', () => {
    expect(fmtDist(304)).toBe('0.2 mi');
    expect(fmtDist(305)).toBe('0.2 mi');
    expect(fmtDist(1400)).toBe('0.9 mi');
    expect(fmtDist(16093)).toBe('10.0 mi');
  });
  it('is empty without a distance', () => {
    expect(fmtDist(null)).toBe('');
    expect(fmtDist(undefined)).toBe('');
  });
});
