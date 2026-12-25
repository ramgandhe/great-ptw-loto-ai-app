import { AppLayoutShell } from "@/components/layout/app-layout-shell";
import { AuthGate } from "@/components/auth/auth-gate";
import { RoleGate } from "@/components/auth/role-gate";
import { OrganisationLock } from "@/components/organisation/organisation-lock";
import { AuthProfileProvider } from "@/lib/auth/auth-profile-context";
import { FeatureAccessProvider } from "@/lib/organisation/feature-access-context";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <AuthProfileProvider>
        <FeatureAccessProvider>
          <RoleGate>
            <AppLayoutShell>
              <OrganisationLock>{children}</OrganisationLock>
            </AppLayoutShell>
          </RoleGate>
        </FeatureAccessProvider>
      </AuthProfileProvider>
    </AuthGate>
  );
}
