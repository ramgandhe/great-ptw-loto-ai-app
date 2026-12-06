import { IsBoolean, IsObject, IsOptional } from 'class-validator';

/** Partial boolean map; unknown keys ignored server-side. */
export class PatchFeatureAccessDto {
  @IsOptional()
  @IsObject()
  flags?: Record<string, boolean>;

  // Flat optional booleans also accepted for simple clients.
  @IsOptional() @IsBoolean() permitProcess?: boolean;
  @IsOptional() @IsBoolean() workforce?: boolean;
  @IsOptional() @IsBoolean() workforceUsersRoles?: boolean;
  @IsOptional() @IsBoolean() workforceCompetencies?: boolean;
  @IsOptional() @IsBoolean() workforceCertifications?: boolean;
  @IsOptional() @IsBoolean() workforceAgencies?: boolean;
  @IsOptional() @IsBoolean() workforceContractors?: boolean;
  @IsOptional() @IsBoolean() workforceDirectory?: boolean;
  @IsOptional() @IsBoolean() orgPermitTemplates?: boolean;
  @IsOptional() @IsBoolean() orgSafetyChecklists?: boolean;
  @IsOptional() @IsBoolean() orgApprovalWorkflows?: boolean;
  @IsOptional() @IsBoolean() orgNotificationPreferences?: boolean;
  @IsOptional() @IsBoolean() orgSites?: boolean;
}

export function flattenFeatureAccessPatch(dto: PatchFeatureAccessDto): Record<string, boolean> {
  const out: Record<string, boolean> = { ...(dto.flags ?? {}) };
  const keys = [
    'permitProcess',
    'workforce',
    'workforceUsersRoles',
    'workforceCompetencies',
    'workforceCertifications',
    'workforceAgencies',
    'workforceContractors',
    'workforceDirectory',
    'orgPermitTemplates',
    'orgSafetyChecklists',
    'orgApprovalWorkflows',
    'orgNotificationPreferences',
    'orgSites',
  ] as const;
  for (const key of keys) {
    if (dto[key] !== undefined) out[key] = Boolean(dto[key]);
  }
  return out;
}
