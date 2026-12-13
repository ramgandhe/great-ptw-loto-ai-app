import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { isTenantPrivileged } from '../../common/constants/tenant-roles';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
  PERMIT_CREATE_ROLES,
  PERMIT_EXECUTOR_DRAFT_ROLES,
  PERMIT_SUBMIT_ROLES,
} from './permit.constants';
import type { PermitDetail } from './permit.service';
import type { UpdatePermitDto } from './dto/update-permit.dto';
import { isAssignedSafetyOfficer } from './permit-access';
import {
  parseDraftHolder,
  personForHolder,
  stagesHeldBySamePerson,
  stepsEditableForHolder,
  type DraftHolder,
  type DraftPeople,
} from './permit-draft-handoff';

export const ISSUER_ONLY_FIELDS = [
  'permitTypeId',
  'title',
  'workScope',
  'emergencyPhone',
  'emergencyContactName',
  'plantId',
  'departmentId',
  'locationId',
  'siteId',
  'workLocationId',
  'exactSpot',
  'plannedStartAt',
  'plannedEndAt',
  'isMultiDay',
  'viewers',
  'receiverSiteVisited',
  'permitTemplateId',
] as const satisfies readonly (keyof UpdatePermitDto)[];

export const EXECUTOR_FIELDS = [
  'workstationId',
  'machineryId',
  'assetIds',
  'hazards',
  'ppe',
  'lototoRequired',
  'lototo',
  'gasTestingRequired',
  'gasTesting',
  'siteNotes',
  'executors',
  'recordedCrew',
  'safetyOfficers',
  'currentStep',
  'formSnapshot',
  'formResponses',
  'executorSiteVisited',
] as const satisfies readonly (keyof UpdatePermitDto)[];

export const SAFETY_APPROVAL_FIELDS = [
  'safetyApprovalComment',
  'safetyApprovalSignedName',
  'safetyOfficerSiteVisited',
] as const satisfies readonly (keyof UpdatePermitDto)[];

function hasAnyRole(user: AuthenticatedUser, roles: readonly string[]): boolean {
  return roles.some((role) => user.roles.includes(role));
}

export function assertPermitCreateAllowed(user: AuthenticatedUser): void {
  if (!hasAnyRole(user, PERMIT_CREATE_ROLES)) {
    throw new ForbiddenException('Only job issuers can create permits');
  }
}

export function assertPermitSubmitAllowed(user: AuthenticatedUser): void {
  if (!hasAnyRole(user, PERMIT_SUBMIT_ROLES)) {
    throw new ForbiddenException('Only job issuers can submit permits for approval');
  }
}

export function isAssignedExecutor(detail: PermitDetail, userId: string): boolean {
  return detail.executors.some((executor) => executor.workforceUserId === userId);
}

/** Same person cannot be operator and approver on one permit. Receiver may also be executor. */
export function assertPermitSegregationOfDuties(params: {
  receiverIds: Array<string | null | undefined>;
  executorIds: Array<string | null | undefined>;
  approverIds?: Array<string | null | undefined>;
}): void {
  const executors = new Set(params.executorIds.filter((id): id is string => Boolean(id)));
  const approvers = new Set((params.approverIds ?? []).filter((id): id is string => Boolean(id)));

  for (const id of executors) {
    if (approvers.has(id)) {
      throw new BadRequestException(
        'A permit operator cannot also approve the same permit',
      );
    }
  }
}

const LOTOTO_ATTACH_FIELDS = ['lototoRequired', 'lototo'] as const;

/** Copied from a template. Kept on the receiver's first save, including when someone else is the operator. */
const TEMPLATE_COPY_FIELDS = [
  'permitTemplateId',
  'assetIds',
  'hazards',
  'ppe',
  'lototoRequired',
  'lototo',
  'gasTestingRequired',
  'gasTesting',
  'safetyOfficers',
  'recordedCrew',
] as const;

function isPrivilegedPermitEditor(user: AuthenticatedUser): boolean {
  return isTenantPrivileged(user.roles) || user.roles.includes('platform-admin');
}

