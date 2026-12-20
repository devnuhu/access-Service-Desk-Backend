import { ROLES, roleLabel } from "../../shared/lib/roles.js";

/** The role types a tester can be given, in the order the picker and the header show them. */
export const TESTER_ROLES = [
  ROLES.CaseWorker,
  ROLES.HeadOfUnit,
  ROLES.HOD,
  ROLES.DepartmentAdmin,
];

/** Plural labels for the "Select all <role type>" buttons. */
const PLURALS = {
  CaseWorker: "Case Workers",
  HeadOfUnit: "Heads of Unit",
  HOD: "Heads of Department",
  DepartmentAdmin: "Department Admins",
};

export const rolePlural = (role) => PLURALS[role] ?? roleLabel(role);

/** Per unit: Case Worker, Head of Unit, Department Admin, in that order. */
const UNIT_ROLES = [ROLES.CaseWorker, ROLES.HeadOfUnit, ROLES.DepartmentAdmin];

/**
 * GET /options grouped for the picker: departments (in the server's order), each with its Head of
 * Department option and its units, each unit with its options in UNIT_ROLES order.
 *
 * @returns {{ id: string, name: string, hod: any | null, units: { id: string, name: string, options: any[] }[] }[]}
 */
export function groupOptions(options = []) {
  const departments = [];
  const byId = new Map();
  for (const option of options) {
    const id = option.departmentId ?? "none";
    let department = byId.get(id);
    if (!department) {
      department = {
        id,
        name: option.departmentName ?? "",
        hod: null,
        units: [],
      };
      byId.set(id, department);
      departments.push(department);
    }
    if (!option.unitId) {
      if (option.role === ROLES.HOD) department.hod = option;
      continue;
    }
    let unit = department.units.find((u) => u.id === option.unitId);
    if (!unit) {
      unit = { id: option.unitId, name: option.unitName ?? "", options: [] };
      department.units.push(unit);
    }
    unit.options.push(option);
  }
  const rank = (role) => {
    const index = UNIT_ROLES.indexOf(role);
    return index < 0 ? UNIT_ROLES.length : index;
  };
  for (const department of departments)
    for (const unit of department.units)
      unit.options.sort((a, b) => rank(a.role) - rank(b.role));
  return departments;
}

/** Every key of one role type ("Select all Case Workers"). */
export function keysOfRole(options = [], role) {
  return options.filter((o) => o.role === role).map((o) => o.key);
}

/** True when every key is in the ticked set (and there is at least one). */
export function allTicked(ticked, keys) {
  return keys.length > 0 && keys.every((key) => ticked.has(key));
}

/**
 * Ticks every key, or unticks them all when they are all ticked already (the button toggles).
 * Returns a new Set.
 */
export function toggleKeys(ticked, keys) {
  const next = new Set(ticked);
  if (allTicked(ticked, keys)) keys.forEach((key) => next.delete(key));
  else keys.forEach((key) => next.add(key));
  return next;
}

/**
 * Keys saved earlier, matched to today's options without regard to case (the server compares keys
 * that way). A key whose unit or department was switched off is dropped: the server refuses it.
 */
export function initialTicks(savedKeys = [], options = []) {
  const known = new Map(options.map((o) => [o.key.toLowerCase(), o.key]));
  return new Set(
    savedKeys.map((key) => known.get(key.toLowerCase())).filter(Boolean),
  );
}

/**
 * The header's choices by role type: "own" first, then TESTER_ROLES order, unknown roles last.
 * Each group keeps the server's order.
 */
export function groupChoices(choices = []) {
  const order = [ROLES.Requester, ...TESTER_ROLES];
  const groups = [];
  for (const choice of choices) {
    let group = groups.find((g) => g.role === choice.role);
    if (!group) {
      group = {
        role: choice.role,
        label:
          choice.role === ROLES.Requester
            ? "Your own role"
            : rolePlural(choice.role),
        choices: [],
      };
      groups.push(group);
    }
    group.choices.push(choice);
  }
  const rank = (role) => {
    const index = order.indexOf(role);
    return index < 0 ? order.length : index;
  };
  return groups.sort((a, b) => rank(a.role) - rank(b.role));
}
