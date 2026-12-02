import { describe, it, expect } from 'vitest';
import { isItalicTaxonRank } from './taxonomy';

describe('isItalicTaxonRank', () => {
  it('returns true for genus, species, and infraspecific ranks', () => {
    expect(isItalicTaxonRank('species')).toBe(true);
    expect(isItalicTaxonRank('Species')).toBe(true);
    expect(isItalicTaxonRank('genus')).toBe(true);
    expect(isItalicTaxonRank('subgenus')).toBe(true);
    expect(isItalicTaxonRank('complex')).toBe(true);
    expect(isItalicTaxonRank('subspecies')).toBe(true);
    expect(isItalicTaxonRank('variety')).toBe(true);
    expect(isItalicTaxonRank('form')).toBe(true);
  });

  it('defaults to true when rank is undefined', () => {
    expect(isItalicTaxonRank(undefined)).toBe(true);
  });

  it('returns false for higher taxa above genus', () => {
    expect(isItalicTaxonRank('tribe')).toBe(false);
    expect(isItalicTaxonRank('subfamily')).toBe(false);
    expect(isItalicTaxonRank('family')).toBe(false);
    expect(isItalicTaxonRank('order')).toBe(false);
    expect(isItalicTaxonRank('class')).toBe(false);
    expect(isItalicTaxonRank('phylum')).toBe(false);
    expect(isItalicTaxonRank('kingdom')).toBe(false);
  });
});