function stripLototoAttach(dto: UpdatePermitDto): UpdatePermitDto {
  const next = { ...dto };
  for (const field of LOTOTO_ATTACH_FIELDS) {
    delete next[field];
  }
  return next;
}

export function sanitizeCreatePermitDto<T extends { lototoRequired?: boolean; lototo?: unknown }>(
  user: AuthenticatedUser,
  dto: T,
): T {
  if (isPrivilegedPermitEditor(user)) {
    return dto;
  }
  if ('permitTemplateId' in dto && dto.permitTemplateId) {
    return dto;
  }
  return { ...dto, lototoRequired: false, lototo: undefined };
}

function pickFields(dto: UpdatePermitDto, allowed: ReadonlySet<string>): UpdatePermitDto {
  const sanitized: UpdatePermitDto = {};
  for (const [key, value] of Object.entries(dto)) {
    if (allowed.has(key) && value !== undefined) {
      (sanitized as Record<string, unknown>)[key] = value;
    }
  }
  return sanitized;
}

const RECEIVER_STAGE_FIELDS = [
  ...ISSUER_ONLY_FIELDS,
  'executors',
  'currentStep',
  'formSnapshot',
] as const satisfies readonly (keyof UpdatePermitDto)[];

/**
 * People used for same-person stage coverage.
 * When a draft update includes executors / safety officers, use those so the first
 * save that assigns self as operator can also persist Site Safety in the same request.
 */
export function draftPeople(
  detail: PermitDetail,
  dto?: Pick<UpdatePermitDto, 'executors' | 'safetyOfficers'>,
): DraftPeople {
  const executorRows =
    dto?.executors !== undefined
      ? dto.executors.filter((row) => Boolean(row.workforceUserId?.trim()))
      : detail.executors;
  const primary =
    executorRows.find((row) => Boolean(row.isPrimary)) ?? executorRows[0];
  const operatorId = primary?.workforceUserId?.trim() || null;

  const safetyRows =
    dto?.safetyOfficers !== undefined
      ? dto.safetyOfficers.filter((row) => Boolean(row.workforceUserId?.trim()))
      : detail.safetyOfficers;
  const safetyOfficerId = safetyRows[0]?.workforceUserId?.trim() || null;

  return {
    receiverId: detail.permit.createdBy ?? null,
    operatorId,
    safetyOfficerId,
    hasSafetyOfficer: safetyRows.length > 0,
  };
}

function fieldsForSamePerson(
  holder: DraftHolder,
  people: DraftPeople,
  userId: string,
  keepTemplateCopy: boolean,
): Set<string> | null {
  if (personForHolder(holder, people) !== userId) {
    return null;
  }
  const stages = stagesHeldBySamePerson(holder, people);
  const allowed = new Set<string>();
  if (stages.includes('receiver')) {
    for (const field of RECEIVER_STAGE_FIELDS) {
      allowed.add(field);
    }
    if (!stages.includes('operator')) {
      for (const field of LOTOTO_ATTACH_FIELDS) {
        allowed.delete(field);
      }
    }
    if (keepTemplateCopy) {
      for (const field of TEMPLATE_COPY_FIELDS) {
        allowed.add(field);
      }
    }
  }
  if (stages.includes('operator')) {
    for (const field of EXECUTOR_FIELDS) {
      allowed.add(field);
    }
  }
  if (stages.includes('safety_officer')) {
    for (const field of SAFETY_APPROVAL_FIELDS) {
      allowed.add(field);
    }
  }
  if (stages.includes('ready_for_review') && !stages.includes('receiver')) {
    allowed.add('receiverSiteVisited');
    allowed.add('currentStep');
  }
  return allowed;
}

function bindingTemplate(detail: PermitDetail | undefined, dto: UpdatePermitDto): boolean {
  return !detail?.permit.sourcePermitTemplateId && Boolean(dto.permitTemplateId);
}

