"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { PermitTemplateEditor } from "@/components/organisation/permit-template-editor";

export default function EditPermitTemplatePage() {
  const params = useParams<{ id: string }>();
  return (
    <Suspense fallback={<p className="p-8 text-sm text-muted-foreground">Loading…</p>}>
      <PermitTemplateEditor templateId={params.id} />
    </Suspense>
  );
}
