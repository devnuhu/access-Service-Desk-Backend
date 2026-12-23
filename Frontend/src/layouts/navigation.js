import {
  BarChart3,
  BookOpen,
  Building,
  Building2,
  CalendarDays,
  CalendarOff,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Inbox,
  Layers,
  ListTree,
  Mail,
  MapPin,
  MessageSquareText,
  Network,
  Timer,
  UsersRound,
  Users,
} from "lucide-react";
import { workDepartments } from "@/features/org";
import { BRAND } from "@/shared/brand";
import { hasAnyRole, REPORT_ROLES, ROLES } from "@/shared/lib/roles";

const { SuperAdmin } = ROLES;

/** HOD and Department Admin: their department's items (rule 14: its name from data, never hard-coded). */
function departmentItems(department) {
  const items = [
    {
      label: "Work queue",
      icon: Inbox,
      to: `/departments/${department.id}/tickets`,
    },
  ];
  for (const unit of department.units.filter((u) => u.isHead)) {
    items.push({
      label: `${unit.name} availability`,
      icon: UsersRound,
      to: `/availability/units/${unit.id}`,
    });
  }
  if (department.isHod) {
    items.push({
      label: "Department availability",
      icon: Building2,
      to: `/availability/departments/${department.id}`,
    });
  }
  return items;
}

/**
 * The menu groups for one department of org/me. The HOD and the Department Admin oversee the whole
 * department: one group titled with the department. Case workers and heads work in a unit: one
 * group per unit, titled with the unit and the department as its subtitle (a person is in at most
 * one unit per department, so the department's Work queue is that unit's).
 */
function departmentSections(department) {
  if (department.isHod || department.isAdmin) {
    return [
      {
        id: `department-${department.id}`,
        title: department.name,
        items: departmentItems(department),
      },
    ];
  }
  return department.units
    .filter((unit) => unit.isMember || unit.isHead)
    .map((unit) => ({
      id: `unit-${unit.id}`,
      title: unit.name,
      subtitle: department.name,
      items: [
        {
          label: "Work queue",
          icon: Inbox,
          to: `/departments/${department.id}/tickets`,
        },
        // The head runs the unit: who is in, and its categories, skills and replies.
        ...(unit.isHead
          ? [
              {
                label: "Team availability",
                icon: UsersRound,
                to: `/availability/units/${unit.id}`,
              },
              {
                label: "My unit",
                icon: Building,
                to: `/units/${unit.id}`,
              },
            ]
          : []),
      ],
    }));
}

/** My requests and My availability: in the menu for case workers and requesters, else in the account menu. */
function personalItems(departments) {
  return [
    { label: "My requests", icon: FileText, to: "/tickets" },
    ...(departments.some((d) => d.units.some((unit) => unit.isMember))
      ? [{ label: "My availability", icon: CalendarDays, to: "/availability" }]
      : []),
  ];
}

/**
 * Who leads what (org/me): "oversee" for an HOD or Department Admin (Super Admin keeps the usual
 * menu plus Administration), "head" for a unit head, otherwise null.
 */
function leadership(departments) {
  if (departments.some((d) => d.isHod || d.isAdmin)) return "oversee";
  if (departments.some((d) => d.units.some((unit) => unit.isHead)))
    return "head";
  return null;
}

/** More department groups than this start folded (`collapsed`); each can still be opened. */
const OPEN_GROUPS = 2;

