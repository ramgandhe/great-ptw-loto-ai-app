"use client";

import { useParams } from "next/navigation";
import { PermitTemplateEditor } from "@/components/organisation/permit-template-editor";

export default function EditPermitTemplatePage() {
  const params = useParams<{ id: string }>();
  return <PermitTemplateEditor templateId={params.id} />;
}
