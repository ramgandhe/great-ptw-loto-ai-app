/** Short uppercase code/tag from a display name for new work locations and assets. */
export function generatePlaceCode(name: string, fallback = "PLACE"): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return cleaned || fallback;
}

export const DEFAULT_WORK_LOCATION_NAME = "Default work location";
export const DEFAULT_WORK_LOCATION_CODE = "DEFAULT";
