import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SESSION_KEY } from "@/features/auth";
import { installFakeApi } from "@/test/fakeApi";
import {
  createTestQueryClient,
  makeUser,
  renderWithProviders,
} from "@/test/render";
import ReportsPage from "./ReportsPage.jsx";

const report = (id, name, extra = {}) => ({
  id,
  name,
  description: null,
  ownerName: "Amaka Obi",
  isMine: true,
  share: "private",
  shareUnitId: null,
  shareDepartmentId: null,
  shareRoles: [],
  definition: { title: null, source: "tickets", mode: "summary" },
  createdAt: "2026-11-18T09:00:00Z",
  updatedAt: null,
  ...extra,
});

const schedule = (id, savedReportId, reportName, extra = {}) => ({
  id,
  savedReportId,
  reportName,
  frequency: "daily",
  weekDay: null,
  dayOfMonth: null,
  sendHour: 8,
  format: "xlsx",
  enabled: true,
  nextRunAt: "2026-11-20T07:00:00Z",
  lastSentAt: null,
  lastStatus: null,
  lastError: null,
  createdAt: "2026-11-18T09:00:00Z",
  updatedAt: null,
  ...extra,
});

const R1_DEFINITION = {
  title: "Tickets by unit",
  source: "tickets",
  mode: "summary",
  preset: "thisMonth",
  from: null,
  to: null,
  groupBy: "unit",
  measures: ["opened", "resolved"],
  // A field this screen does not know still goes back unchanged.
  futureOption: { keep: true },
};

const CATALOGUE = {
  measures: [],
  groupBys: [],
  columns: [],
  leaveColumns: [],
  presets: [
    { key: "today", label: "Today" },
    { key: "last7", label: "Last 7 days" },
    { key: "thisMonth", label: "This month" },
  ],
  dateFields: [],
  charts: [],
  builtIn: [
    {
      code: "R1",
      name: "Tickets by unit",
      description: "Opened and resolved per unit.",
      definition: R1_DEFINITION,
    },
    {
      code: "R2",
      name: "SLA breaches",
      description: "Tickets past their due time.",
      definition: { title: "SLA breaches", mode: "list" },
    },
  ],
};

const RESULT = {
  title: "Tickets by unit",
  source: "tickets",
  mode: "summary",
  chart: "table",
  from: "2026-11-01",
  to: "2026-11-19",
  columns: [
    { key: "group", label: "Unit", type: "text" },
    { key: "opened", label: "Opened", type: "number" },
    { key: "rate", label: "On time", type: "percent" },
  ],
  rows: [["Refund", 1200, 87.5]],
  totals: [null, 1200, 87.5],
  truncated: false,
  generatedAt: "2026-11-19T09:00:00Z",
};

/** What GET /api/reports/saved answers: the scope (mine / shared / both), the search and one page. */
function savedPage(list, { scope, search, page = 1, pageSize = 10 } = {}) {
  const term = (search ?? "").toLowerCase();
  const rows = list
    .filter((r) =>
      scope === "mine" ? r.isMine : scope === "shared" ? !r.isMine : true,
    )
    .filter(
      (r) =>
        !term ||
        [r.name, r.description, r.ownerName].some((v) =>
          (v ?? "").toLowerCase().includes(term),
        ),
    );
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    total: rows.length,
    page,
    pageSize,
  };
}

function renderReports({ route = "/reports", saved, schedules, routes = {} }) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    SESSION_KEY,
    makeUser({ roles: ["Requester", "HeadOfUnit"] }),
  );
  // lists: every GET /api/reports/saved query (kept apart from the changes in sent).
  const state = { saved, schedules, lists: [] };
  const sent = [];
  const api = installFakeApi(queryClient, {
    "GET /api/reports/catalogue": () => [200, CATALOGUE],
    "GET /api/org/me": () => [
      200,
      {
        departments: [
          {
            id: "d-cp",
            code: "CP",
            name: "Contribution Processing",
            isHod: false,
            isAdmin: false,
            units: [
              {
                id: "u-cm",
                code: "CM",
                name: "Contribution Matching",
                isHead: true,
                isMember: true,
              },
            ],
          },
        ],
      },
    ],
    "POST /api/reports/run": (config) => {
      sent.push(["RUN", config.body]);
      return [200, RESULT];
    },
    "POST /api/reports/saved": (config) => {
      sent.push(["SAVE", config.body]);
      const created = report("r-new", config.body.name, {
        description: config.body.description ?? null,
        share: config.body.share,
        shareRoles: config.body.shareRoles ?? [],
        definition: config.body.definition,
      });
      state.saved = [created, ...state.saved];
      return [200, created];
    },
    "GET /api/reports/saved": (config) => {
      state.lists.push(config.params);
      return [200, savedPage(state.saved, config.params)];
    },
    "GET /api/reports/schedules": () => [200, state.schedules],
    "POST /api/reports/schedules": (config) => {
      sent.push(["POST", config.body]);
      const report = state.saved.find(
        (r) => r.id === config.body.savedReportId,
      );
      const created = schedule("s-new", report.id, report.name, {
        ...config.body,
        weekDay: config.body.weekDay ?? null,
        dayOfMonth: config.body.dayOfMonth ?? null,
        nextRunAt: "2026-11-23T08:00:00Z",
      });
      state.schedules = [...state.schedules, created];
      return [200, created];
    },
    "PUT /api/reports/schedules/:id": (config) => {
      sent.push(["PUT", config.pathParams.id, config.body]);
      state.schedules = state.schedules.map((s) =>
        s.id === config.pathParams.id
          ? {
              ...s,
              ...config.body,
              weekDay: config.body.weekDay ?? null,
              dayOfMonth: config.body.dayOfMonth ?? null,
              nextRunAt: config.body.enabled ? "2026-11-20T07:00:00Z" : null,
            }
          : s,
      );
      return [200, state.schedules.find((s) => s.id === config.pathParams.id)];
    },
    "DELETE /api/reports/schedules/:id": (config) => {
      sent.push(["DELETE schedule", config.pathParams.id]);
      state.schedules = state.schedules.filter(
        (s) => s.id !== config.pathParams.id,
      );
      return [200, { message: "Schedule deleted." }];
    },
    "DELETE /api/reports/saved/:id": (config) => {
      sent.push(["DELETE report", config.pathParams.id]);
      state.saved = state.saved.filter((r) => r.id !== config.pathParams.id);
      state.schedules = state.schedules.filter(
        (s) => s.savedReportId !== config.pathParams.id,
      );
      return [200, { message: "Report deleted." }];
    },
    ...routes,
  });
  renderWithProviders(<ReportsPage />, { route, queryClient });
  return { sent, api, state };
}

