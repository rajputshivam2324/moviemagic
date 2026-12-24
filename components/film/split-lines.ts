/** Group a title's words into poster lines, shortest longest-line first. */
export function splitLines(title: string): string[] {
  const words = title.trim().split(/\s+/);
  const total = words.join(" ").length;
  const count = total <= 9 ? 1 : total <= 24 ? 2 : 3;
  if (words.length <= count) return words;
  let best: string[] = [title];
  let bestLen = Infinity;
  const walk = (start: number, left: number, acc: string[]) => {
    if (left === 1) {
      const lines = [...acc, words.slice(start).join(" ")];
      const len = Math.max(...lines.map((l) => l.length));
      if (len < bestLen) [best, bestLen] = [lines, len];
      return;
    }
    for (let end = start + 1; end <= words.length - left + 1; end++) walk(end, left - 1, [...acc, words.slice(start, end).join(" ")]);
  };
  walk(0, count, []);
  return best;
}
