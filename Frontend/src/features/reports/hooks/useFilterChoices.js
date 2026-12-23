import { useQueries } from "@tanstack/react-query";
import { useSession } from "@/features/auth";
import { PRIORITY, PRIORITY_LABELS } from "@/features/catalogue";
import {
  listUnitCategories,
  listUnitTeam,
  myUnitKeys,
} from "@/features/my-unit";
import { useMyOrganisation, useOrgDepartments } from "@/features/org";
import { request } from "@/shared/lib/http";
import { hasAnyRole, ROLES } from "@/shared/lib/roles";

/** Priority names as the report spec takes them ("Low" to "Critical"), lowest first. */
export const PRIORITY_CHOICES = Object.values(PRIORITY).map((value) => ({
  id: PRIORITY_LABELS[value],
  label: PRIORITY_LABELS[value],
}));

/**
 * The units a person's reports cover, as the server scopes them: a Super Admin every active unit;
 * the HOD or Department Admin every active unit of their department; a Head of Unit the units they
 * head. Each unit carries its department's name.
 */
export function scopeUnits(org, departments, isSuperAdmin) {
  const units = new Map();
  const add = (unit, departmentName) => {
    if (!units.has(unit.id))
      units.set(unit.id, {
        id: unit.id,
        name: unit.name ?? "",
        departmentName: departmentName ?? "",
      });
  };
  const overseen = new Set(
    (org?.departments ?? [])
      .filter((d) => d.isHod || d.isAdmin)
      .map((d) => d.id),
  );
  for (const department of departments ?? []) {
    if (isSuperAdmin || overseen.has(department.id))
      department.units.forEach((unit) => add(unit, department.name));
  }
  for (const department of org?.departments ?? []) {
    department.units
      .filter((unit) => unit.isHead)
      .forEach((unit) => add(unit, department.name));
  }
  return [...units.values()].sort(
    (a, b) =>
      a.departmentName.localeCompare(b.departmentName) ||
      a.name.localeCompare(b.name),
  );
}

/**
 * What the report filters offer: units, categories and people inside the viewer's own scope (a
 * Department Admin gets only their department's), and the four priorities. Categories and people
 * come unit by unit (the same calls as My unit, which the head, HOD, Department Admin and Super
 * Admin may make). Nothing loads until `enabled` (the filters are opened).
 */
export default function useFilterChoices({ enabled = true } = {}) {
  const { user } = useSession();
  const isSuperAdmin = hasAnyRole(user, [ROLES.SuperAdmin]);
  const org = useMyOrganisation({ enabled });
  const departments = useOrgDepartments({ enabled });
  const units =
    org.data && departments.data
      ? scopeUnits(org.data, departments.data, isSuperAdmin)
      : [];
  const unitName = new Map(units.map((unit) => [unit.id, unit.name]));

  const categoryQueries = useQueries({
    queries: units.map((unit) => ({
      queryKey: myUnitKeys.categories(unit.id),
      queryFn: () =>
        request(listUnitCategories, { params: { unitId: unit.id } }),
      enabled,
    })),
  });
  const teamQueries = useQueries({
    queries: units.map((unit) => ({
      queryKey: myUnitKeys.team(unit.id),
      queryFn: () => request(listUnitTeam, { params: { unitId: unit.id } }),
      enabled,
    })),
  });

  const categories = units.flatMap((unit, i) =>
    (categoryQueries[i]?.data ?? []).map((category) => ({
      id: category.id,
      label: category.name,
      group: unit.name,
    })),
  );
  const people = new Map();
  units.forEach((unit, i) => {
    for (const member of teamQueries[i]?.data ?? []) {
      const known = people.get(member.userId);
      if (known) known.units.push(unitName.get(unit.id));
      else
        people.set(member.userId, {
          id: member.userId,
          label: member.fullName || member.userName,
          units: [unitName.get(unit.id)],
        });
    }
  });

  const loading =
    org.isLoading ||
    departments.isLoading ||
    categoryQueries.some((q) => q.isLoading) ||
    teamQueries.some((q) => q.isLoading);
  const failed = [org, departments, ...categoryQueries, ...teamQueries].find(
    (q) => q.isError,
  );

  return {
    loading,
    error: failed?.error?.message ?? null,
    units: units.map((unit) => ({
      id: unit.id,
      label: unit.name,
      group: unit.departmentName,
    })),
    categories,
    priorities: PRIORITY_CHOICES,
    people: [...people.values()]
      .map((person) => ({
        id: person.id,
        label: person.label,
        group: person.units.filter(Boolean).join(", "),
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