afterEach(() => vi.restoreAllMocks());

describe("Reports: email schedules", () => {
  it("lists schedules with how often, next send in WAT, the last result and its help", async () => {
    renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units"), report("r-2", "Weekly backlog")],
      schedules: [
        schedule("s-1", "r-1", "My units", {
          lastStatus: "Sent",
          lastSentAt: "2026-11-19T07:00:00Z",
        }),
        schedule("s-2", "r-2", "Weekly backlog", {
          frequency: "weekly",
          weekDay: "Monday",
          sendHour: 9,
          format: "csv",
          enabled: false,
          nextRunAt: null,
          lastStatus: "Skipped",
          lastError: "You have no email address.",
        }),
      ],
    });

    const daily = await screen.findByTestId("schedule-My units");
    expect(daily).toHaveTextContent("Every working day at 08:00");
    expect(daily).toHaveTextContent("Excel");
    expect(daily).toHaveTextContent("Fri 20 Nov 2026, 08:00 WAT");
    expect(daily).toHaveTextContent("Sent");
    expect(
      within(daily).getByRole("switch", { name: "Send My units" }),
    ).toHaveAttribute("aria-checked", "true");

    const weekly = screen.getByTestId("schedule-Weekly backlog");
    expect(weekly).toHaveTextContent("Every Monday at 09:00");
    expect(weekly).toHaveTextContent("CSV");
    expect(weekly).toHaveTextContent("Off");
    expect(weekly).toHaveTextContent("Skipped");
    expect(weekly).toHaveTextContent("You have no email address.");
    expect(
      screen.getByText(
        /Sent to you\. Shows only what you are allowed to see\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /send now/i }),
    ).not.toBeInTheDocument();
  });

  it("adds a monthly schedule and shows the first send from the response", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units"), report("r-2", "Weekly backlog")],
      schedules: [schedule("s-1", "r-1", "My units")],
    });
    await screen.findByTestId("schedule-My units");
    await user.click(screen.getByRole("button", { name: "Add schedule" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    const reportSelect = within(dialog).getByLabelText("Saved report");
    expect(
      within(reportSelect).getByRole("option", {
        name: "My units (already scheduled)",
      }),
    ).toBeDisabled();
    await user.selectOptions(reportSelect, "r-2");
    await user.selectOptions(
      within(dialog).getByLabelText("How often"),
      "monthly",
    );
    expect(
      within(dialog).queryByLabelText("Day of the week"),
    ).not.toBeInTheDocument();
    await user.selectOptions(
      within(dialog).getByLabelText("Day of the month"),
      "5",
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Time (Lagos time)"),
      "7",
    );
    await user.click(within(dialog).getByLabelText("CSV"));
    expect(dialog).toHaveTextContent(
      "The first email goes out at the next scheduled time after you save.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );

    expect(
      await screen.findByText(
        "The first email goes out Mon 23 Nov 2026, 09:00 WAT.",
      ),
    ).toBeInTheDocument();
    expect(sent[0]).toEqual([
      "POST",
      {
        savedReportId: "r-2",
        frequency: "monthly",
        dayOfMonth: 5,
        sendHour: 7,
        format: "csv",
        enabled: true,
        cc: [],
      },
    ]);
    expect(
      await screen.findByTestId("schedule-Weekly backlog"),
    ).toHaveTextContent("Monthly on the 5th at 07:00");
  });

  it("shows the API's message when a save is refused", async () => {
    const user = userEvent.setup();
    renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [],
      routes: {
        "POST /api/reports/schedules": () => [
          409,
          { message: "You have 10 schedules. Delete one first." },
        ],
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Add schedule" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(dialog).getByLabelText("Saved report"),
      "r-1",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "You have 10 schedules. Delete one first.",
    );
  });

  it("edits weekly with the report locked, switches off from the list, and deletes after confirming", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [schedule("s-1", "r-1", "My units")],
    });
    await screen.findByTestId("schedule-My units");

    await user.click(screen.getByRole("button", { name: "Edit My units" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Email schedule: My units",
    });
    expect(within(dialog).getByLabelText("Saved report")).toBeDisabled();
    await user.selectOptions(
      within(dialog).getByLabelText("How often"),
      "weekly",
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Day of the week"),
      "Wednesday",
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent[0]).toEqual([
        "PUT",
        "s-1",
        {
          savedReportId: "r-1",
          frequency: "weekly",
          weekDay: "Wednesday",
          sendHour: 8,
          format: "xlsx",
          enabled: true,
          cc: [],
        },
      ]),
    );
    expect(
      await screen.findByText("Every Wednesday at 08:00"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Send My units" }));
    await waitFor(() =>
      expect(sent[1]).toEqual([
        "PUT",
        "s-1",
        expect.objectContaining({ enabled: false, weekDay: "Wednesday" }),
      ]),
    );
    expect(
      await screen.findByText(
        "Switched off. Nothing will be sent until you switch it on.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete My units" }));
    const confirm = await screen.findByRole("dialog", {
      name: "Delete the email for My units?",
    });
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Schedule deleted.")).toBeInTheDocument();
    expect(sent[2]).toEqual(["DELETE schedule", "s-1"]);
    expect(await screen.findByText(/No report emails yet/)).toBeInTheDocument();
  });
});

