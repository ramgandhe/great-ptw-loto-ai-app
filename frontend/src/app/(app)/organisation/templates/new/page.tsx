"use client";

import { Suspense } from "react";
import { PermitTemplateEditor } from "@/components/organisation/permit-template-editor";

export default function NewPermitTemplatePage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted-foreground">Loading…</p>}>
      <PermitTemplateEditor />
    </Suspense>
  );
}
