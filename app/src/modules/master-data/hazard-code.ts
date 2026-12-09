/** Stored hazard code derived from a name. People never type this. */
export function hazardCodeFromName(name: string): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!slug || !/^[\p{L}\p{N}]/u.test(slug)) return 'HAZARD';
  return slug;
}

/** Next unused code. `taken` is compared case-insensitively. */
export function nextHazardCode(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((code) => code.toLowerCase()));
  const base = hazardCodeFromName(name);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${base.slice(0, 52)}-${Date.now().toString(36)}`.slice(0, 64);
}
