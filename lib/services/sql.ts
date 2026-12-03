// SQL Server text literals for values that are built into query text. The reporting queries take no parameters, so
// the callers must keep these values to known shapes first: shop codes from lib/shops.ts, dates checked with a
// YYYY-MM-DD pattern. sqlText is the backstop for any other text (a design number, a name from a sheet) so one
// apostrophe cannot end the literal early.

/** A quoted SQL Server string literal, with embedded apostrophes doubled. */
export function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}