export function sanitizeDraftUpdateDto(
  user: AuthenticatedUser,
  dto: UpdatePermitDto,
  detail?: PermitDetail,
): UpdatePermitDto {
  if (isPrivilegedPermitEditor(user)) {
    return dto;
  }

  const holder = parseDraftHolder(detail?.permit.draftHolder);
  if (detail) {
    const allowed = fieldsForSamePerson(holder, draftPeople(detail, dto), user.id, bindingTemplate(detail, dto));
    if (allowed) {
      return pickFields(dto, allowed);
    }
  }

  if (holder === 'operator') {
    const allowed = new Set<string>([...EXECUTOR_FIELDS, ...SAFETY_APPROVAL_FIELDS]);
    return pickFields(dto, allowed);
  }

  if (holder === 'safety_officer') {
    return pickFields(dto, new Set<string>(SAFETY_APPROVAL_FIELDS));
  }

  if (holder === 'ready_for_review') {
    return pickFields(dto, new Set<string>(['receiverSiteVisited', 'currentStep']));
  }

  if (hasAnyRole(user, PERMIT_CREATE_ROLES)) {
    return stripLototoAttach(pickFields(dto, new Set<string>(RECEIVER_STAGE_FIELDS)));
  }

  if (hasAnyRole(user, PERMIT_EXECUTOR_DRAFT_ROLES)) {
    const allowed = new Set<string>([...EXECUTOR_FIELDS, ...SAFETY_APPROVAL_FIELDS]);
    return pickFields(dto, allowed);
  }

  if (user.roles.includes('safety-officer')) {
    return pickFields(dto, new Set<string>(SAFETY_APPROVAL_FIELDS));
  }

  if (user.roles.includes('permit-approver')) {
    return pickFields(dto, new Set<string>(['safetyOfficers']));
  }

  return dto;
}

export function assertDraftUpdateAllowed(
  user: AuthenticatedUser,
  detail: PermitDetail,
  dto: UpdatePermitDto,
): void {
  if (isPrivilegedPermitEditor(user)) {
    return;
  }

  const signing = SAFETY_APPROVAL_FIELDS.some((field) => dto[field] !== undefined);
  if (signing && !isAssignedSafetyOfficer(detail, user.id)) {
    throw new ForbiddenException('Only an assigned safety officer can complete Safety Approval');
  }

  const holder = parseDraftHolder(detail.permit.draftHolder);
  const coveredFields = fieldsForSamePerson(holder, draftPeople(detail, dto), user.id, bindingTemplate(detail, dto));
  if (coveredFields) {
    const touched = (Object.keys(dto) as (keyof UpdatePermitDto)[]).filter((field) => dto[field] !== undefined);
    const blocked = touched.filter((field) => !coveredFields.has(field));
    if (blocked.some((field) => (ISSUER_ONLY_FIELDS as readonly string[]).includes(field))) {
      throw new ForbiddenException('Return the draft before changing receiver details');
    }
    if (blocked.length > 0) {
      throw new ForbiddenException('Those fields belong to someone else on this draft');
    }
    return;
  }

  if (holder === 'operator' && !isAssignedExecutor(detail, user.id) && !hasAnyRole(user, PERMIT_CREATE_ROLES)) {
    throw new ForbiddenException('Only the assigned operator can update this permit while they hold the draft');
  }

  if (hasAnyRole(user, PERMIT_CREATE_ROLES) && !hasAnyRole(user, PERMIT_EXECUTOR_DRAFT_ROLES)) {
    // The receiver named himself as the executor. He can finish that part and mark it ready for review.
    if (holder === 'operator' && isAssignedExecutor(detail, user.id)) {
      const touchedIssuerFields = ISSUER_ONLY_FIELDS.filter((field) => dto[field] !== undefined);
      if (touchedIssuerFields.length > 0) {
        throw new ForbiddenException('Return the draft before changing receiver details');
      }
      return;
    }
    if (holder !== 'receiver' && holder !== 'ready_for_review') {
      throw new ForbiddenException('The permit receiver cannot edit while another role holds the draft');
    }
    return;
  }

  if (hasAnyRole(user, PERMIT_CREATE_ROLES) && holder === 'receiver') {
    return;
  }

  if (hasAnyRole(user, PERMIT_CREATE_ROLES) && holder === 'operator' && isAssignedExecutor(detail, user.id)) {
    const touchedIssuerFields = ISSUER_ONLY_FIELDS.filter((field) => dto[field] !== undefined);
    if (touchedIssuerFields.length > 0) {
      throw new ForbiddenException('Return the draft before changing receiver details');
    }
    return;
  }

  if (hasAnyRole(user, PERMIT_CREATE_ROLES) && holder === 'ready_for_review') {
    return;
  }

  if (hasAnyRole(user, PERMIT_EXECUTOR_DRAFT_ROLES)) {
    if (holder !== 'operator') {
      throw new ForbiddenException('The assigned operator can edit only while they hold the draft');
    }
    if (!isAssignedExecutor(detail, user.id)) {
      throw new ForbiddenException('You are not assigned as an executor on this permit');
    }

    const touchedIssuerFields = ISSUER_ONLY_FIELDS.filter((field) => dto[field] !== undefined);
    if (touchedIssuerFields.length > 0) {
      throw new ForbiddenException('Executors can only update on-site operational details');
    }

    const touchedFields = Object.keys(dto) as (keyof UpdatePermitDto)[];
    const allowed = new Set<string>([...EXECUTOR_FIELDS, ...SAFETY_APPROVAL_FIELDS]);
    const disallowed = touchedFields.filter((field) => !allowed.has(field));
    if (disallowed.length > 0) {
      throw new ForbiddenException('Executors can only update on-site operational details');
    }

    return;
  }

  if (user.roles.includes('safety-officer') && isAssignedSafetyOfficer(detail, user.id)) {
    if (holder !== 'safety_officer') {
      throw new ForbiddenException('The safety officer can edit only while they hold the draft');
    }
    const touchedFields = Object.keys(dto) as (keyof UpdatePermitDto)[];
    const allowed = new Set<string>(SAFETY_APPROVAL_FIELDS);
    if (touchedFields.some((field) => !allowed.has(field))) {
      throw new ForbiddenException('Safety officers can only complete Safety Approval on this permit');
    }
    return;
  }

  if (user.roles.includes('permit-approver')) {
    const touchedFields = Object.keys(dto) as (keyof UpdatePermitDto)[];
    if (touchedFields.length === 0 || touchedFields.every((field) => field === 'safetyOfficers')) {
      return;
    }
    throw new ForbiddenException('A permit approver can assign safety officers on this permit');
  }

  throw new ForbiddenException('Insufficient permissions to update this permit');
}

