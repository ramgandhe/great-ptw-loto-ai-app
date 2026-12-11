/**
 * Answers already stored on a permit. New permits no longer collect these forms.
 */
export type TemplateFieldType = "check" | "text" | "textarea" | "number" | "date" | "time" | "select" | "multiselect" | "signature";
export type TemplateRequiredStage = "submit" | "approval" | "closure";
export type TemplatePrefillSource =
  | "work-location"
  | "department"
  | "location"
  | "equipment"
  | "job-description"
  | "valid-from"
  | "valid-to"
  | "crew-names"
  | "crew-count";

export type TemplateField = {
  id: string;
  label: string;
  type: TemplateFieldType;
  required?: boolean;
  help?: string;
  unit?: string;
  options?: string[];
  prefill?: TemplatePrefillSource;
  requiredAt?: TemplateRequiredStage;
};
export type TemplateSection = { id: string; title: string; fields: TemplateField[] };
export type TemplateConfig = { kind: "permit" | "check-sheet"; reference?: string; declaration?: string; sections: TemplateSection[] };

export type SignatureAnswer = { name: string; date?: string; time?: string };
export type FormAnswer = string | number | string[] | SignatureAnswer;
export type FormAnswers = Record<string, FormAnswer>;
export type StoredFormResponse = { templateId: string; name: string; config: TemplateConfig; answers: FormAnswers };
export type StageAnswersPayload = { expectedRevision: number; formResponses: { templateId: string; answers: FormAnswers }[] };
