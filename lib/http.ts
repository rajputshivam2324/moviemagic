// Shared HTTP + tiny utilities for ingest adapters.

export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url: string, tries = 3, extraHeaders: Record<string, string> = {}): Promise<string> {
  let lastErr = "";
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "user-agent": UA,
          "accept-language": "en-IN,en;q=0.9",
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          ...extraHeaders,
        },
        redirect: "follow",
      });
      if (res.ok) return await res.text();
      lastErr = `HTTP ${res.status}`;
    } catch (e) {
      lastErr = String(e);
    }
    await sleep(1200 * (i + 1));
  }
  throw new Error(`fetch failed (${lastErr}): ${url}`);
}

export async function fetchJson<T = unknown>(url: string, tries = 3): Promise<T> {
  const txt = await fetchText(url, tries, { accept: "application/json" });
  return JSON.parse(txt) as T;
}

export async function dump(name: string, content: string): Promise<string> {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const dir = "/tmp/opencode/raw";
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${name}-${Date.now()}.html`;
  writeFileSync(file, content);
  return file;
}
