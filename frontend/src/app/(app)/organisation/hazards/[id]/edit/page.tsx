"use client";

import { useParams } from "next/navigation";
import { HazardEditor } from "@/components/organisation/hazard-editor";

export default function EditHazardPage() {
  const params = useParams<{ id: string }>();
  return <HazardEditor hazardId={params.id} />;
}