export function assertPeopleReassignAllowed(
  user: AuthenticatedUser,
  detail: PermitDetail,
  changingExecutors: boolean,
): void {
  if (detail.permit.status !== 'approved') {
    throw new ConflictException('People can only be reassigned after approval and before work starts');
  }

  if (isPrivilegedPermitEditor(user) || user.roles.includes('permit-approver')) {
    return;
  }

  if (hasAnyRole(user, PERMIT_EXECUTOR_DRAFT_ROLES) && isAssignedExecutor(detail, user.id)) {
    if (changingExecutors) {
      throw new ForbiddenException('Only the HOD can reassign job executors');
    }
    return;
  }

  throw new ForbiddenException('You cannot reassign people on this permit');
}

export function canEditWizardStep(
  user: AuthenticatedUser,
  step: number,
  detail: PermitDetail,
): boolean {
  if (isPrivilegedPermitEditor(user)) {
    return true;
  }

  const holder = parseDraftHolder(detail.permit.draftHolder);
  const people = draftPeople(detail);
  if (personForHolder(holder, people) === user.id) {
    return stagesHeldBySamePerson(holder, people).some((stage) => stepsEditableForHolder(stage).includes(step));
  }
  if (!stepsEditableForHolder(holder).includes(step)) {
    return false;
  }

  if (holder === 'receiver' || holder === 'ready_for_review') {
    return hasAnyRole(user, PERMIT_CREATE_ROLES);
  }

  if (holder === 'operator') {
    return isAssignedExecutor(detail, user.id);
  }

  if (holder === 'safety_officer') {
    return user.roles.includes('safety-officer') && isAssignedSafetyOfficer(detail, user.id);
  }

  return false;
}