describe("Reports: saved reports", () => {
  it("“Email me this report” opens the add dialog with the report chosen, or the existing schedule", async () => {
    const user = userEvent.setup();
    renderReports({
      saved: [
        report("r-1", "My units"),
        report("r-2", "Shared backlog", {
          isMine: false,
          ownerName: "Tunde Ade",
        }),
      ],
      schedules: [schedule("s-1", "r-1", "My units")],
    });
    await user.click(
      await screen.findByRole("tab", { name: "Shared with me" }),
    );
    const shared = await screen.findByTestId("report-Shared backlog");
    expect(shared).toHaveTextContent("Tunde Ade");
    expect(
      within(shared).queryByRole("button", { name: /Delete/ }),
    ).not.toBeInTheDocument();
    await user.click(
      within(shared).getByRole("button", { name: /Email me this report/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    expect(within(dialog).getByLabelText("Saved report")).toHaveValue("r-2");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("tab", { name: "Mine" }));
    const mine = await screen.findByTestId("report-My units");
    expect(mine).toHaveTextContent("Every working day at 08:00");
    await user.click(
      within(mine).getByRole("button", { name: /Change email/ }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Email schedule: My units" }),
    ).toBeInTheDocument();
  });

  it("deleting a saved report refreshes the schedules too", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      saved: [report("r-1", "My units")],
      schedules: [schedule("s-1", "r-1", "My units")],
    });
    const row = await screen.findByTestId("report-My units");
    await user.click(
      within(row).getByRole("button", { name: "Delete My units" }),
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Delete My units?",
    });
    await user.click(
      within(confirm).getByRole("button", { name: "Delete report" }),
    );
    expect(await screen.findByText("Report deleted.")).toBeInTheDocument();
    expect(sent).toEqual([["DELETE report", "r-1"]]);

    await user.click(screen.getByRole("tab", { name: "Schedules" }));
    expect(await screen.findByText(/No report emails yet/)).toBeInTheDocument();
  });

  it("downloads a saved report as Excel", async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => "blob:report");
    URL.revokeObjectURL = vi.fn();
    const clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
      function click() {
        clicked.push(this.download);
      },
    );
    const formats = [];
    renderReports({
      saved: [report("r-1", "My units")],
      schedules: [],
      routes: {
        "POST /api/reports/saved/:id/export": (config) => {
          formats.push(config.params.format);
          return [
            200,
            new Blob(["x"]),
            {
              "content-disposition":
                'attachment; filename="My units 2026-11-19.xlsx"',
            },
          ];
        },
      },
    });
    await user.click(
      await screen.findByRole("button", {
        name: "Download My units as Excel",
      }),
    );
    expect(
      await screen.findByText("My units 2026-11-19.xlsx downloaded."),
    ).toBeInTheDocument();
    expect(formats).toEqual(["xlsx"]);
    expect(clicked).toEqual(["My units 2026-11-19.xlsx"]);
  });
});

describe("Reports: ready-made reports", () => {
  it("shows the catalogue's cards and runs a definition unchanged, then with other dates", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({ saved: [], schedules: [] });
    const card = await screen.findByTestId("builtin-R1");
    expect(card).toHaveTextContent("Tickets by unit");
    expect(card).toHaveTextContent("Opened and resolved per unit.");
    expect(screen.getByTestId("builtin-R2")).toHaveTextContent(
      "Tickets past their due time.",
    );

    await user.click(
      within(card).getByRole("button", { name: "Run Tickets by unit" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Tickets by unit",
    });
    expect(await within(dialog).findByText("Refund")).toBeInTheDocument();
    expect(within(dialog).getAllByText("1,200")).toHaveLength(2);
    expect(within(dialog).getAllByText("87.5%")).toHaveLength(2);
    expect(within(dialog).getByText("Total")).toBeInTheDocument();
    expect(sent[0]).toEqual(["RUN", R1_DEFINITION]);

    const dates = within(dialog).getByLabelText("Dates (Lagos time)");
    expect(dates).toHaveValue("thisMonth");
    await user.selectOptions(dates, "last7");
    await waitFor(() =>
      expect(sent[1]).toEqual([
        "RUN",
        { ...R1_DEFINITION, preset: "last7", from: null, to: null },
      ]),
    );

    await user.selectOptions(dates, "custom");
    await user.click(
      within(dialog).getByRole("button", { name: "Apply dates" }),
    );
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Choose both dates.",
    );
    await user.type(within(dialog).getByLabelText("From"), "2026-10-01");
    await user.type(within(dialog).getByLabelText("To"), "2026-10-31");
    await user.click(
      within(dialog).getByRole("button", { name: "Apply dates" }),
    );
    await waitFor(() =>
      expect(sent[2]).toEqual([
        "RUN",
        {
          ...R1_DEFINITION,
          preset: null,
          from: "2026-10-01",
          to: "2026-10-31",
        },
      ]),
    );
  });

  it("?department= (All departments) runs the ready-made reports for that department only", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      route: "/reports?department=d-cp",
      saved: [],
      schedules: [],
    });
    const banner = await screen.findByTestId("report-department");
    expect(banner).toHaveTextContent(
      "Ready-made reports run for one department only.",
    );
    expect(
      within(banner).getByRole("link", { name: "Show every department" }),
    ).toHaveAttribute("href", "/reports");
    const card = await screen.findByTestId("builtin-R1");
    await user.click(
      within(card).getByRole("button", { name: "Run Tickets by unit" }),
    );
    await screen.findByRole("dialog", { name: "Tickets by unit" });
    expect(sent[0]).toEqual([
      "RUN",
      { ...R1_DEFINITION, departmentId: "d-cp" },
    ]);
  });

  it("downloads what is on screen through POST /api/reports/export", async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => "blob:report");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const exports = [];
    renderReports({
      saved: [],
      schedules: [],
      routes: {
        "POST /api/reports/export": (config) => {
          exports.push([config.params.format, config.body]);
          return [
            200,
            new Blob(["x"]),
            { "content-disposition": 'attachment; filename="R1.csv"' },
          ];
        },
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run Tickets by unit" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Tickets by unit",
    });
    await user.selectOptions(
      within(dialog).getByLabelText("Dates (Lagos time)"),
      "today",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Download CSV" }),
    );
    expect(await screen.findByText("R1.csv downloaded.")).toBeInTheDocument();
    expect(exports).toEqual([
      ["csv", { ...R1_DEFINITION, preset: "today", from: null, to: null }],
    ]);
  });

  it("saves the run as my report, shared with roles", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({ saved: [], schedules: [] });
    await user.click(
      await screen.findByRole("button", { name: "Run Tickets by unit" }),
    );
    const run = await screen.findByRole("dialog", { name: "Tickets by unit" });
    await within(run).findByText("Refund");
    await user.click(
      within(run).getByRole("button", { name: "Save as my report" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Save as my report",
    });
    expect(within(dialog).getByLabelText("Name")).toHaveValue(
      "Tickets by unit",
    );
    expect(await within(dialog).findByLabelText("My unit")).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("Selected roles"));
    await user.click(
      within(dialog).getByRole("button", { name: "Save report" }),
    );
    expect(within(dialog).getByText("Choose at least one role.")).toBeVisible();
    await user.click(within(dialog).getByLabelText("Head of Department"));
    await user.click(
      within(dialog).getByRole("button", { name: "Save report" }),
    );
    expect(
      await screen.findByText("It is in your saved reports."),
    ).toBeInTheDocument();
    expect(sent.find(([kind]) => kind === "SAVE")).toEqual([
      "SAVE",
      {
        name: "Tickets by unit",
        description: "Opened and resolved per unit.",
        definition: R1_DEFINITION,
        share: "roles",
        shareRoles: ["HOD"],
      },
    ]);
  });

  it("“Save and email me this” saves the report, then opens the schedule dialog with it chosen", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({ saved: [], schedules: [] });
    const card = await screen.findByTestId("builtin-R2");
    await user.click(
      within(card).getByRole("button", { name: /Save and email me this/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Save as my report",
    });
    await user.click(await within(dialog).findByLabelText("My unit"));
    await user.click(
      within(dialog).getByRole("button", { name: "Save and set up email" }),
    );

    const schedule = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    expect(within(schedule).getByLabelText("Saved report")).toHaveValue(
      "r-new",
    );
    expect(sent[0]).toEqual([
      "SAVE",
      {
        name: "SLA breaches",
        description: "Tickets past their due time.",
        definition: { title: "SLA breaches", mode: "list" },
        share: "unit",
        shareUnitId: "u-cm",
      },
    ]);
    await user.click(
      within(schedule).getByRole("button", { name: "Add schedule" }),
    );
    expect(
      await screen.findByText(/The first email goes out/),
    ).toBeInTheDocument();
    expect(sent[1]).toEqual([
      "POST",
      expect.objectContaining({ savedReportId: "r-new", frequency: "daily" }),
    ]);
  });
});

