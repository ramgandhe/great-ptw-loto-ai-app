"use client";

import { useParams } from "next/navigation";
import { PpeEditor } from "@/components/organisation/ppe-editor";

export default function EditPpePage() {
  const params = useParams<{ id: string }>();
  return <PpeEditor ppeId={params.id} />;
}
