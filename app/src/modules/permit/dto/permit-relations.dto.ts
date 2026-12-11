import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  IsUUID,
  ArrayMaxSize,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  EMERGENCY_PHONE_MESSAGE,
  EMERGENCY_PHONE_REGEX,
  NAME_MESSAGE,
  NAME_REGEX,
} from '../../../common/validation';

export class PermitHazardDto {
  @IsOptional()
  @IsUUID()
  hazardCategoryId?: string;

  /** Stable id for a hazard written on this permit. */
  @IsOptional()
  @IsUUID()
  customKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  customName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  customDescription?: string;

  @IsOptional()
  @IsIn(['none', 'pending', 'approved', 'rejected', 'withdrawn'])
  catalogueRequest?: 'none' | 'pending' | 'approved' | 'rejected' | 'withdrawn';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraConsequences?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraRisks?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  extraControls?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedConsequences?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedRisks?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  omittedControls?: string[];
}

export class PermitPpeDto {
  @IsUUID()
  ppeCatalogueId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class PermitLototoExtraPointDto {
  @IsString()
  pointCode!: string;

  @IsString()
  energyType!: string;

  @IsOptional()
  @IsString()
  energyOtherText?: string;

  @IsOptional()
  @IsString()
  magnitude?: string;

  @IsOptional()
  @IsString()
  locationText?: string;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  device?: string;

  @IsOptional()
  @IsString()
  verificationMethod?: string;
}

export class PermitLototoStepNaDto {
  @IsOptional()
  @IsUUID()
  basePointId?: string;

  @IsOptional()
  @IsString()
  extraPointCode?: string;

  @IsString()
  reason!: string;
}

export class PermitLototoPersonDto {
  @IsUUID()
  workforceUserId!: string;
}

export class PermitLototoDto {
  @IsUUID()
  procedureId!: string;

  @IsOptional()
  @IsUUID()
  certificateId?: string;

  /** Optional on draft save; required at handoff/submit when creating a new isolation (no certificateId). */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  isolationTitle?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitLototoExtraPointDto)
  extraPoints?: PermitLototoExtraPointDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitLototoStepNaDto)
  stepNa?: PermitLototoStepNaDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitLototoPersonDto)
  crew?: PermitLototoPersonDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitLototoPersonDto)
  verifiers?: PermitLototoPersonDto[];
}

export class PermitGasTestingDto {
  /** Omitted when the operator adds a test that is not in the catalogue. */
  @IsOptional()
  @IsUUID()
  gasTestingCatalogueId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  parameter?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  unit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minimum?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  maximum?: number;

  /** Set to drop this default for this permit only. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  removedReason?: string;
}

export class PermitExecutorDto {
  @IsUUID()
  workforceUserId!: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/** A crew member recorded on this permit. No account is created. */
export class PermitRecordedCrewDto {
  @IsString()
  @MaxLength(255)
  @Matches(NAME_REGEX, { message: NAME_MESSAGE('name') })
  name!: string;

  @IsString()
  @MaxLength(32)
  @Matches(EMERGENCY_PHONE_REGEX, { message: EMERGENCY_PHONE_MESSAGE })
  phone!: string;
}

export class PermitAssigneeDto {
  @IsUUID()
  workforceUserId!: string;
}

/** Answers to one permit template, keyed by the template's field ids. */
export class PermitFormResponseDto {
  @IsUUID()
  templateId!: string;

  @IsObject()
  answers!: Record<string, unknown>;
}

export class PermitRelationsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PermitFormResponseDto)
  formResponses?: PermitFormResponseDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitHazardDto)
  hazards?: PermitHazardDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitPpeDto)
  ppe?: PermitPpeDto[];

  @IsOptional()
  @IsBoolean()
  lototoRequired?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitLototoDto)
  lototo?: PermitLototoDto[];

  @IsOptional()
  @IsBoolean()
  gasTestingRequired?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitGasTestingDto)
  gasTesting?: PermitGasTestingDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitExecutorDto)
  executors?: PermitExecutorDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PermitRecordedCrewDto)
  recordedCrew?: PermitRecordedCrewDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitAssigneeDto)
  viewers?: PermitAssigneeDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermitAssigneeDto)
  safetyOfficers?: PermitAssigneeDto[];
}
