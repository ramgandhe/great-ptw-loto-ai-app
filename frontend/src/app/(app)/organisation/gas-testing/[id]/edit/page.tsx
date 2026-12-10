"use client";

import { useParams } from "next/navigation";
import { GasEditor } from "@/components/organisation/gas-editor";

export default function EditGasTestPage() {
  const params = useParams<{ id: string }>();
  return <GasEditor gasId={params.id} />;
}
