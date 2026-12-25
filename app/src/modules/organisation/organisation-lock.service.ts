import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import Redis from 'ioredis';
import { isTenantPrivileged } from '../../common/constants/tenant-roles';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { requireTenant } from '../../common/helpers/tenant-context';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { organisations } from '../../database/schema';
import { REDIS_CLIENT } from '../../infrastructure/redis/redis.module';
import { SignInService } from '../auth/sign-in.service';

/** The Organisation area stays unlocked this long after the last activity in it. */
const UNLOCK_TTL_SECONDS = 300;

export type OrganisationLockStatus = { passwordRequired: boolean; unlocked: boolean };

/**
 * Owner and Admin confirm their own Keycloak password before changing Organisation settings.
 * The unlock lives in Redis per Keycloak session, so signing in again always asks again.
 */
@Injectable()
export class OrganisationLockService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly signInService: SignInService,
  ) {}

  /** Also keeps an open unlock alive: the web app calls this while someone is in the Organisation area. */
  async status(user: AuthenticatedUser): Promise<OrganisationLockStatus> {
    const passwordRequired = await this.passwordRequired(user);
    return { passwordRequired, unlocked: !passwordRequired || (await this.renew(user)) };
  }

  async unlock(user: AuthenticatedUser, password: string): Promise<OrganisationLockStatus> {
    if (!user.email) {
      throw new ForbiddenException('This account has no sign-in email');
    }
    try {
      await this.signInService.verifyPassword(user.email, password);
    } catch (error) {
      // A 401 would read as an expired session in the web app.
      if (error instanceof UnauthorizedException) {
        throw new ForbiddenException('That password is incorrect');
      }
      throw error;
    }
    await this.redisCall(() => this.redis.set(this.key(user), '1', 'EX', UNLOCK_TTL_SECONDS));
    return { passwordRequired: await this.passwordRequired(user), unlocked: true };
  }

  async saveSetting(user: AuthenticatedUser, passwordRequired: boolean): Promise<OrganisationLockStatus> {
    const tenantId = requireTenant(user);
    await this.db
      .update(organisations)
      .set({ organisationPasswordRequired: passwordRequired, updatedBy: optionalUuid(user.id), updatedAt: new Date() })
      .where(eq(organisations.tenantId, tenantId));
    return this.status(user);
  }

  /** Blocks an Owner/Admin configuration change until the password is confirmed. */
  async assertUnlocked(user: AuthenticatedUser): Promise<void> {
    if (!isTenantPrivileged(user.roles) || !(await this.passwordRequired(user)) || (await this.renew(user))) {
      return;
    }
    throw new ForbiddenException({
      message: 'Confirm your password to change Organisation settings.',
      error: 'ORGANISATION_LOCKED',
    });
  }

  private async passwordRequired(user: AuthenticatedUser): Promise<boolean> {
    if (!user.tenantId) {
      return false;
    }
    const [row] = await this.db
      .select({ passwordRequired: organisations.organisationPasswordRequired })
      .from(organisations)
      .where(eq(organisations.tenantId, user.tenantId));
    return row?.passwordRequired ?? true;
  }

  /** True when an unlock was still open; it then runs for another full period. */
  private async renew(user: AuthenticatedUser): Promise<boolean> {
    return (await this.redisCall(() => this.redis.expire(this.key(user), UNLOCK_TTL_SECONDS))) === 1;
  }

  private key(user: AuthenticatedUser) {
    return `organisation-unlock:${user.tenantId}:${user.id}:${user.sessionId ?? ''}`;
  }

  private async redisCall<T>(command: () => Promise<T>): Promise<T> {
    try {
      return await command();
    } catch {
      throw new ServiceUnavailableException('Password confirmation is unavailable right now. Try again in a minute.');
    }
  }
}
