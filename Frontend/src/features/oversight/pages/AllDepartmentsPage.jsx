import { Link, useSearchParams } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import {
  UnitAvailabilityCard,
  useDepartmentAvailabilities,
} from "@/features/availability";
import { useOrgDepartments } from "@/features/org";
import { useSlaSummaries } from "@/features/tickets";
import {
  Card,
  CardHeader,
  InlineRetry,
  PageHeader,
  Spinner,
} from "@/shared/ui";

const COUNTS = [
  ["open", "Open"],
  ["warning", "Warning"],
  ["overdue", "Overdue"],
  ["farPast", "Far past"],
  ["unassigned", "Unassigned"],
];

/** Past the deadline in red, close to it in amber; 0 is grey. */
const TONES = {
  warning: "text-brand-orange-ink",
  overdue: "text-danger",
  farPast: "text-danger",
};
const cellTone = (key, count) =>
  count === 0
    ? "text-muted"
    : TONES[key]
      ? `font-semibold ${TONES[key]}`
      : "text-ink";

const th =
  "px-4 py-3 text-[12px] font-semibold tracking-wider text-muted uppercase";
const link = "font-semibold text-brand-navy hover:underline";

function Loading({ label }) {
  return (
    <div className="py-10 text-center text-muted">
      <Spinner label={label} />
    </div>
  );
}

/** "3 of 5" from a department's units, "…" while loading, the server's message on a refusal. */
function availableToday(query) {
  if (query.isError) return query.error.message;
  if (!query.data) return "…";
  const available = query.data.reduce((sum, u) => sum + u.availableCount, 0);
  const total = query.data.reduce((sum, u) => sum + u.memberCount, 0);
  return `${available} of ${total}`;
}

function DepartmentRow({ department, sla, availability }) {
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-4 py-3 font-semibold text-ink">
        {department.name}
      </th>
      {sla.isError ? (
        <td colSpan={COUNTS.length} className="px-4 py-3 text-danger">
          {sla.error.message}
        </td>
      ) : (
        COUNTS.map(([key]) => (
          <td
            key={key}
            className={`px-4 py-3 tabular-nums ${sla.data ? cellTone(key, sla.data[key]) : "text-muted"}`}
          >
            {sla.data ? sla.data[key] : "…"}
          </td>
        ))
      )}
      <td
        className={`px-4 py-3 tabular-nums ${availability.isError ? "text-danger" : "text-ink"}`}
      >
        {availableToday(availability)}
      </td>
      <td className="px-4 py-3">
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          <Link
            to={`/departments/${department.id}/tickets`}
            className={link}
            aria-label={`Work queue of ${department.name}`}
          >
            Work queue
          </Link>
          <Link
            to={`/availability/departments/${department.id}`}
            className={link}
            aria-label={`Availability of ${department.name}`}
          >
            Availability
          </Link>
        </span>
      </td>
    </tr>
  );
}

/**
 * /departments, Super Admin only: tickets, availability and reports across departments, with a
 * department filter (?department=; "All departments" by default). Built from the endpoints a Super
 * Admin may read for any department: GET /api/tickets/sla-summary and
 * GET /api/availability/departments/{id} (one call per department: both need a department), and
 * Reports, whose Super Admin scope is every department (?department= narrows the ready-made ones).
 * Departments come from GET /api/org/departments; nothing is hard-coded.
 */
export default function AllDepartmentsPage() {
  const [params, setParams] = useSearchParams();
  const departments = useOrgDepartments();
  const list = departments.data ?? [];
  const chosenId = params.get("department") ?? "";
  const chosen = list.find((d) => d.id === chosenId) ?? null;
  const shown = chosen ? [chosen] : list;
  const ids = shown.map((d) => d.id);
  const sla = useSlaSummaries(ids);
  const availability = useDepartmentAvailabilities(ids);

  const choose = (id) =>
    setParams(id ? { department: id } : {}, { replace: true });

  if (departments.isLoading) return <Loading label="Loading departments…" />;
  if (departments.isError) {
    return (
      <InlineRetry
        message={departments.error.message}
        onRetry={() => departments.refetch()}
      />
    );
  }

  const reportsLink = chosen
    ? {
        to: `/reports?department=${chosen.id}`,
        state: { departmentName: chosen.name },
      }
    : { to: "/reports" };

  return (
    <div className="space-y-4">
      <PageHeader
        title="All departments"
        description="Open tickets against their deadlines, who is in today, and reports, across departments."
      />

      <div>
        <label
          htmlFor="oversight-department"
          className="block text-xs font-semibold text-muted uppercase"
        >
          Department
        </label>
        <select
          id="oversight-department"
          value={chosen?.id ?? ""}
          onChange={(event) => choose(event.target.value)}
          className="mt-1 h-9 rounded-lg border border-line bg-white px-2 text-sm text-ink"
        >
          <option value="">All departments</option>
          {list.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {list.length === 0 ? (
        <Card className="px-5 py-6 text-sm text-muted">
          There are no active departments yet.
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <CardHeader
            title="Tickets and availability"
            description="Open tickets, each counted once at its highest deadline level."
          />
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Department
                </th>
                {COUNTS.map(([key, label]) => (
                  <th key={key} scope="col" className={th}>
                    {label}
                  </th>
                ))}
                <th scope="col" className={th}>
                  Available today
                </th>
                <th scope="col" className={th}>
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((department, index) => (
                <DepartmentRow
                  key={department.id}
                  department={department}
                  sla={sla[index]}
                  availability={availability[index]}
                />
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Reports"
          description={
            chosen
              ? `The ready-made reports run for ${chosen.name} only.`
              : "Your reports cover every department; group a report by department to compare them."
          }
          actions={
            <Link
              to={reportsLink.to}
              state={reportsLink.state}
              className={`inline-flex items-center gap-1.5 text-sm ${link}`}
            >
              <BarChart3 aria-hidden="true" size={16} />
              {chosen ? `Reports for ${chosen.name}` : "Open reports"}
            </Link>
          }
        />
      </Card>

      {chosen && (
        <section aria-labelledby="oversight-units" className="space-y-3">
          <h2 id="oversight-units" className="text-base font-semibold">
            Units of {chosen.name}
          </h2>
          {availability[0]?.isLoading ? (
            <Loading label="Loading availability…" />
          ) : availability[0]?.isError ? (
            <InlineRetry
              message={availability[0].error.message}
              onRetry={() => availability[0].refetch()}
            />
          ) : availability[0]?.data?.length === 0 ? (
            <p className="text-sm text-muted">No active units.</p>
          ) : (
            availability[0]?.data?.map((unit) => (
              <UnitAvailabilityCard
                key={unit.unitId}
                unit={unit}
                headingLevel="h3"
              />
            ))
          )}
        </section>
      )}
    </div>
  );
}
