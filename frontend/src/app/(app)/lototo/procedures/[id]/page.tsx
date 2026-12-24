"use client";

import { Suspense, use } from "react";
import { LototoProcedureEditor } from "@/components/lototo/procedure-editor";

export default function LototoProcedurePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<main className="p-8 text-sm text-muted-foreground">Loading…</main>}>
      <LototoProcedureEditor procedureId={id} />
    </Suspense>
  );
}