/**
 * The sidebar for one person: sections of items. An item has `to` (a link) or `comingSoon`.
 * Department and unit groups come only from GET /api/org/me: a person sees the departments they
 * work in (case worker or head of a unit, HOD, Department Admin) and no other. The Super Admin role
 * adds no department group; a Super Admin gets "All departments" (one page across departments)
 * and Administration, plus the groups of any department they also work in.
 *
 * Case workers and heads get a group per unit (titled with the unit, the department below); the
 * HOD and Department Admin a group per department. Someone with a work area in exactly one
 * department (workDepartments; not a Super Admin) gets no heading: the department's items join the
 * main list after Knowledge base, each keeping its group's title (the unit, or the department) as
 * the root of its breadcrumb (`crumbRoot`), and the Dashboard names the department. Two or more
 * departments, or a Super Admin, keep the headings so the work queues can be told apart. The first item is "Dashboard" for everyone (a head's is their unit's). Heads, HODs
 * and Department Admins have My requests and My availability in the account menu (`accountLinks`)
 * instead; Raise a ticket stays on Home.
 *
 * @param {{ roles?: string[] }} user
 * @param {{ departments: any[] } | undefined} org  GET /api/org/me
 * @param {{ testers?: boolean }} [extras]  testers: the staging tester switcher is on here (GET
 *   /api/tester-access/me says available), so a Super Admin gets "Testers" after People and roles
 * A section without a menu heading has a `label` for the page eyebrow and the breadcrumb; a unit
 * group has a `subtitle` (its department). With more than two groups, they are `collapsed`.
 *
 * @returns {{ id: string, title: string | null, subtitle?: string, label?: string, collapsed?: boolean, items: { label: string, icon: any, to?: string, comingSoon?: boolean, crumbRoot?: string }[] }[]}
 */
export function buildNavigation(user, org, extras = {}) {
  const departments = org?.departments ?? [];
  const isSuperAdmin = hasAnyRole(user, [SuperAdmin]);
  const leads = isSuperAdmin ? null : leadership(departments);
  const sections = [
    {
      id: "main",
      title: null,
      label: BRAND.name,
      items: [
        {
          label: "Dashboard",
          icon: LayoutDashboard,
          to: "/",
        },
        ...(leads ? [] : personalItems(departments)),
      ],
    },
  ];

  // One item for everyone; writers get a second tab inside it (My department's articles).
  sections[0].items.push({
    label: "Knowledge base",
    icon: BookOpen,
    to: "/knowledge",
  });

  const groups = departments.flatMap(departmentSections);
  const oneDepartment =
    !isSuperAdmin && groups.length > 0 && workDepartments(org).length === 1;
  if (oneDepartment) {
    // One department: a heading would only repeat what the Dashboard says. Two units of it (head
    // of one, member of another) share the department's Work queue: each link once.
    const seen = new Set(sections[0].items.map((item) => item.to));
    for (const group of groups) {
      for (const item of group.items) {
        if (seen.has(item.to)) continue;
        seen.add(item.to);
        sections[0].items.push({ ...item, crumbRoot: group.title });
      }
    }
  } else {
    const collapsed = groups.length > OPEN_GROUPS;
    sections.push(
      ...groups.map((group) => (collapsed ? { ...group, collapsed } : group)),
    );
  }

  if (hasAnyRole(user, REPORT_ROLES)) {
    sections.push({
      id: "insight",
      title: null,
      label: "Insight",
      items: [
        // Tickets, availability and reports across departments, with a department filter.
        ...(isSuperAdmin
          ? [{ label: "All departments", icon: Layers, to: "/departments" }]
          : []),
        { label: "Reports", icon: BarChart3, to: "/reports" },
      ],
    });
  }

  if (isSuperAdmin) {
    sections.push({
      id: "administration",
      title: "Administration",
      items: [
        { label: "People and roles", icon: Users, to: "/admin/people" },
        ...(extras.testers
          ? [{ label: "Testers", icon: FlaskConical, to: "/admin/testers" }]
          : []),
        { label: "Units", icon: Network, to: "/admin/units" },
        { label: "Categories", icon: ListTree, to: "/admin/categories" },
        { label: "Locations", icon: MapPin, to: "/admin/locations" },
        { label: "Holidays", icon: CalendarOff, to: "/admin/holidays" },
        { label: "Service levels", icon: Timer, to: "/admin/service-levels" },
        {
          label: "Shared replies",
          icon: MessageSquareText,
          to: "/admin/replies",
        },
        { label: "Email", icon: Mail, to: "/admin/email" },
      ],
    });
  }

  return sections;
}

/**
 * The account menu's links: My requests and My availability when the sidebar leaves them out
 * (heads and HODs), so nothing is lost.
 */
export function accountLinks(user, org) {
  const shown = new Set(
    buildNavigation(user, org)
      .flatMap((section) => section.items)
      .map((item) => item.to),
  );
  return personalItems(org?.departments ?? []).filter(
    (item) => !shown.has(item.to),
  );
}
