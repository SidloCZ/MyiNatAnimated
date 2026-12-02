import { describe, it, expect } from 'vitest';
import { translations, formatLocalizedDate } from './translations';

describe('translations', () => {
  it('keeps identical key sets across cs and en locales', () => {
    const csKeys = Object.keys(translations.cs).sort();
    const enKeys = Object.keys(translations.en).sort();
    expect(csKeys).toEqual(enKeys);
  });

  it('has matching value types and non-empty strings/arrays in both locales', () => {
    const keys = Object.keys(translations.cs) as (keyof typeof translations.cs)[];
    for (const key of keys) {
      const csVal = translations.cs[key];
      const enVal = translations.en[key];
      expect(typeof csVal).toBe(typeof enVal);

      if (typeof csVal === 'string' && typeof enVal === 'string') {
        expect(csVal.trim().length).toBeGreaterThan(0);
        expect(enVal.trim().length).toBeGreaterThan(0);
      } else if (Array.isArray(csVal) && Array.isArray(enVal)) {
        expect(csVal.length).toBe(enVal.length);
        expect(csVal.length).toBeGreaterThan(0);
        for (let i = 0; i < csVal.length; i++) {
          expect(String(csVal[i]).trim().length).toBeGreaterThan(0);
          expect(String(enVal[i]).trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('formats dates cleanly in cs and en locales', () => {
    expect(formatLocalizedDate('2024-05-15', 'cs')).toBe('15.\u00A05.\u00A02024');
    expect(formatLocalizedDate('2024-05-15', 'en')).toBe('15 May 2024');
    expect(formatLocalizedDate('', 'en')).toBe('');
  });
});
