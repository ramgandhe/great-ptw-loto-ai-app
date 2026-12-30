/** Parent map: location id → parent id, or null at the top of a site. */

export function createsCycle(
  locationId: string,
  newParentId: string | null,
  parentOf: ReadonlyMap<string, string | null>,
): boolean {
  if (!newParentId) {
    return false;
  }
  if (newParentId === locationId) {
    return true;
  }
  const seen = new Set<string>();
  let current: string | null = newParentId;
  while (current) {
    if (current === locationId || seen.has(current)) {
      return true;
    }
    seen.add(current);
    current = parentOf.get(current) ?? null;
  }
  return false;
}

export function descendantIds(
  rootId: string,
  parentOf: ReadonlyMap<string, string | null>,
): string[] {
  const children = new Map<string, string[]>();
  for (const [id, parentId] of parentOf) {
    if (!parentId) continue;
    const list = children.get(parentId) ?? [];
    list.push(id);
    children.set(parentId, list);
  }
  const out: string[] = [];
  const stack = [...(children.get(rootId) ?? [])];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

export interface ResolvedApprovers {
  userIds: string[];
  /** Ancestor that owns the list. Null when this location has its own approvers. */
  inheritedFrom: string | null;
}

/** First location from `startId` upward that has its own approver list. */
export function resolveApprovers(
  startId: string,
  parentOf: ReadonlyMap<string, string | null>,
  approversOf: ReadonlyMap<string, readonly string[]>,
): ResolvedApprovers {
  const seen = new Set<string>();
  let current: string | null = startId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const own = approversOf.get(current) ?? [];
    if (own.length > 0) {
      return {
        userIds: [...own],
        inheritedFrom: current === startId ? null : current,
      };
    }
    current = parentOf.get(current) ?? null;
  }
  return { userIds: [], inheritedFrom: null };
}

/**
 * An approver with no assignment sees every location.
 * An assigned approver sees locations that resolve to them, and locations
 * with nobody assigned (any approver may take those).
 */
export function approverLocationScope(
  userId: string,
  parentOf: ReadonlyMap<string, string | null>,
  approversOf: ReadonlyMap<string, readonly string[]>,
): { allLocations: boolean; locationIds: string[] } {
  let assigned = false;
  for (const ids of approversOf.values()) {
    if (ids.includes(userId)) {
      assigned = true;
      break;
    }
  }
  if (!assigned) {
    return { allLocations: true, locationIds: [] };
  }
  const locationIds: string[] = [];
  for (const id of parentOf.keys()) {
    const resolved = resolveApprovers(id, parentOf, approversOf);
    if (resolved.userIds.length === 0 || resolved.userIds.includes(userId)) {
      locationIds.push(id);
    }
  }
  return { allLocations: false, locationIds };
}

/**
 * Assigned locations plus every location under them.
 * No assignments means no areas (owner/admin skip this and see every location).
 */
export function locationScope(
  assignedIds: readonly string[],
  parentOf: ReadonlyMap<string, string | null>,
): { allLocations: boolean; locationIds: string[] } {
  if (assignedIds.length === 0) {
    return { allLocations: false, locationIds: [] };
  }
  const ids = new Set<string>();
  for (const id of assignedIds) {
    ids.add(id);
    for (const child of descendantIds(id, parentOf)) {
      ids.add(child);
    }
  }
  return { allLocations: false, locationIds: [...ids] };
}

export const GENERATED_CODE_MAX = 24;

/** Keep a generated code within `max`, cutting at the last hyphen when one sits inside the window. */
export function fitGeneratedCode(slug: string, max = GENERATED_CODE_MAX): string {
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max);
  const hyphen = cut.lastIndexOf('-');
  const fitted = hyphen > 0 ? cut.slice(0, hyphen) : cut;
  return fitted.replace(/-+$/g, '') || cut.replace(/-+$/g, '') || slug.slice(0, max);
}

function slugFromName(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** Code derived from a location name: uppercase, hyphenated, unique-ready. */
export function locationCodeFromName(name: string): string {
  const slug = slugFromName(name);
  if (!slug || !/^[\p{L}\p{N}]/u.test(slug)) {
    return 'LOC';
  }
  return fitGeneratedCode(slug);
}

/** Next unused code in a site. `taken` is compared case-insensitively. */
export function nextUniqueCode(base: string, taken: ReadonlySet<string>): string {
  const used = new Set([...taken].map((code) => code.toLowerCase()));
  const seed = locationCodeFromName(base);
  if (!used.has(seed.toLowerCase())) {
    return seed;
  }
  const raw = slugFromName(base) || seed;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const stem = fitGeneratedCode(raw, Math.max(1, GENERATED_CODE_MAX - suffix.length));
    const candidate = `${stem}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  const stamp = Date.now().toString(36);
  return `${fitGeneratedCode(raw, Math.max(1, GENERATED_CODE_MAX - stamp.length - 1))}-${stamp}`;
}

/**
 * Stored code for a name. A blank code, or one that still matches the name, takes the next free
 * value. A code the person typed is kept, or reported as a clash.
 */
export function codeForName(
  name: string,
  requested: string | undefined,
  taken: ReadonlySet<string>,
): { code: string } | { clash: string } {
  const trimmed = requested?.trim() ?? '';
  const fromName = locationCodeFromName(name);
  const generating = !trimmed || trimmed.toUpperCase() === fromName;
  if (!generating) {
    const used = [...taken].some((code) => code.toLowerCase() === trimmed.toLowerCase());
    if (used) return { clash: trimmed };
    return { code: trimmed };
  }
  return { code: nextUniqueCode(name, taken) };
}

export function placePath(
  locationId: string,
  siteName: string,
  nameOf: ReadonlyMap<string, string>,
  parentOf: ReadonlyMap<string, string | null>,
): string {
  const names: string[] = [];
  const seen = new Set<string>();
  let current: string | null = locationId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const name = nameOf.get(current);
    if (name) names.push(name);
    current = parentOf.get(current) ?? null;
  }
  return [siteName, ...names.reverse()].join(' › ');
}