describe("Reports: run view, charts and saved-report changes", () => {
  const CHART_RESULT = {
    ...RESULT,
    chart: "bar",
    columns: [
      { key: "unit", label: "Unit", type: "text" },
      { key: "count", label: "Count", type: "number" },
      { key: "avg", label: "Average time", type: "hours" },
    ],
    rows: [
      ["IT Support", 12, 4.25],
      ["Refund", 28, 2],
    ],
    totals: ["Total", 40, 3],
    truncated: true,
  };

  it("draws the chart above the table, with a switch for the table only", async () => {
    const user = userEvent.setup();
    renderReports({
      saved: [],
      schedules: [],
      routes: { "POST /api/reports/run": () => [200, CHART_RESULT] },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run Tickets by unit" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Tickets by unit",
    });
    const chart = await within(dialog).findByRole("img", {
      name: /Bar chart: Count by Unit/,
    });
    expect(
      within(chart).getByLabelText("Refund, Count: 28"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("cell", { name: "IT Support" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("4.3 h")).toBeInTheDocument();
    expect(within(dialog).getByText("40")).toBeInTheDocument();
    expect(within(dialog).getByText(/Run at 10:00/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Showing the first rows only. Download the file for the full list.",
      ),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("switch", { name: "Table only" }),
    );
    expect(within(dialog).queryByRole("img")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("cell", { name: "IT Support" }),
    ).toBeInTheDocument();
  });

  it("says when nothing was found", async () => {
    const user = userEvent.setup();
    renderReports({
      saved: [],
      schedules: [],
      routes: {
        "POST /api/reports/run": () => [
          200,
          { ...RESULT, rows: [], totals: null },
        ],
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run Tickets by unit" }),
    );
    expect(
      await screen.findByText("Nothing found for this period."),
    ).toBeInTheDocument();
  });

  it("runs a saved report by id; the owner keeps new dates with Save changes", async () => {
    const user = userEvent.setup();
    const runs = [];
    const puts = [];
    const mine = report("r-1", "My units", {
      share: "unit",
      shareUnitId: "u-cm",
      definition: R1_DEFINITION,
    });
    renderReports({
      saved: [mine],
      schedules: [],
      routes: {
        "POST /api/reports/saved/:id/run": (config) => {
          runs.push(config.pathParams.id);
          return [200, RESULT];
        },
        "PUT /api/reports/saved/:id": (config) => {
          puts.push([config.pathParams.id, config.body]);
          return [200, { ...mine, definition: config.body.definition }];
        },
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run My units" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "My units" });
    await within(dialog).findByText("Refund");
    expect(runs).toEqual(["r-1"]);
    expect(
      within(dialog).queryByRole("button", { name: "Save changes" }),
    ).not.toBeInTheDocument();

    await user.selectOptions(
      within(dialog).getByLabelText("Dates (Lagos time)"),
      "last7",
    );
    await user.click(
      await within(dialog).findByRole("button", { name: "Save changes" }),
    );
    expect(
      await screen.findByText("The new dates are saved with the report."),
    ).toBeInTheDocument();
    expect(puts).toEqual([
      [
        "r-1",
        {
          name: "My units",
          definition: {
            ...R1_DEFINITION,
            title: "My units",
            preset: "last7",
            from: null,
            to: null,
          },
          share: "unit",
          shareUnitId: "u-cm",
        },
      ],
    ]);
  });

  it("a report shared with me has no Edit, Delete or Save changes", async () => {
    const user = userEvent.setup();
    renderReports({
      saved: [
        report("r-2", "Their report", {
          isMine: false,
          ownerName: "Tunde Ade",
        }),
      ],
      schedules: [],
      routes: { "POST /api/reports/saved/:id/run": () => [200, RESULT] },
    });
    await user.click(
      await screen.findByRole("tab", { name: "Shared with me" }),
    );
    const row = await screen.findByTestId("report-Their report");
    expect(within(row).queryByRole("button", { name: /Edit/ })).toBeNull();
    expect(within(row).queryByRole("button", { name: /Delete/ })).toBeNull();
    await user.click(
      within(row).getByRole("button", { name: "Run Their report" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Their report" });
    await within(dialog).findByText("Refund");
    await user.selectOptions(
      within(dialog).getByLabelText("Dates (Lagos time)"),
      "today",
    );
    expect(
      within(dialog).queryByRole("button", { name: "Save changes" }),
    ).not.toBeInTheDocument();
  });

  it("a saved report that answers 404 refreshes the list", async () => {
    const user = userEvent.setup();
    const { state } = renderReports({
      saved: [report("r-1", "Gone report")],
      schedules: [],
      routes: {
        "POST /api/reports/saved/:id/run": () => {
          state.saved = [];
          return [404, { message: "Report not found." }];
        },
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run Gone report" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Gone report" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Report not found.",
    );
    await waitFor(() =>
      expect(
        screen.queryByTestId("report-Gone report"),
      ).not.toBeInTheDocument(),
    );
  });

  it("edits the name and who can see it (PUT), keeping the definition", async () => {
    const user = userEvent.setup();
    const puts = [];
    const mine = report("r-1", "My units", { definition: R1_DEFINITION });
    renderReports({
      saved: [mine],
      schedules: [],
      routes: {
        "PUT /api/reports/saved/:id": (config) => {
          puts.push(config.body);
          return [
            200,
            { ...mine, name: config.body.name, share: "department" },
          ];
        },
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Edit My units" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Edit My units" });
    const name = within(dialog).getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Unit totals");
    await user.click(await within(dialog).findByLabelText("My department"));
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    expect(
      await screen.findByText("Your changes are saved."),
    ).toBeInTheDocument();
    expect(puts).toEqual([
      {
        name: "Unit totals",
        definition: { ...R1_DEFINITION, title: "Unit totals" },
        share: "department",
        shareDepartmentId: "d-cp",
      },
    ]);
  });

  it("shows a plain message when reports are not for this role (403)", async () => {
    renderReports({
      saved: [],
      schedules: [],
      routes: {
        "GET /api/reports/catalogue": () => [
          403,
          { message: "Reports are for unit heads." },
        ],
        "GET /api/reports/saved": () => [
          403,
          { message: "Reports are for unit heads." },
        ],
      },
    });
    expect(
      await screen.findByRole("heading", {
        name: "Reports are not available for your role.",
      }),
    ).toBeInTheDocument();
  });
});

describe("Reports: performance", () => {
  it("lists a new ready-made report from the catalogue; percent cells read 87% and - when empty", async () => {
    const user = userEvent.setup();
    const team = {
      code: "R10",
      name: "Team performance",
      description: "Each case worker's work and response.",
      definition: { title: "Team performance", groupBy: "person" },
    };
    renderReports({
      saved: [],
      schedules: [],
      routes: {
        "GET /api/reports/catalogue": () => [
          200,
          { ...CATALOGUE, builtIn: [...CATALOGUE.builtIn, team] },
        ],
        "POST /api/reports/run": () => [
          200,
          {
            ...RESULT,
            title: "Team performance",
            columns: [
              { key: "group", label: "Person", type: "text" },
              { key: "count", label: "Tickets", type: "number" },
              {
                key: "firstResponseMetPercent",
                label: "Responded in time %",
                type: "percent",
              },
              {
                key: "firstResponseMissed",
                label: "No response in time",
                type: "number",
              },
              { key: "reopenedPercent", label: "Reopened %", type: "percent" },
            ],
            rows: [
              ["Chidi One", 12, 87, 1, null],
              ["Cara Three", 0, null, 0, null],
            ],
            totals: null,
          },
        ],
      },
    });
    const card = await screen.findByTestId("builtin-R10");
    expect(card).toHaveTextContent("Team performance");
    await user.click(
      within(card).getByRole("button", { name: "Run Team performance" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Team performance",
    });
    const chidi = (await within(dialog).findByText("Chidi One")).closest("tr");
    expect(within(chidi).getByText("87%")).toBeInTheDocument();
    expect(within(chidi).getByText("-")).toBeInTheDocument();
    const cara = within(dialog).getByText("Cara Three").closest("tr");
    expect(within(cara).getAllByText("-")).toHaveLength(2);
  });
});

describe("Reports: custom weekdays and people copied", () => {
  const PEOPLE = [
    {
      displayName: "Amaka Obi",
      email: "amaka.obi@accesspensions.com",
      jobTitle: "Officer",
      department: "Contribution Processing",
    },
    { displayName: "Bola Ade", email: "bola.ade@accesspensions.com" },
  ];
  const searchRoute = (searches) => ({
    "GET /api/reports/recipients/search": (config) => {
      searches.push(config.params?.query);
      return [200, PEOPLE];
    },
  });
  const openAdd = async (user) => {
    await user.click(
      await screen.findByRole("button", { name: "Add schedule" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    await user.selectOptions(
      within(dialog).getByLabelText("Saved report"),
      "r-1",
    );
    return dialog;
  };

  it("custom needs at least one weekday, then sends the days in week order", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [],
    });
    const dialog = await openAdd(user);
    await user.selectOptions(
      within(dialog).getByLabelText("How often"),
      "custom",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );
    expect(
      within(dialog).getByText("Choose at least one weekday."),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);

    await user.click(within(dialog).getByRole("checkbox", { name: "Friday" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Monday" }));
    expect(
      within(dialog).queryByText("Choose at least one weekday."),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );
    await screen.findByText(/The first email goes out/);
    expect(sent[0]).toEqual([
      "POST",
      expect.objectContaining({
        frequency: "custom",
        weekDays: ["Monday", "Friday"],
        cc: [],
      }),
    ]);
    expect(sent[0][1]).not.toHaveProperty("weekDay");
    expect(await screen.findByTestId("schedule-My units")).toHaveTextContent(
      "Mon, Fri at 08:00",
    );
  });

  it("copies people found in the directory: add, no duplicates, remove", async () => {
    const user = userEvent.setup();
    const searches = [];
    const { sent } = renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [],
      routes: searchRoute(searches),
    });
    const dialog = await openAdd(user);
    const input = within(dialog).getByLabelText(/Copy to/);

    await user.type(input, "a");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(searches).toEqual([]); // one character: not searched
    await user.type(input, "m");
    const results = await within(dialog).findByRole("list", {
      name: "Search results",
    });
    expect(searches).toEqual(["am"]);
    await user.click(
      within(results).getByRole("button", { name: /Amaka Obi/ }),
    );

    const chip = within(dialog).getByTestId("cc-amaka.obi@accesspensions.com");
    expect(chip).toHaveAttribute("title", "amaka.obi@accesspensions.com");
    expect(input).toHaveValue("");

    // Amaka is chosen: the same search offers only Bola.
    await user.type(input, "am");
    const again = await within(dialog).findByRole("list", {
      name: "Search results",
    });
    expect(
      within(again).queryByRole("button", { name: /Amaka Obi/ }),
    ).not.toBeInTheDocument();
    await user.click(within(again).getByRole("button", { name: /Bola Ade/ }));

    await user.click(
      within(dialog).getByRole("button", { name: "Remove Amaka Obi" }),
    );
    expect(
      within(dialog).queryByTestId("cc-amaka.obi@accesspensions.com"),
    ).not.toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );
    await screen.findByText(/The first email goes out/);
    expect(sent[0][1].cc).toEqual([
      { name: "Bola Ade", email: "bola.ade@accesspensions.com" },
    ]);
  });

  it("stops at 10 people", async () => {
    const user = userEvent.setup();
    const nine = Array.from({ length: 9 }, (_, i) => ({
      name: `Person ${i + 1}`,
      email: `person${i + 1}@accesspensions.com`,
    }));
    renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [schedule("s-1", "r-1", "My units", { cc: nine })],
      routes: searchRoute([]),
    });
    await user.click(
      await screen.findByRole("button", { name: "Edit My units" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).queryByText("You can copy up to 10 people."),
    ).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Copy to/), "bo");
    await user.click(
      await within(dialog).findByRole("button", { name: /Bola Ade/ }),
    );
    expect(
      within(dialog).getByText("You can copy up to 10 people."),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Copy to/)).not.toBeInTheDocument();
    expect(
      within(dialog).getAllByRole("button", { name: /^Remove / }),
    ).toHaveLength(10);
  });

  it("says plainly when the directory cannot be searched (503)", async () => {
    const user = userEvent.setup();
    renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [],
      routes: {
        "GET /api/reports/recipients/search": () => [
          503,
          { message: "Directory unavailable." },
        ],
      },
    });
    const dialog = await openAdd(user);
    await user.type(within(dialog).getByLabelText(/Copy to/), "amaka");
    expect(
      await within(dialog).findByText(
        "The staff directory could not be searched right now. Try again.",
        {},
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
  });

  it("shows a custom schedule's days and copies, warns when a copy failed, and prefills the edit", async () => {
    const user = userEvent.setup();
    const cc = [
      { name: "Amaka Obi", email: "amaka.obi@accesspensions.com" },
      { name: "Bola Ade", email: "bola.ade@accesspensions.com" },
    ];
    const { sent } = renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [
        schedule("s-1", "r-1", "My units", {
          frequency: "custom",
          weekDays: ["Monday", "Wednesday", "Friday"],
          sendHour: 17,
          cc,
          lastStatus: "Sent",
          lastSentAt: "2026-11-19T16:00:00Z",
          lastError: "Could not send a copy to bola.ade@accesspensions.com.",
        }),
      ],
    });
    const row = await screen.findByTestId("schedule-My units");
    expect(row).toHaveTextContent("Mon, Wed, Fri at 17:00");
    const copied = within(row).getByTestId("copied-to");
    expect(copied).toHaveTextContent("Copied to 2 people");
    expect(copied).toHaveAttribute("title", "Amaka Obi, Bola Ade");
    expect(within(row).getByTestId("copy-warning")).toHaveTextContent(
      "Could not send a copy to bola.ade@accesspensions.com.",
    );

    await user.click(screen.getByRole("button", { name: "Edit My units" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("How often")).toHaveValue("custom");
    for (const [day, on] of [
      ["Monday", true],
      ["Tuesday", false],
      ["Wednesday", true],
      ["Thursday", false],
      ["Friday", true],
    ])
      expect(within(dialog).getByRole("checkbox", { name: day }).checked).toBe(
        on,
      );
    expect(within(dialog).getByLabelText("Time (Lagos time)")).toHaveValue(
      "17",
    );
    expect(
      within(dialog).getByTestId("cc-amaka.obi@accesspensions.com"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByTestId("cc-bola.ade@accesspensions.com"),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      "PUT",
      "s-1",
      expect.objectContaining({
        frequency: "custom",
        weekDays: ["Monday", "Wednesday", "Friday"],
        sendHour: 17,
        cc,
      }),
    ]);
  });

  it("a weekday message from the server shows under the days", async () => {
    const user = userEvent.setup();
    renderReports({
      route: "/reports?tab=schedules",
      saved: [report("r-1", "My units")],
      schedules: [],
      routes: {
        "POST /api/reports/schedules": () => [
          400,
          { message: "Weekdays must be Monday to Friday." },
        ],
      },
    });
    const dialog = await openAdd(user);
    await user.selectOptions(
      within(dialog).getByLabelText("How often"),
      "custom",
    );
    await user.click(within(dialog).getByRole("checkbox", { name: "Monday" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Add schedule" }),
    );
    const message = await within(dialog).findByText(
      "Weekdays must be Monday to Friday.",
    );
    expect(message).toHaveAttribute("id", "schedule-days-error");
  });
});

describe("Reports: daily team report", () => {
  it("“Email me this every working day” saves R12, then opens the schedule as daily at 17:00", async () => {
    const user = userEvent.setup();
    const { sent } = renderReports({
      saved: [],
      schedules: [],
      routes: {
        "GET /api/reports/catalogue": () => [
          200,
          {
            ...CATALOGUE,
            builtIn: [
              ...CATALOGUE.builtIn,
              {
                code: "R12",
                name: "Daily team report",
                description: "Each person and their day.",
                definition: { title: "Daily team report", mode: "summary" },
              },
            ],
          },
        ],
      },
    });
    const card = await screen.findByTestId("builtin-R12");
    expect(
      within(screen.getByTestId("builtin-R1")).queryByRole("button", {
        name: "Email me this every working day",
      }),
    ).not.toBeInTheDocument();
    await user.click(
      within(card).getByRole("button", {
        name: "Email me this every working day",
      }),
    );
    const save = await screen.findByRole("dialog", {
      name: "Save as my report",
    });
    await user.click(await within(save).findByLabelText("My unit"));
    await user.click(
      within(save).getByRole("button", { name: "Save and set up email" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    expect(within(dialog).getByLabelText("Saved report")).toHaveValue("r-new");
    expect(within(dialog).getByLabelText("How often")).toHaveValue("daily");
    expect(within(dialog).getByLabelText("Time (Lagos time)")).toHaveValue(
      "17",
    );
    expect(sent[0][0]).toBe("SAVE");
  });
});

describe("Reports: links from the unit dashboard, and Show as chart", () => {
  it("?report=R2&action=save opens Save as my report for that ready-made report, once", async () => {
    renderReports({
      route: "/reports?report=R2&action=save",
      saved: [],
      schedules: [],
    });
    const dialog = await screen.findByRole("dialog", {
      name: "Save as my report",
    });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("SLA breaches");
  });

  it("?report=R2&action=schedule saves it, then opens the schedule dialog with it chosen", async () => {
    const user = userEvent.setup();
    renderReports({
      route: "/reports?report=R2&action=schedule",
      saved: [],
      schedules: [],
    });
    const save = await screen.findByRole("dialog", {
      name: "Save as my report",
    });
    await user.click(await within(save).findByLabelText("My unit"));
    await user.click(
      within(save).getByRole("button", { name: "Save and set up email" }),
    );
    const schedule = await screen.findByRole("dialog", {
      name: "Email me a report",
    });
    expect(within(schedule).getByLabelText("Saved report")).toHaveValue(
      "r-new",
    );
  });

  it("a table grouped by person offers Show as chart, with Resolved and Within time to choose", async () => {
    const user = userEvent.setup();
    renderReports({
      saved: [],
      schedules: [],
      routes: {
        "GET /api/reports/catalogue": () => [
          200,
          {
            ...CATALOGUE,
            builtIn: [
              {
                code: "R10",
                name: "Team performance",
                description: "Per person.",
                definition: {
                  title: "Team performance",
                  mode: "summary",
                  groupBy: "assignee",
                },
              },
            ],
          },
        ],
        "POST /api/reports/run": () => [
          200,
          {
            ...RESULT,
            title: "Team performance",
            columns: [
              { key: "group", label: "Assignee", type: "text" },
              { key: "opened", label: "Assigned", type: "number" },
              { key: "rate", label: "Within time %", type: "percent" },
              { key: "resolved", label: "Resolved", type: "number" },
            ],
            rows: [
              ["Chidi One", 6, 80, 5],
              ["Hope Head", 2, null, 1],
            ],
            totals: [null, 8, 80, 6],
          },
        ],
      },
    });
    const card = await screen.findByTestId("builtin-R10");
    await user.click(
      within(card).getByRole("button", { name: "Run Team performance" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Team performance",
    });
    await within(dialog).findByText("Chidi One");
    expect(within(dialog).queryByRole("img")).not.toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("switch", { name: "Show as chart" }),
    );
    const measure = within(dialog).getByLabelText("Chart");
    expect(
      within(measure)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Resolved", "Within time %", "Assigned"]);
    expect(within(dialog).getByRole("img")).toHaveAccessibleName(
      /Resolved by Assignee/,
    );
    await user.selectOptions(measure, "Within time %");
    expect(within(dialog).getByRole("img")).toHaveAccessibleName(
      /Within time % by Assignee/,
    );
  });
});

describe("Reports: saved reports, paged on the server", () => {
  it("Mine and Shared with me each ask with their scope, 10 a page, with their own search and pager", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 23 }, (_, i) =>
      report(`r-${i + 1}`, `Mine ${i + 1}`),
    );
    const { state } = renderReports({
      saved: [
        ...many,
        report("x-1", "Their backlog", {
          isMine: false,
          ownerName: "Tunde Ade",
        }),
      ],
      schedules: [],
    });
    const mine = await screen.findByTestId("saved-mine");
    expect(screen.getByRole("tab", { name: "Mine" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await within(mine).findByTestId("pager-summary")).toHaveTextContent(
      "Showing 1-10 of 23",
    );
    expect(state.lists).toContainEqual({
      scope: "mine",
      page: 1,
      pageSize: 10,
    });

    await user.click(within(mine).getByRole("button", { name: "Page 3" }));
    expect(
      await within(mine).findByTestId("report-Mine 21"),
    ).toBeInTheDocument();
    expect(within(mine).getByTestId("pager-summary")).toHaveTextContent(
      "Showing 21-23 of 23",
    );

    // Search goes to the server and back to page 1.
    await user.type(
      within(mine).getByLabelText("Search saved reports"),
      "Mine 2",
    );
    await waitFor(() =>
      expect(state.lists.at(-1)).toEqual({
        scope: "mine",
        search: "Mine 2",
        page: 1,
        pageSize: 10,
      }),
    );

    // The other tab: its own call, search and pager; the address keeps it.
    await user.click(screen.getByRole("tab", { name: "Shared with me" }));
    const shared = await screen.findByTestId("saved-shared");
    expect(
      await within(shared).findByTestId("report-Their backlog"),
    ).toBeInTheDocument();
    expect(within(shared).getByLabelText("Search saved reports")).toHaveValue(
      "",
    );
    expect(within(shared).getByTestId("pager-summary")).toHaveTextContent(
      "Showing 1-1 of 1",
    );
    expect(state.lists.at(-1)).toEqual({
      scope: "shared",
      page: 1,
      pageSize: 10,
    });
  });

  it("?saved=shared opens on Shared with me", async () => {
    renderReports({
      route: "/reports?saved=shared",
      saved: [
        report("x-1", "Their backlog", {
          isMine: false,
          ownerName: "Tunde Ade",
        }),
      ],
      schedules: [],
    });
    expect(await screen.findByTestId("saved-shared")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Shared with me" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("Reports: the result table, 10 rows a page", () => {
  /** 25 units: "Unit 01" opened 1 ticket ... "Unit 25" opened 25. */
  const BIG = {
    ...RESULT,
    rows: Array.from({ length: 25 }, (_, i) => [
      `Unit ${String(i + 1).padStart(2, "0")}`,
      i + 1,
      50,
    ]),
    totals: [null, 325, 50],
  };

  async function openBig(routes = {}) {
    const user = userEvent.setup();
    renderReports({
      saved: [],
      schedules: [],
      routes: { "POST /api/reports/run": () => [200, BIG], ...routes },
    });
    await user.click(
      await screen.findByRole("button", { name: "Run Tickets by unit" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Tickets by unit",
    });
    await within(dialog).findByText("Unit 01");
    const bodyRows = () =>
      within(within(dialog).getByTestId("report-table"))
        .getAllByRole("row")
        .slice(1, -1)
        .map((tr) => tr.firstChild.textContent);
    return { user, dialog, bodyRows };
  }

  it("shows 10 rows a page with the pager; the totals are the whole result's", async () => {
    const { user, dialog, bodyRows } = await openBig();
    expect(bodyRows()).toHaveLength(10);
    expect(bodyRows()[0]).toBe("Unit 01");
    expect(within(dialog).getByTestId("pager-summary")).toHaveTextContent(
      "Showing 1-10 of 25",
    );
    expect(within(dialog).getByText("325")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Page 3" }));
    expect(bodyRows()).toEqual([
      "Unit 21",
      "Unit 22",
      "Unit 23",
      "Unit 24",
      "Unit 25",
    ]);
  });

  it("the search looks through every loaded row, not just the page, and the pager counts the matches", async () => {
    const { user, dialog, bodyRows } = await openBig();
    await user.type(
      within(dialog).getByLabelText("Search the results"),
      "unit 2",
    );
    await waitFor(() =>
      expect(bodyRows()).toEqual([
        "Unit 20",
        "Unit 21",
        "Unit 22",
        "Unit 23",
        "Unit 24",
        "Unit 25",
      ]),
    );
    expect(within(dialog).getByTestId("pager-summary")).toHaveTextContent(
      "Showing 1-6 of 6",
    );
  });

  it("a column header sorts all rows, not the page", async () => {
    const { user, dialog, bodyRows } = await openBig();
    const opened = within(dialog).getByRole("button", { name: "Opened" });
    await user.click(opened);
    expect(bodyRows()[0]).toBe("Unit 01");
    await user.click(opened);
    // Descending over all 25: the biggest first, from what was page 3.
    expect(bodyRows().slice(0, 2)).toEqual(["Unit 25", "Unit 24"]);
    expect(
      within(dialog).getByRole("columnheader", { name: /Opened/ }),
    ).toHaveAttribute("aria-sort", "descending");
  });

  it("export is the server's complete result: the search and the page do not change it", async () => {
    URL.createObjectURL = vi.fn(() => "blob:report");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const exports = [];
    const { user, dialog } = await openBig({
      "POST /api/reports/export": (config) => {
        exports.push(config.body);
        return [
          200,
          new Blob(["x"]),
          { "content-disposition": 'attachment; filename="R1.csv"' },
        ];
      },
    });
    await user.click(within(dialog).getByRole("button", { name: "Page 2" }));
    await user.type(
      within(dialog).getByLabelText("Search the results"),
      "unit 2",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Download CSV" }),
    );
    expect(await screen.findByText("R1.csv downloaded.")).toBeInTheDocument();
    expect(exports).toEqual([R1_DEFINITION]);
  });
});

describe("Reports: filters by unit, category, priority and person", () => {
  const unitCategory = (id, name) => ({
    id,
    name,
    description: null,
    timelineHours: 8,
    defaultPriority: 2,
    isActive: true,
    eligibleCount: 1,
    needsCover: false,
  });
  const member = (userId, fullName) => ({
    userId,
    userName: userId,
    fullName,
    email: null,
    staffNo: null,
    isHead: false,
    accountActive: true,
    joinedAt: "2026-11-01T09:00:00Z",
    lastAssignedAt: null,
  });

  it("a Department Admin gets only their department's units, categories and people; the filters go into the run", async () => {
    const user = userEvent.setup();
    const asked = [];
    const { sent } = renderReports({
      saved: [],
      schedules: [],
      routes: {
        // Department Admin of ICT, a member of Service Desk only.
        "GET /api/org/me": () => [
          200,
          {
            departments: [
              {
                id: "d-it",
                code: "IT",
                name: "ICT",
                isHod: false,
                isAdmin: true,
                units: [
                  {
                    id: "u-sd",
                    code: "SD",
                    name: "Service Desk",
                    isHead: false,
                    isMember: true,
                  },
                ],
              },
            ],
          },
        ],
        "GET /api/org/departments": () => [
          200,
          [
            {
              id: "d-cp",
              code: "CP",
              name: "Contribution Processing",
              units: [
                { id: "u-cm", code: "CM", name: "Contribution Matching" },
              ],
            },
            {
              id: "d-it",
              code: "IT",
              name: "ICT",
              units: [
                { id: "u-sd", code: "SD", name: "Service Desk" },
                { id: "u-net", code: "NET", name: "Networks" },
              ],
            },
          ],
        ],
        "GET /api/units/:unitId/categories": ({ pathParams }) => {
          asked.push(pathParams.unitId);
          return [
            200,
            pathParams.unitId === "u-net"
              ? [unitCategory("c-vpn", "VPN access")]
              : [unitCategory("c-pw", "Password reset")],
          ];
        },
        "GET /api/units/:unitId/team": ({ pathParams }) => [
          200,
          pathParams.unitId === "u-net"
            ? [member("p-bola", "Bola Ade"), member("p-ada", "Ada Eze")]
            : [member("p-ada", "Ada Eze")],
        ],
      },
    });
    await user.click(
      within(await screen.findByTestId("builtin-R1")).getByRole("button", {
        name: "Run Tickets by unit",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Tickets by unit",
    });
    expect(await within(dialog).findByText("Refund")).toBeInTheDocument();
    // The Total row stays under the table.
    expect(within(dialog).getByText("Total")).toBeInTheDocument();

    const toggle = within(dialog).getByRole("button", { name: /^Filters/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(asked).toEqual([]);
    await user.click(toggle);

    const list = (name) => within(dialog).getByRole("group", { name });
    const labels = (name) =>
      within(list(name))
        .getAllByRole("checkbox")
        .map((box) => box.closest("label").textContent);
    await waitFor(() =>
      expect(labels("Unit")).toEqual(["NetworksICT", "Service DeskICT"]),
    );
    await waitFor(() =>
      expect(labels("Category")).toEqual([
        "VPN accessNetworks",
        "Password resetService Desk",
      ]),
    );
    expect(labels("Priority")).toEqual(["Low", "Medium", "High", "Critical"]);
    await waitFor(() =>
      expect(labels("Person")).toEqual([
        "Ada EzeNetworks, Service Desk",
        "Bola AdeNetworks",
      ]),
    );
    // Contribution Processing is not theirs: never asked for.
    expect(asked).not.toContain("u-cm");

    await user.click(
      within(list("Unit")).getByRole("checkbox", { name: /Networks/ }),
    );
    await user.click(
      within(list("Category")).getByRole("checkbox", { name: /VPN access/ }),
    );
    await user.click(
      within(list("Priority")).getByRole("checkbox", { name: "High" }),
    );
    await user.click(
      within(list("Person")).getByRole("checkbox", { name: /Bola Ade/ }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Apply filters" }),
    );
    await waitFor(() =>
      expect(sent.at(-1)).toEqual([
        "RUN",
        {
          ...R1_DEFINITION,
          unitIds: ["u-net"],
          categoryIds: ["c-vpn"],
          priorities: ["High"],
          assigneeIds: ["p-bola"],
        },
      ]),
    );
    expect(toggle).toHaveTextContent("4 chosen");

    await user.click(
      within(dialog).getByRole("button", { name: "Clear filters" }),
    );
    await waitFor(() =>
      expect(sent.at(-1)).toEqual([
        "RUN",
        {
          ...R1_DEFINITION,
          unitIds: null,
          categoryIds: null,
          priorities: null,
          assigneeIds: null,
        },
      ]),
    );
  });
});
