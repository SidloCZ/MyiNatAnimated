import { describe, it, expect } from 'vitest';
import { translations, formatLocalizedDate } from './translations';

// Match emoji / pictographic / regional indicator / variation selector code points
const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;

describe('translations', () => {
  it('keeps identical key sets across cs and en locales', () => {
    const csKeys = Object.keys(translations.cs).sort();
    const enKeys = Object.keys(translations.en).sort();
    expect(csKeys).toEqual(enKeys);
  });

  it('has matching value types, non-empty strings/arrays, and zero emojis in both locales', () => {
    const keys = Object.keys(translations.cs) as (keyof typeof translations.cs)[];
    for (const key of keys) {
      const csVal = translations.cs[key];
      const enVal = translations.en[key];
      expect(typeof csVal).toBe(typeof enVal);

      if (typeof csVal === 'string' && typeof enVal === 'string') {
        expect(csVal.trim().length).toBeGreaterThan(0);
        expect(enVal.trim().length).toBeGreaterThan(0);
        expect(EMOJI_REGEX.test(csVal)).toBe(false);
        expect(EMOJI_REGEX.test(enVal)).toBe(false);
      } else if (Array.isArray(csVal) && Array.isArray(enVal)) {
        expect(csVal.length).toBe(enVal.length);
        expect(csVal.length).toBeGreaterThan(0);
        for (let i = 0; i < csVal.length; i++) {
          const csItem = String(csVal[i]);
          const enItem = String(enVal[i]);
          expect(csItem.trim().length).toBeGreaterThan(0);
          expect(enItem.trim().length).toBeGreaterThan(0);
          expect(EMOJI_REGEX.test(csItem)).toBe(false);
          expect(EMOJI_REGEX.test(enItem)).toBe(false);
        }
      } else if (typeof csVal === 'function' && typeof enVal === 'function') {
        const sampleCs = (csVal as (a: number | string, b?: number | string, c?: number) => string)(42, 100, 10);
        const sampleEn = (enVal as (a: number | string, b?: number | string, c?: number) => string)(42, 100, 10);
        expect(sampleCs.trim().length).toBeGreaterThan(0);
        expect(sampleEn.trim().length).toBeGreaterThan(0);
        expect(EMOJI_REGEX.test(sampleCs)).toBe(false);
        expect(EMOJI_REGEX.test(sampleEn)).toBe(false);
      }
    }
  });

  it('renames Pacing button and title to Settings / Nastavení', () => {
    expect(translations.en.pacingBtn).toBe('Settings');
    expect(translations.cs.pacingBtn).toBe('Nastavení');
    expect(translations.en.pacingTitle).toBe('Settings');
    expect(translations.cs.pacingTitle).toBe('Nastavení');
  });

  it('formats dates cleanly in cs and en locales', () => {
    expect(formatLocalizedDate('2024-05-15', 'cs')).toBe('15.\u00A05.\u00A02024');
    expect(formatLocalizedDate('2024-05-15', 'en')).toBe('15 May 2024');
    expect(formatLocalizedDate('', 'en')).toBe('');
  });
});
