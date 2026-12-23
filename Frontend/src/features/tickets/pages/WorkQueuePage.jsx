import { useId, useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { useSession } from "@/features/auth";
import {
  isDepartmentStaff,
  useMyOrganisation,
  useOrgDepartments,
} from "@/features/org";
import useDebouncedValue from "@/shared/hooks/useDebouncedValue";
import usePaging, { useLastPageClamp } from "@/shared/hooks/usePaging";
import { LIST_PAGE_SIZE, SEARCH_DEBOUNCE_MS } from "@/shared/lib/paging";
import { hasAnyRole, ROLES } from "@/shared/lib/roles";
import { Card, PageHeader, Spinner, UnitEyebrow } from "@/shared/ui";
import { STATUS, STATUS_LABELS, TICKET_SORT } from "../api/endpoints.js";
import BulkActions from "../components/BulkActions.jsx";
import MyTasksPanel from "../components/MyTasksPanel.jsx";
import PoolPanel from "../components/PoolPanel.jsx";
import RowActions from "../components/RowActions.jsx";
import SlaSummary from "../components/SlaSummary.jsx";
import TicketTable from "../components/TicketTable.jsx";
import ViewsMenu from "../components/ViewsMenu.jsx";
import {
  AGE_BANDS,
  PRIORITY_OPTIONS,
  readAgeBand,
  readPriority,
} from "../filters.js";
import {
  usePoolCounts,
  useSlaSummary,
  useTicketList,
} from "../hooks/useTickets.js";
import { useMyTaskCount } from "../hooks/useTasks.js";
import { BUILT_IN_VIEWS, filterKey, fromFilter, toFilter } from "../views.js";

const OPEN = "open";
const ALL = "all";
const ASSIGNED = "assigned";
const UNIT = "unit";
const ADMIN = "admin";
const POOL = "pool";
const TASKS = "tasks";

const SORTS = [
  [TICKET_SORT.Newest, "Newest"],
  [TICKET_SORT.LongestWaiting, "Longest waiting since assigned"],
  [TICKET_SORT.RecentlyAssigned, "Most recently assigned"],
  [TICKET_SORT.DueSoonest, "Due soonest"],
];

/**
 * A department's work queue (its staff and Super Admin).
 *
 * Unit members get tabs: "Assigned to me" (view=assigned; the default for a case worker), "All
 * open" for their own unit (the default for unit heads), "Unit pool" (New tickets they may pick,
 * with a count; GET /api/pool, polled every 60 s), "All requests" (?tab=all) for the department's
 * Admin (org/me isAdmin), and "My tasks" (?tab=tasks): tasks given to me on any ticket, with the
 * open count as its badge. The HOD and a Super Admin who are not members get "All requests" alone.
 * "All requests" is every ticket the server lets this person see in the department, whatever its
 * status (the status filter starts at "All statuses"), with a unit filter and a per-row Actions
 * button that offers only what the server allows for that ticket (RowActions). Case workers and
 * Heads of Unit do not get it.
 *
 * Filters go to the server (status or open=true, waitingToStart=true, slaBreached=true,
 * escalated=true, priority, ageBand, sort, "Due soonest" included: sort=due orders every matching
 * ticket), and each page is shown as it comes. "Views" applies a built-in or saved set of filters (../views.js);
 * ticked rows get the bulk actions that fit the tab (Pick, Start work, Resolve, Reassign).
 * Home's cards open a filtered list with ?tab=, ?status=, ?waiting=1, ?overdue=1, ?escalated=1, ?sort= and
 * ?unit= (the unit filter of a department-wide view; a Department Admin asking for a unit that is
 * not their own opens All requests). Priority and age live in the address (?priority=3,
 * ?ageBand=2&open=true: the unit dashboard's bars open them) and clearing one removes it. An age
 * is for open tickets only: choosing one sets the status to Open, and another status clears it.
 * Unit heads (All open), All requests, the HOD and a Super Admin also get the SLA counts;
 * Overdue applies slaBreached, Unassigned shows New tickets (nobody holds a ticket until it leaves New).
 */
export default function WorkQueuePage() {
  const { departmentId } = useParams();
  const { user } = useSession();
  const isSuperAdmin = hasAnyRole(user, [ROLES.SuperAdmin]);
  const org = useMyOrganisation();
  // Every unit of the department: org/me lists only the units I head or work in, but a Super Admin
  // and a Department Admin see (and the pool shows) all of them.
  const adminHere = Boolean(
    org.data?.departments.some((d) => d.id === departmentId && d.isAdmin),
  );
  const needAll = isSuperAdmin || adminHere;
  const allDepartments = useOrgDepartments({ enabled: needAll });

  if (org.isLoading || (needAll && allDepartments.isLoading)) {
    return (
      <div className="py-10 text-center text-muted">
        <Spinner label="Loading…" />
      </div>
    );
  }
  if (!isSuperAdmin && !isDepartmentStaff(org.data, departmentId)) {
    return <Navigate to="/no-access" replace />;
  }

  const mine = org.data?.departments.find((d) => d.id === departmentId);
  const listed = allDepartments.data?.find((d) => d.id === departmentId);
  const department = mine ?? listed;
  const ownUnit = mine?.units.find((unit) => unit.isMember);
  return (
    <WorkQueue
      key={departmentId}
      departmentId={departmentId}
      name={department?.name ?? "Department"}
      units={(listed ?? mine)?.units ?? []}
      ownUnit={ownUnit ?? null}
      isAdmin={Boolean(mine?.isAdmin)}
      startAssigned={Boolean(ownUnit) && !ownUnit.isHead && !isSuperAdmin}
    />
  );
}

function firstTab(asked, tabs, startAssigned) {
  const ids = tabs.map(([id]) => id);
  const wanted =
    asked === "department" ? UNIT : asked === "all" ? ADMIN : asked;
  if (ids.includes(wanted)) return wanted;
  return startAssigned ? ASSIGNED : (ids.find((id) => id !== ASSIGNED) ?? null);
}

function WorkQueue({
  departmentId,
  name,
  units,
  ownUnit,
  isAdmin,
  startAssigned,
}) {
  const tabs = ownUnit
    ? [
        [ASSIGNED, "Assigned to me"],
        [UNIT, "All open"],
        [POOL, "Unit pool"],
        ...(isAdmin ? [[ADMIN, "All requests"]] : []),
        [TASKS, "My tasks"],
      ]
    : [[ADMIN, "All requests"]];
  // The badge: tasks open for me (the server counts them; one row asked for).
  const taskCount = useMyTaskCount({ enabled: Boolean(ownUnit) });
  const openTasks = taskCount.data?.openCount ?? 0;
  // The unit pool is for unit members and heads (ownUnit); only this department's units here.
  // The server counts it per unit (one row asked for, never counted here).
  const poolCounts = usePoolCounts({ enabled: Boolean(ownUnit) });
  const unitIds = new Set(units.map((unit) => unit.id));
  const poolCount = (poolCounts.data?.units ?? [])
    .filter((u) => unitIds.has(u.id))
    .reduce((sum, u) => sum + u.count, 0);
  const [searchParams, setSearchParams] = useSearchParams();
  const priority = readPriority(searchParams.get("priority"));
  const ageBand = readAgeBand(searchParams.get("ageBand"));
  /** Sets (or, for "" / null, removes) address values, keeping the rest. */
  const setParams = (changes) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(changes)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace: true },
    );
  const ageHint = useId();
  const askedUnit = searchParams.get("unit") ?? "";
  const [tab, setTab] = useState(() =>
    isAdmin && askedUnit && askedUnit !== ownUnit?.id
      ? ADMIN
      : firstTab(searchParams.get("tab"), tabs, startAssigned),
  );
  const assigned = tab === ASSIGNED;
  // A case worker or head works in one unit here: the page is that unit's (the Department Admin
  // oversees the department, so their page stays the department's).
  const member = Boolean(ownUnit) && !isAdmin;
  const pooled = tab === POOL;
  const onTasks = tab === TASKS;
  // Department-wide: All requests (the Department Admin's, the HOD's and a Super Admin's).
  const wide = tab === ADMIN;
  const [unitId, setUnitId] = useState(askedUnit);
  // All requests starts at every status; the other tabs at Open. A dashboard link that means open
  // tickets (?tab=department) still opens them on All requests.
  const tabStatus = (id) => (id === ADMIN ? ALL : OPEN);
  const [status, setStatus] = useState(() =>
    ageBand
      ? OPEN
      : (searchParams.get("status") ??
        (searchParams.get("tab") === "department" ? OPEN : tabStatus(tab))),
  );
  const chooseStatus = (value) => {
    setStatus(value);
    if (value !== OPEN && ageBand) setParams({ ageBand: null, open: null });
  };
  const chooseAge = (value) => {
    if (value) setStatus(OPEN);
    setParams(
      value
        ? { ageBand: value, open: "true", status: null }
        : { ageBand: null, open: null },
    );
  };
  const [waiting, setWaiting] = useState(searchParams.get("waiting") === "1");
  const [breached, setBreached] = useState(searchParams.get("overdue") === "1");
  const [escalated, setEscalated] = useState(
    searchParams.get("escalated") === "1",
  );
  const [sortChoice, setSortChoice] = useState(searchParams.get("sort"));
  const sort =
    sortChoice ?? (assigned ? TICKET_SORT.LongestWaiting : TICKET_SORT.Newest);
  const [text, setText] = useState("");
  const search = useDebouncedValue(text.trim(), SEARCH_DEBOUNCE_MS);
  const filtersKey = `${tab}|${unitId}|${status}|${waiting}|${breached}|${escalated}|${priority}|${ageBand}|${sort}|${search}`;
  const paging = usePaging(filtersKey);
  const { page, setPage } = paging;

  const base = assigned
    ? { view: "assigned", departmentId }
    : {
        view: "department",
        departmentId,
        unitId: wide ? unitId || undefined : ownUnit.id,
      };
  const list = useTicketList(
    {
      ...base,
      search,
      open: status === OPEN || ageBand ? true : undefined,
      status: status === OPEN || status === ALL ? undefined : Number(status),
      waitingToStart: waiting || undefined,
      slaBreached: breached || undefined,
      escalated: escalated || undefined,
      priority: priority ? Number(priority) : undefined,
      ageBand: ageBand ? Number(ageBand) : undefined,
      sort: sort === TICKET_SORT.Newest ? undefined : sort,
      page,
      pageSize: LIST_PAGE_SIZE,
    },
    { enabled: !onTasks },
  );
  useLastPageClamp(paging, list.data?.total);

  // Oversight counts: a head for their unit on "All open"; the Admin tab, the HOD and a
  // Super Admin for the whole department.
  const leadsUnit = Boolean(ownUnit?.isHead);
  const showSummary = wide || (tab === UNIT && leadsUnit);
  const summary = useSlaSummary(departmentId, wide ? undefined : ownUnit?.id, {
    enabled: showSummary,
  });

  const items = list.data?.items ?? [];

  // Views: the filters as one object (../views.js), and which view shows now.
  const tabName = {
    [ASSIGNED]: "assigned",
    [UNIT]: "unit",
    [POOL]: "pool",
    [ADMIN]: "admin",
    [TASKS]: "unit",
  };
  const currentFilter = toFilter({
    tab: tabName[tab] ?? "unit",
    unitId: wide ? unitId : "",
    status,
    waiting,
    breached,
    escalated,
    priority,
    ageBand,
    search: text.trim(),
    sort: sortChoice,
  });
  const currentKey = filterKey(currentFilter);
  const builtIns = BUILT_IN_VIEWS.filter((view) => !view.needsUnit || ownUnit);
  const sameAs = (filter) =>
    filterKey(toFilter(fromFilter(filter))) === currentKey;
  const applyView = (filter) => {
    const next = fromFilter(filter);
    const wanted =
      { assigned: ASSIGNED, pool: POOL, admin: ADMIN, unit: UNIT }[next.tab] ??
      UNIT;
    const ids = tabs.map(([id]) => id);
    setTab(ids.includes(wanted) ? wanted : ids.includes(UNIT) ? UNIT : ids[0]);
    setUnitId(next.unitId);
    setStatus(next.status);
    setWaiting(next.waiting);
    setBreached(next.breached);
    setEscalated(next.escalated);
    setParams({
      priority: next.priority,
      ageBand: next.ageBand,
      open: next.ageBand ? "true" : null,
      status: null,
    });
    setText(next.search);
    setSortChoice(next.sort);
  };

  // Ticked rows: kept while the tab and filters stay the same (across pages), cleared otherwise.
  const [selection, setSelection] = useState({ key: "", rows: new Map() });
  const rows = selection.key === filtersKey ? selection.rows : new Map();
  const canReassign = leadsUnit || wide;
  const selectable = !onTasks && (pooled || assigned || canReassign);
  const select = (list, on) =>
    setSelection(() => {
      const next = new Map(rows);
      for (const ticket of list) {
        if (on) next.set(ticket.id, ticket);
        else next.delete(ticket.id);
      }
      return { key: filtersKey, rows: next };
    });
  const clearSelection = () => setSelection({ key: "", rows: new Map() });
  const selectedIds = new Set(rows.keys());
  const total = list.data?.total ?? 0;
  const filtered =
    Boolean(search || priority || ageBand) ||
    status !== tabStatus(tab) ||
    waiting ||
    breached ||
    escalated;
  const unassignedOnly = status === String(STATUS.New);

  const chip = (pressed, onClick, label) => (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`h-8 rounded-full border px-3 text-sm font-semibold ${pressed ? "border-brand-navy bg-brand-navy text-white" : "border-line bg-white text-body hover:border-brand-navy"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      {member ? (
        <PageHeader
          title={`${ownUnit.name} work queue`}
          eyebrow={
            <UnitEyebrow unitName={ownUnit.name} departmentName={name} />
          }
          description={`Tickets for ${ownUnit.name}.`}
        />
      ) : (
        <PageHeader
          title="Work queue"
          eyebrow={name}
          description={`Tickets raised to ${name}.`}
        />
      )}

      {showSummary && (
        <SlaSummary
          query={summary}
          overdueOn={breached}
          unassignedOn={unassignedOnly}
          onOverdue={() => setBreached((on) => !on)}
          onUnassigned={() =>
            setStatus((current) =>
              current === String(STATUS.New) ? OPEN : String(STATUS.New),
            )
          }
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <ViewsMenu
          builtIns={builtIns}
          filterJson={JSON.stringify(currentFilter)}
          matches={sameAs}
          onApply={applyView}
        />
      </div>

      <Card>
        {tabs.length > 0 && (
          <div
            role="tablist"
            aria-label="Which tickets"
            className="flex gap-1 border-b border-line px-3 pt-2"
          >
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  if (id !== tab) chooseStatus(tabStatus(id));
                  setSortChoice(null);
                  clearSelection();
                }}
                className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === id ? "border-brand-orange text-brand-navy" : "border-transparent text-muted hover:text-ink"}`}
              >
                {label}
                {id === POOL && poolCount > 0 && (
                  <span
                    className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-brand-orange px-1.5 text-[12px] leading-5 font-bold text-ink"
                    data-testid="pool-count"
                  >
                    {poolCount}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
                {id === TASKS && openTasks > 0 && (
                  <span
                    className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-brand-orange px-1.5 text-[12px] leading-5 font-bold text-ink"
                    data-testid="my-tasks-count"
                  >
                    {openTasks}
                    <span className="sr-only"> open</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        {selectable && (
          <BulkActions
            tickets={[...rows.values()]}
            pool={pooled}
            mine={assigned}
            canReassign={canReassign}
            onClear={clearSelection}
            onDone={clearSelection}
          />
        )}
        <div key={tab} className="tab-in">
          {onTasks ? (
            <MyTasksPanel />
          ) : pooled ? (
            <PoolPanel
              departmentUnitIds={unitIds}
              fallbackUnitId={ownUnit?.id}
              counts={
                poolCounts.data ?? (poolCounts.isError ? null : undefined)
              }
              selected={selectedIds}
              onSelect={(ticket, on) => select([ticket], on)}
              onSelectAll={(items, on) => select(items, on)}
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-3 px-5 pt-3">
                {/* self-start: the row grows with the Age hint; the box (and its icon) must not. */}
                <div className="relative min-w-56 flex-1 self-start">
                  <Search
                    aria-hidden="true"
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
                  />
                  <input
                    type="search"
                    aria-label="Search by reference, subject or description"
                    placeholder="Reference, subject or description"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    className="h-10 w-full rounded-lg border border-line pr-3 pl-9 text-sm text-ink"
                  />
                </div>
                {wide && (
                  <select
                    aria-label="Unit"
                    value={unitId}
                    onChange={(event) => setUnitId(event.target.value)}
                    className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
                  >
                    <option value="">All units</option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => chooseStatus(event.target.value)}
                  className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
                >
                  <option value={OPEN}>Open</option>
                  <option value={ALL}>All statuses</option>
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Priority"
                  value={priority}
                  onChange={(event) =>
                    setParams({ priority: event.target.value })
                  }
                  className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
                >
                  <option value="">All priorities</option>
                  {PRIORITY_OPTIONS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="flex flex-col gap-0.5">
                  <select
                    aria-label="Age"
                    aria-describedby={ageHint}
                    value={ageBand}
                    onChange={(event) => chooseAge(event.target.value)}
                    className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
                  >
                    <option value="">Any age</option>
                    {AGE_BANDS.map((band) => (
                      <option key={band.id} value={String(band.id)}>
                        {band.label}
                      </option>
                    ))}
                  </select>
                  <span id={ageHint} className="px-1 text-[12px] text-muted">
                    Open tickets only
                  </span>
                </div>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(event) => setSortChoice(event.target.value)}
                  className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
                >
                  {SORTS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
                {chip(
                  waiting,
                  () => setWaiting((on) => !on),
                  "Waiting to start",
                )}
                {chip(breached, () => setBreached((on) => !on), "Overdue")}
                {chip(escalated, () => setEscalated((on) => !on), "Escalated")}
              </div>

              <TicketTable
                queue
                items={items}
                isLoading={list.isLoading}
                error={list.error}
                dimmed={list.isPlaceholderData}
                total={total}
                page={page}
                onPage={setPage}
                selected={selectable ? selectedIds : undefined}
                onSelect={(ticket, on) => select([ticket], on)}
                onSelectAll={(on) => select(items, on)}
                rowActions={
                  wide ? (ticket) => <RowActions ticket={ticket} /> : undefined
                }
                empty={
                  <p className="px-5 py-10 text-center text-sm text-muted">
                    {filtered
                      ? "No tickets match these filters."
                      : assigned
                        ? "Nothing assigned to you is open."
                        : wide
                          ? "No tickets yet. New requests show here as they arrive."
                          : "No open tickets. New requests show here as they arrive."}
                  </p>
                }
              />
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
