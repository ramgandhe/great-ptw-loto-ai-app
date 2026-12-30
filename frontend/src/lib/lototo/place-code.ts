const GENERATED_CODE_MAX = 24;

/** Keep a generated code within `max`, cutting at the last hyphen when one sits inside the window. */
export function fitGeneratedCode(slug: string, max = GENERATED_CODE_MAX): string {
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max);
  const hyphen = cut.lastIndexOf("-");
  const fitted = hyphen > 0 ? cut.slice(0, hyphen) : cut;
  return fitted.replace(/-+$/g, "") || cut.replace(/-+$/g, "") || slug.slice(0, max);
}

/** Short uppercase code from a display name for new work locations and assets. */
export function generatePlaceCode(name: string, fallback = "PLACE"): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return fallback;
  return fitGeneratedCode(cleaned);
}

export const DEFAULT_WORK_LOCATION_NAME = "Default work location";
export const DEFAULT_WORK_LOCATION_CODE = "DEFAULT";
