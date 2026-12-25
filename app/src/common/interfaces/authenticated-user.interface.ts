export interface AuthenticatedUser {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  roles: string[];
  tenantId?: string;
  /** Keycloak session id (`sid`); a new sign-in starts a new one. */
  sessionId?: string;
}
