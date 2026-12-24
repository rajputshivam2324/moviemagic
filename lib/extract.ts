// Extract embedded JSON from HTML pages. Sites keep changing the wrapper,
// so we try several known shapes and walk whatever we find generically.

export function extractJsonBlobs(html: string): { source: string; data: any }[] {
  const out: { source: string; data: any }[] = [];
  const push = (source: string, raw: string | undefined) => {
    if (!raw) return;
    try {
      out.push({ source, data: JSON.parse(raw) });
    } catch {
      /* ignore malformed */
    }
  };
  // Next.js
  let m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  push("__NEXT_DATA__", m?.[1]);
  // JSON-LD blocks (can be multiple)
  const ld = html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g);
  for (const block of ld) push("ld+json", block[1]);
  // Common global state variables
  for (const [name, re] of [
    ["window.__INITIAL_STATE__", /window\.__INITIAL_STATE__\s*=\s*({[\s\S]*?});?\s*(?:<\/script>|window\.)/],
    ["window.BMS", /window\.BMS\s*=\s*({[\s\S]*?});?\s*(?:<\/script>|window\.)/],
    ["window.__APP_STATE__", /window\.__APP_STATE__\s*=\s*({[\s\S]*?});?\s*(?:<\/script>|window\.)/],
  ] as const) {
    m = html.match(re);
    push(name, m?.[1]);
  }
  return out;
}

// Walk any JSON structure and return values whose KEY matches regex,
// plus their parent objects (handy when the value is inside an array item).
export function deepFind(data: any, keyRegex: RegExp, maxResults = 200): { path: string; key: string; value: any; parent: any }[] {
  const results: { path: string; key: string; value: any; parent: any }[] = [];
  const walk = (node: any, path: string, parent: any, depth: number) => {
    if (node == null || typeof node !== "object" || depth > 12 || results.length >= maxResults) return;
    for (const [k, v] of Object.entries(node)) {
      if (keyRegex.test(k)) results.push({ path: path + "." + k, key: k, value: v, parent: node });
      walk(v, path + "." + k, node, depth + 1);
    }
  };
  walk(data, "$", null, 0);
  return results;
}

// Find arrays that look like entity lists: items with the wanted subkeys.
export function findArraysLike(data: any, itemKeyRegex: RegExp): any[] {
  const hits = deepFind(data, itemKeyRegex, 1);
  if (!hits.length) return [];
  const arr = hits[0].value;
  return Array.isArray(arr) ? arr : [];
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
