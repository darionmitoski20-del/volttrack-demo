import { describe, expect, it } from 'vitest';
import { readFrom } from './from';

describe('where a visitor came from', () => {
  it('believes the link first, then the click id, then the page before', () => {
    expect(readFrom('?from=facebook&ad=payroll%20video', 'https://volttracking.app/')).toEqual({ from: 'facebook', ad: 'payroll video' });
    expect(readFrom('?utm_source=fb&utm_campaign=Winter!', '')).toEqual({ from: 'facebook', ad: 'winter' });
    expect(readFrom('?utm_source=google&utm_medium=cpc', '').from).toBe('google-ads');
    expect(readFrom('?gclid=abc', 'https://www.google.com/').from).toBe('google-ads');
    expect(readFrom('?fbclid=abc', 'https://l.instagram.com/').from).toBe('instagram');
    expect(readFrom('?fbclid=abc', '').from).toBe('facebook');
    expect(readFrom('', 'https://www.google.co.uk/').from).toBe('google');
    expect(readFrom('', 'https://www.electriciantalk.com/x').from).toBe('electriciantalk.com');
  });
  it('is direct when he typed the address or came from our own pages', () => {
    expect(readFrom('', '')).toEqual({ from: 'direct', ad: null });
    expect(readFrom('', 'https://volttracking.app/').from).toBe('direct');
  });
});
