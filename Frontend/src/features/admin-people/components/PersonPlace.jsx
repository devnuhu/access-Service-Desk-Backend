import { Link } from "react-router-dom";
import { hasAnyRole, ROLES } from "@/shared/lib/roles";
import { Chip } from "@/shared/ui";

export const NO_CATEGORIES_HINT =
  "Gets no tickets by category until categories are set in Units > Skills matrix";

function HeadChip({ unit }) {
  return unit.isHead ? (
    <Chip tone="navy" className="ml-1.5">
      Head
    </Chip>
  ) : null;
}

/**
 * The table's Unit cell: one line per unit with a Head chip; the department under each name only
 * when the person works in more than one department. "—" for no unit.
 */
export function UnitsCell({ units }) {
  if (!units.length) return "—";
  const manyDepartments =
    new Set(units.map((unit) => unit.departmentName)).size > 1;
  return (
    <ul className="space-y-1">
      {units.map((unit) => (
        <li key={unit.unitId}>
          <span className="whitespace-nowrap">
            {unit.unitName}
            <HeadChip unit={unit} />
          </span>
          {manyDepartments && (
            <span className="block text-xs text-muted">
              {unit.departmentName}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The panel's Units detail: "Unit (Department)" with a Head chip, each opening Units. */
export function UnitsDetail({ units }) {
  if (!units.length) return "—";
  return (
    <ul className="space-y-1">
      {units.map((unit) => (
        <li key={unit.unitId}>
          <Link
            to="/admin/units"
            className="font-semibold text-brand-navy hover:underline"
          >
            {unit.unitName} ({unit.departmentName})
          </Link>
          <HeadChip unit={unit} />
        </li>
      ))}
    </ul>
  );
}

/**
 * How many categories the person receives. A Case Worker with none shows an amber 0 (they get no
 * tickets by category); anyone else with none shows "—".
 */
export function CategoryCount({ person }) {
  const count = person.categoryCount ?? 0;
  if (count > 0) return <span className="tabular-nums">{count}</span>;
  if (hasAnyRole(person, [ROLES.CaseWorker])) {
    return (
      <span
        title={NO_CATEGORIES_HINT}
        data-testid="no-categories"
        className="font-semibold text-brand-orange-ink tabular-nums"
      >
        0<span className="sr-only">. {NO_CATEGORIES_HINT}.</span>
      </span>
    );
  }
  return "—";
}
