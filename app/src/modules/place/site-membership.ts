import { and, eq, ne } from 'drizzle-orm';
import { isTenantPrivileged, storedUserRoles } from '../../common/constants/tenant-roles';
import type { Database } from '../../database/database.module';
import { siteMembers, sites, tenantUsers } from '../../database/schema';

type MembershipDb = Pick<Database, 'insert' | 'select'>;

/** Puts a new person on every current site. Owner and admin already see every site. */
export async function addUserToActiveSites(
  db: MembershipDb,
  tenantId: string,
  userId: string,
  roles: readonly string[],
  actorId: string | null,
): Promise<void> {
  if (isTenantPrivileged(roles)) return;
  const activeSites = await db
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.tenantId, tenantId), ne(sites.status, 'archived')));
  if (activeSites.length === 0) return;
  await db
    .insert(siteMembers)
    .values(
      activeSites.map((site) => ({
        tenantId,
        siteId: site.id,
        userId,
        createdBy: actorId,
        updatedBy: actorId,
      })),
    )
    .onConflictDoNothing({ target: [siteMembers.siteId, siteMembers.userId] });
}

/** Puts every current person on a new site. Owner and admin are left off the list. */
export async function addActiveUsersToSite(
  db: MembershipDb,
  tenantId: string,
  siteId: string,
  actorId: string | null,
): Promise<void> {
  const people = await db
    .select({
      keycloakUserId: tenantUsers.keycloakUserId,
      role: tenantUsers.role,
      roles: tenantUsers.roles,
    })
    .from(tenantUsers)
    .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.status, 'active')));
  const members = people.filter((person) => !isTenantPrivileged(storedUserRoles(person)));
  if (members.length === 0) return;
  await db
    .insert(siteMembers)
    .values(
      members.map((person) => ({
        tenantId,
        siteId,
        userId: person.keycloakUserId,
        createdBy: actorId,
        updatedBy: actorId,
      })),
    )
    .onConflictDoNothing({ target: [siteMembers.siteId, siteMembers.userId] });
}
