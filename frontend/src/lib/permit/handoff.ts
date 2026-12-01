export const DRAFT_HOLDERS = ["receiver", "operator", "safety_officer", "ready_for_review"] as const;
export type DraftHolder = (typeof DRAFT_HOLDERS)[number];

export function parseDraftHolder(value: string | null | undefined): DraftHolder {
  if (value && (DRAFT_HOLDERS as readonly string[]).includes(value)) {
    return value as DraftHolder;
  }
  return "receiver";
}

export function nextHandoffTarget(holder: DraftHolder, hasSafetyOfficer: boolean): DraftHolder | null {
  if (holder === "receiver") return "operator";
  if (holder === "operator") return hasSafetyOfficer ? "safety_officer" : "ready_for_review";
  if (holder === "safety_officer") return "ready_for_review";
  return null;
}

export function returnHandoffTarget(holder: DraftHolder, hasSafetyOfficer: boolean): DraftHolder | null {
  if (holder === "operator") return "receiver";
  if (holder === "safety_officer") return "operator";
  if (holder === "ready_for_review") return hasSafetyOfficer ? "safety_officer" : "operator";
  return null;
}

export function holderStageLabel(holder: DraftHolder): string {
  switch (holder) {
    case "receiver":
      return "permit receiver";
    case "operator":
      return "permit operator";
    case "safety_officer":
      return "safety officer";
    case "ready_for_review":
      return "permit receiver (review)";
  }
}

export function holderNextWork(holder: DraftHolder): string {
  switch (holder) {
    case "receiver":
      return "Work, Place and schedule";
    case "operator":
      return "Site safety and Crew";
    case "safety_officer":
      return "Safety Approval";
    case "ready_for_review":
      return "Review and submit";
  }
}

export function handoffButtonLabel(to: DraftHolder): string {
  if (to === "operator") return "Hand over to operator";
  if (to === "safety_officer") return "Hand over to safety officer";
  return "Ready for review";
}

export function returnButtonLabel(to: DraftHolder): string {
  if (to === "receiver") return "Return to receiver";
  if (to === "operator") return "Return to operator";
  return "Return to safety officer";
}

export function handoffSectionFor(holder: DraftHolder): "place" | "crew" | "safety" | null {
  if (holder === "receiver") return "place";
  if (holder === "operator") return "crew";
  if (holder === "safety_officer") return "safety";
  return null;
}

export function returnSectionFor(holder: DraftHolder): "site" | "safety" | "review" | null {
  if (holder === "operator") return "site";
  if (holder === "safety_officer") return "safety";
  if (holder === "ready_for_review") return "review";
  return null;
}

export function stepsEditableForHolder(holder: DraftHolder): number[] {
  switch (holder) {
    case "receiver":
      return [0, 1];
    case "operator":
      return [2, 3];
    case "safety_officer":
      return [5];
    case "ready_for_review":
      return [6];
  }
}

export type DraftPeople = {
  receiverId: string | null;
  operatorId: string | null;
  safetyOfficerId: string | null;
  hasSafetyOfficer: boolean;
};

export function stageOrder(people: DraftPeople): DraftHolder[] {
  return DRAFT_HOLDERS.filter((stage) => stage !== "safety_officer" || people.hasSafetyOfficer);
}

export function personForHolder(holder: DraftHolder, people: DraftPeople): string | null {
  if (holder === "receiver" || holder === "ready_for_review") {
    return people.receiverId;
  }
  if (holder === "operator") {
    return people.operatorId;
  }
  return people.safetyOfficerId;
}

/** Stages this holder can fill because they are the same person, with no one else in between. */
export function stagesHeldBySamePerson(holder: DraftHolder, people: DraftPeople): DraftHolder[] {
  const order = stageOrder(people);
  const person = personForHolder(holder, people);
  const index = order.indexOf(holder);
  if (!person || index < 0) {
    return [holder];
  }
  const covered: DraftHolder[] = [holder];
  for (let i = index - 1; i >= 0; i -= 1) {
    if (personForHolder(order[i], people) !== person) {
      break;
    }
    covered.push(order[i]);
  }
  for (let i = index + 1; i < order.length; i += 1) {
    if (personForHolder(order[i], people) !== person) {
      break;
    }
    covered.push(order[i]);
  }
  return covered;
}

export function nextDistinctHandoff(holder: DraftHolder, people: DraftPeople): DraftHolder | null {
  const order = stageOrder(people);
  const covered = stagesHeldBySamePerson(holder, people);
  const lastIndex = Math.max(...covered.map((stage) => order.indexOf(stage)));
  return order[lastIndex + 1] ?? null;
}

export function returnDistinctHandoff(holder: DraftHolder, people: DraftPeople): DraftHolder | null {
  const order = stageOrder(people);
  const covered = stagesHeldBySamePerson(holder, people);
  const firstIndex = Math.min(...covered.map((stage) => order.indexOf(stage)));
  return firstIndex > 0 ? order[firstIndex - 1] : null;
}
