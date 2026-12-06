"use client";

import { Award, BadgeCheck, Building, HardHat, Search, UserCog, Users } from "lucide-react";
import { HubPage, type HubGroup, type HubLink } from "@/components/layout/hub-page";
import { useFeatureAccess } from "@/lib/organisation/feature-access-context";

const PEOPLE_LINKS: HubLink[] = [
  { href: "/workforce/directory", label: "Directory", description: "Everyone in one searchable list", icon: Search },
  { href: "/workforce/employees", label: "Employees", description: "Your own staff", icon: Users },
  { href: "/workforce/contractors", label: "Contractors", description: "External workers", icon: HardHat },
  { href: "/workforce/agencies", label: "Agencies", description: "Companies supplying contractors", icon: Building },
];

const ACCESS_LINKS: HubLink[] = [
  { href: "/workforce/roles", label: "Users and roles", description: "Logins and organisation roles", icon: UserCog },
  { href: "/workforce/competencies", label: "Competencies", description: "Skills on record", icon: Award },
  { href: "/workforce/certifications", label: "Certifications", description: "Certificates and expiry", icon: BadgeCheck },
];

function workforceLinkAllowed(
  href: string,
  features: ReturnType<typeof useFeatureAccess>["features"],
): boolean {
  if (href === "/workforce/directory") return features.workforceDirectory !== false;
  if (href === "/workforce/contractors") return features.workforceContractors !== false;
  if (href === "/workforce/agencies") return features.workforceAgencies !== false;
  if (href === "/workforce/roles") return features.workforceUsersRoles !== false;
  if (href === "/workforce/competencies") return features.workforceCompetencies !== false;
  if (href === "/workforce/certifications") return features.workforceCertifications !== false;
  return true;
}

export default function WorkforceDashboardPage() {
  const { features } = useFeatureAccess();
  const groups: HubGroup[] = [
    {
      title: "People",
      description: "Everyone who can be named on a permit.",
      links: PEOPLE_LINKS.filter((link) => workforceLinkAllowed(link.href, features)),
    },
    {
      title: "Access and capability",
      description: "What each person may sign in to and is qualified for.",
      links: ACCESS_LINKS.filter((link) => workforceLinkAllowed(link.href, features)),
    },
  ].filter((group) => group.links.length > 0);

  return <HubPage title="Workforce" intro="People, contractors and what they are qualified to do." groups={groups} />;
}
