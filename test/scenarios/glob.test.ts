import { describe, expect, it } from 'vitest';
import { globToRegExp, matchesAnyGlob } from '../../src/scenarios/glob.js';

describe('glob matching', () => {
  it('matches exact ids', () => {
    expect(matchesAnyGlob('button--primary', ['button--primary'])).toBe(true);
    expect(matchesAnyGlob('button--primary', ['button--secondary'])).toBe(false);
  });

  it('supports * and ?', () => {
    expect(matchesAnyGlob('button--primary', ['button--*'])).toBe(true);
    expect(matchesAnyGlob('button--primary', ['*--primary'])).toBe(true);
    expect(matchesAnyGlob('button--primary', ['*'])).toBe(true);
    expect(matchesAnyGlob('tile--a', ['tile--?'])).toBe(true);
    expect(matchesAnyGlob('tile--ab', ['tile--?'])).toBe(false);
  });

  it('must match the whole id', () => {
    expect(matchesAnyGlob('big-button--primary', ['button--*'])).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(matchesAnyGlob('button--primary', ['Button--*'])).toBe(true);
  });

  it('treats regular expression characters literally', () => {
    expect(matchesAnyGlob('tile-v1.2', ['tile-v1.2'])).toBe(true);
    expect(matchesAnyGlob('tile-v1x2', ['tile-v1.2'])).toBe(false);
    expect(globToRegExp('a+b').test('a+b')).toBe(true);
    expect(globToRegExp('a+b').test('aab')).toBe(false);
    expect(matchesAnyGlob('a@g100', ['a@g100'])).toBe(true);
  });

  it('matches nothing for an empty pattern list', () => {
    expect(matchesAnyGlob('anything', [])).toBe(false);
  });
});
