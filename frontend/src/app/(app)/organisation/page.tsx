"use client";

import { DOMAIN_ICONS } from "@/lib/domain-icons";
import {
  Bell,
  Building2,
  ClipboardCheck,
  FileStack,
  GitBranch,
  ListChecks,
  Settings2,
  Tags,
  UserCog,
} from "lucide-react";
import { HubPage, type HubGroup, type HubLink } from "@/components/layout/hub-page";
import { TenantName } from "@/components/organisation/tenant-name";
import { SetupProgressCard, SetupProgressProvider } from "@/components/organisation/setup-progress-card";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { APP_SETTINGS_ROLES } from "@/lib/auth/roles";
import { useFeatureAccess } from "@/lib/organisation/feature-access-context";

const SITE_LINKS: HubLink[] = [
  { href: "/organisation/sites", label: "Sites", description: "Physical sites and who may work there", icon: DOMAIN_ICONS.plant },
  { href: "/organisation/work-locations", label: "Work locations", description: "Areas under a site, with approvers", icon: DOMAIN_ICONS.location },
  { href: "/organisation/assets", label: "Assets", description: "Equipment register and LOTOTO targets", icon: DOMAIN_ICONS.machinery },
];

const CATALOGUE_LINKS: HubLink[] = [
  { href: "/organisation/permit-types", label: "Permit types", description: "Types, fields and colours", icon: Tags },
  { href: "/organisation/hazards", label: "Hazards", description: "Categories, risks, consequences and controls", icon: DOMAIN_ICONS.hazard },
  { href: "/organisation/ppe", label: "PPE", description: "Protective equipment requirements", icon: DOMAIN_ICONS.ppe },
  { href: "/lototo/procedures", label: "LOTOTO procedures", description: "Reusable methods for an asset or a work location", icon: ListChecks },
  { href: "/organisation/gas-testing", label: "Gas testing", description: "Parameters and the limits a place can narrow", icon: DOMAIN_ICONS.gas },
  { href: "/organisation/checklists", label: "Safety checklists", description: "Reusable checklist items", icon: ClipboardCheck },
];

const TEMPLATE_LINKS: HubLink[] = [
  { href: "/organisation/templates", label: "Permit templates", description: "Saved setups for a type of work", icon: FileStack },
];

const PEOPLE_LINKS: HubLink[] = [
  { href: "/workforce/roles", label: "Users and roles", description: "Logins, roles and site access", icon: UserCog },
  { href: "/organisation/workflows", label: "Approval workflows", description: "Approval stages and routing", icon: GitBranch },
  { href: "/organisation/notifications", label: "Notification preferences", description: "Channels and events", icon: Bell },
  { href: "/organisation/profile", label: "Organisation profile", description: "Registration and details", icon: Building2 },
];

function linkAllowed(href: string, features: ReturnType<typeof useFeatureAccess>["features"]): boolean {
  if (href === "/organisation/sites") return features.orgSites !== false;
  if (href === "/organisation/work-locations") return features.orgWorkLocations !== false;
  if (href === "/organisation/assets") return features.orgAssets !== false;
  if (href === "/organisation/permit-types") return features.orgPermitTypes !== false;
  if (href === "/organisation/hazards") return features.orgHazards !== false;
  if (href === "/organisation/ppe") return features.orgPpe !== false;
  if (href === "/lototo/procedures") return features.orgLototoProcedures !== false;
  if (href === "/organisation/gas-testing") return features.orgGasTesting !== false;
  if (href === "/organisation/templates") return features.orgPermitTemplates !== false;
  if (href === "/organisation/checklists") return features.orgSafetyChecklists !== false;
  if (href === "/organisation/workflows") return features.orgApprovalWorkflows !== false;
  if (href === "/organisation/notifications") return features.orgNotificationPreferences !== false;
  return true;
}

const APP_SETTINGS_LINK: HubLink = {
  href: "/organisation/app-settings",
  label: "App Settings",
  description: "Tenant-wide preferences (tenant owner only)",
  icon: Settings2,
};

export default function OrganisationDashboardPage() {
  const { roles } = useAuthProfile();
  const { features } = useFeatureAccess();
  const showAppSettings = hasAnyRole(roles, APP_SETTINGS_ROLES);

  const groups: HubGroup[] = [
    {
      title: "Site structure",
      description: "Sites, then the locations and assets under them.",
      links: SITE_LINKS.filter((link) => linkAllowed(link.href, features)),
    },
    {
      title: "Permits and safety catalogues",
      description: "What people pick when they raise a permit.",
      links: CATALOGUE_LINKS.filter((link) => linkAllowed(link.href, features)),
    },
    {
      title: "Permit templates",
      description: "A ready permit for one location, built from the catalogues above.",
      links: TEMPLATE_LINKS.filter((link) => linkAllowed(link.href, features)),
    },
    {
      title: "People and workflow",
      description: "Who can do what, and how approvals and messages flow.",
      links: (showAppSettings ? [...PEOPLE_LINKS, APP_SETTINGS_LINK] : PEOPLE_LINKS).filter((link) =>
        linkAllowed(link.href, features),
      ),
    },
  ].filter((group) => group.links.length > 0);

  return (
    <SetupProgressProvider>
      <HubPage
        title="Organisation"
        intro={<TenantName className="font-medium" />}
        groups={groups}
        footer={<SetupProgressCard when="complete" />}
      >
        <SetupProgressCard when="incomplete" />
      </HubPage>
    </SetupProgressProvider>
  );
}
