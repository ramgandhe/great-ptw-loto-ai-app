import { IsString, MinLength } from 'class-validator';

export class PurgeTenantDto {
  @IsString()
  @MinLength(1)
  confirmationName!: string;
}
