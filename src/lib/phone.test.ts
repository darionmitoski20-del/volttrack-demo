import { describe, expect, it } from 'vitest';
import { usPhone } from './phone';

describe('usPhone', () => {
  it('reads the usual ways to write a number', () => {
    for (const v of ['2018675309', '201-867-5309', '(201) 867-5309', '201.867.5309', '+1 201 867 5309', '1-201-867-5309']) expect(usPhone(v), v).toBe('(201) 867-5309');
  });
  it('refuses numbers nobody can call', () => {
    for (const v of ['', '867-5309', '201867530', '20186753099', '1018675309', '2011675309', 'call me']) expect(usPhone(v), v).toBeNull();
  });
});
