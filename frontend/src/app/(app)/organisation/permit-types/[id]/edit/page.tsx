"use client";

import { useParams } from "next/navigation";
import { PermitTypeEditor } from "@/components/organisation/permit-type-editor";

export default function EditPermitTypePage() {
  const params = useParams<{ id: string }>();
  return <PermitTypeEditor permitTypeId={params.id} />;
}
