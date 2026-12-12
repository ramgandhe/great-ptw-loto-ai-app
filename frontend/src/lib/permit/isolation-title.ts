/** Default isolation name for a new certificate created from a permit draft. */
export function defaultIsolationTitle(input: {
  permitTitle?: string | null;
  procedureCode?: string | null;
  procedureTitle?: string | null;
}): string {
  const permit = input.permitTitle?.trim() || "Untitled permit";
  const code = input.procedureCode?.trim() || "";
  const title = input.procedureTitle?.trim() || "";
  const procedure = [code, title].filter(Boolean).join(" - ");
  const combined = procedure ? `${permit} - ${procedure}` : permit;
  return combined.length <= 255 ? combined : combined.slice(0, 255).trimEnd();
}

/** Still the generated name, including one made before the permit had a title or while the title was only partly typed. */
export function isGeneratedIsolationTitle(
  current: string,
  input: {
    previous?: string | null;
    permitTitle?: string | null;
    procedureCode?: string | null;
    procedureTitle?: string | null;
  },
): boolean {
  const trimmed = current.trim();
  if (!trimmed) return true;
  if (input.previous && trimmed === input.previous.trim()) return true;
  const code = input.procedureCode?.trim() || "";
  const procedureTitle = input.procedureTitle?.trim() || "";
  if (trimmed === defaultIsolationTitle({ permitTitle: "", procedureCode: code, procedureTitle })) return true;
  const permit = input.permitTitle?.trim() || "";
  if (!permit) return false;
  const procedure = [code, procedureTitle].filter(Boolean).join(" - ");
  if (!procedure) return permit.startsWith(trimmed);
  const suffix = ` - ${procedure}`;
  if (!trimmed.endsWith(suffix)) return false;
  return permit.startsWith(trimmed.slice(0, trimmed.length - suffix.length));
}
