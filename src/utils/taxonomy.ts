const ITALIC_TAXON_RANKS = new Set([
  'species',
  'genus',
  'subgenus',
  'complex',
  'subspecies',
  'variety',
  'form',
]);

/**
 * Returns true if the given iNaturalist taxon rank should be formatted in italics
 * according to biological nomenclature rules (genus, species, infraspecific ranks).
 * Higher taxa (tribe, subfamily, family, order, etc.) return false.
 */
export function isItalicTaxonRank(rank?: string): boolean {
  if (!rank) return true;
  return ITALIC_TAXON_RANKS.has(rank.toLowerCase());
}
