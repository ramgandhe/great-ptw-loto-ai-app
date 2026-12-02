"use client";

import { DOMAIN_ICONS } from "@/lib/domain-icons";
import {
  Bell,
  Building2,
  ClipboardCheck,
  FileStack,
  GitBranch,
  Settings2,
  Tags,
  UserCog,
} from "lucide-react";
import { HubPage, type HubGroup, type HubLink } from "@/components/layout/hub-page";
import { TenantName } from "@/components/organisation/tenant-name";
import { SetupProgressCard } from "@/components/organisation/setup-progress-card";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { APP_SETTINGS_ROLES } from "@/lib/auth/roles";

const SITE_LINKS: HubLink[] = [
  { href: "/organisation/sites", label: "Sites", description: "Physical sites and who may work there", icon: DOMAIN_ICONS.plant },
  { href: "/organisation/work-locations", label: "Work locations", description: "Areas under a site, with approvers", icon: DOMAIN_ICONS.location },
  { href: "/organisation/assets", label: "Assets", description: "Equipment register and LOTOTO targets", icon: DOMAIN_ICONS.machinery },
];

const CATALOGUE_LINKS: HubLink[] = [
  { href: "/organisation/permit-types", label: "Permit types", description: "Types, fields and colours", icon: Tags },
  { href: "/organisation/templates", label: "Permit templates", description: "Pre-filled starting points", icon: FileStack },
  { href: "/organisation/hazards", label: "Hazards", description: "Codes, consequences and default controls", icon: DOMAIN_ICONS.hazard },
  { href: "/organisation/ppe", label: "PPE", description: "Protective equipment requirements", icon: DOMAIN_ICONS.ppe },
  { href: "/organisation/gas-testing", label: "Gas testing", description: "Parameters and limits by work location or asset", icon: DOMAIN_ICONS.gas },
  { href: "/organisation/checklists", label: "Safety checklists", description: "Reusable checklist items", icon: ClipboardCheck },
];

const PEOPLE_LINKS: HubLink[] = [
  { href: "/workforce/roles", label: "Users and roles", description: "Logins, roles and site access", icon: UserCog },
  { href: "/organisation/workflows", label: "Approval workflows", description: "Approval stages and routing", icon: GitBranch },
  { href: "/organisation/notifications", label: "Notification preferences", description: "Channels and events", icon: Bell },
  { href: "/organisation/profile", label: "Organisation profile", description: "Registration and details", icon: Building2 },
];

const APP_SETTINGS_LINK: HubLink = {
  href: "/organisation/app-settings",
  label: "App Settings",
  description: "Tenant-wide preferences (tenant owner only)",
  icon: Settings2,
};

export default function OrganisationDashboardPage() {
  const { roles } = useAuthProfile();
  const showAppSettings = hasAnyRole(roles, APP_SETTINGS_ROLES);

  const groups: HubGroup[] = [
    {
      title: "Site structure",
      description: "Sites, then the locations and assets under them.",
      links: SITE_LINKS,
    },
    {
      title: "Permits and safety catalogues",
      description: "What people pick when they raise a permit.",
      links: CATALOGUE_LINKS,
    },
    {
      title: "People and workflow",
      description: "Who can do what, and how approvals and messages flow.",
      links: showAppSettings ? [...PEOPLE_LINKS, APP_SETTINGS_LINK] : PEOPLE_LINKS,
    },
  ];

  return (
    <HubPage
      title="Organisation"
      intro={<TenantName className="font-medium" />}
      groups={groups}
      footer={<SetupProgressCard when="complete" />}
    >
      <SetupProgressCard when="incomplete" />
    </HubPage>
  );
}
