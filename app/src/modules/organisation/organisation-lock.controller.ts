import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { TENANT_PRIVILEGED_ROLES } from '../../common/constants/tenant-roles';
import { OrganisationConfig, Roles } from '../../common/decorators/auth.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { APP_SETTINGS_ROLES } from '../lototo/lototo.constants';
import { OrganisationLockSettingsDto, UnlockOrganisationDto } from './dto/organisation-lock.dto';
import { OrganisationLockService } from './organisation-lock.service';

@Controller('organisation-lock')
export class OrganisationLockController {
  constructor(private readonly lockService: OrganisationLockService) {}

  @Roles(...TENANT_PRIVILEGED_ROLES)
  @Get()
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.lockService.status(user);
  }

  @Roles(...TENANT_PRIVILEGED_ROLES)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('unlock')
  unlock(@Body() dto: UnlockOrganisationDto, @CurrentUser() user: AuthenticatedUser) {
    return this.lockService.unlock(user, dto.password);
  }

  /** Organisation → App Settings → Security Settings. */
  @Roles(...APP_SETTINGS_ROLES)
  @OrganisationConfig()
  @Patch('settings')
  saveSettings(@Body() dto: OrganisationLockSettingsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.lockService.saveSetting(user, dto.passwordRequired);
  }
}
