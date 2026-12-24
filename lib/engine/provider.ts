// One place that decides whether two spellings mean the same bank or card.
// "AXIS|*", "Axis|MyZone", "Axis Bank" and "AXIS_BANK" are all Axis.

const BANK_ALIAS: Record<string, string> = {
  KOTAKMAHINDRA: "KOTAK",
  SBICARD: "SBI",
  SBICARDS: "SBI",
  STANCHART: "STANDARDCHARTERED",
  IDFCFIRST: "IDFC",
  BOB: "BOBCARD",
  BANKOFBARODA: "BOBCARD",
};

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9+]+/g, "");

export function bankKey(bank: string): string {
  const words = bank.toUpperCase().replace(/[_.\-]+/g, " ").trim().replace(/\s+BANK$/, "");
  const k = squash(words);
  return BANK_ALIAS[k] ?? k;
}

/** Comparable form of a provider label: "KOTAK MAHINDRA BANK|*" → "KOTAK|*". */
export function providerKey(provider: string): string {
  const i = provider.indexOf("|");
  if (i < 0) return provider.toUpperCase();
  const product = provider.slice(i + 1);
  return `${bankKey(provider.slice(0, i))}|${product === "*" ? "*" : squash(product)}`;
}

/** Does holding `held` qualify for an offer from `offered`? "X|*" offers take
 *  any X card; a named-card offer needs that card. Holding "any X card" never
 *  proves you hold a particular one. */
export function providerMatches(offered: string, held: string): boolean {
  const o = providerKey(offered);
  const h = providerKey(held);
  return o.endsWith("|*") ? h.startsWith(o.slice(0, -1)) : o === h;
}
