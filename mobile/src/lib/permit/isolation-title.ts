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
