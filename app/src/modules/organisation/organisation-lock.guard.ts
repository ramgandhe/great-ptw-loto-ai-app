import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ORGANISATION_CONFIG_KEY } from '../../common/decorators/auth.decorators';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { OrganisationLockService } from './organisation-lock.service';

/** Reads stay open (permits use the catalogues); changes to `@OrganisationConfig()` routes need the unlock. */
@Injectable()
export class OrganisationLockGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly lockService: OrganisationLockService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isConfig = this.reflector.getAllAndOverride<boolean>(ORGANISATION_CONFIG_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<{ method: string; user?: AuthenticatedUser }>();
    if (isConfig && request.user && request.method !== 'GET' && request.method !== 'HEAD') {
      await this.lockService.assertUnlocked(request.user);
    }
    return true;
  }
}
