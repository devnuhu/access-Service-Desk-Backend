import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi } from "@/test/fakeApi";
import { createTestQueryClient, renderWithProviders } from "@/test/render";
import AllDepartmentsPage from "./AllDepartmentsPage.jsx";

const DEPARTMENTS = [
  {
    id: "d-bp",
    code: "BP",
    name: "Benefit Processing",
    units: [{ id: "u-pw", code: "PW", name: "Programmed Withdrawal" }],
  },
  {
    id: "d-cp",
    code: "CP",
    name: "Contribution Processing",
    units: [{ id: "u-cm", code: "CM", name: "Contribution Matching" }],
  },
];

const SLA = {
  "d-bp": { open: 4, warning: 1, overdue: 2, farPast: 0, unassigned: 1 },
  "d-cp": { open: 9, warning: 0, overdue: 3, farPast: 1, unassigned: 2 },
};

const unitAvailability = (unitId, departmentId, name, available, total) => ({
  unitId,
  departmentId,
  code: unitId.toUpperCase(),
  name,
  today: "2026-12-21",
  memberCount: total,
  availableCount: available,
  members: [],
});

const AVAILABILITY = {
  "d-bp": [unitAvailability("u-pw", "d-bp", "Programmed Withdrawal", 3, 5)],
  "d-cp": [unitAvailability("u-cm", "d-cp", "Contribution Matching", 2, 4)],
};

function renderPage({ route = "/departments", sla = {}, departments } = {}) {
  const queryClient = createTestQueryClient();
  const api = installFakeApi(queryClient, {
    "GET /api/org/departments": () => [200, departments ?? DEPARTMENTS],
    "GET /api/tickets/sla-summary": ({ params }) =>
      sla[params.departmentId] ?? [200, SLA[params.departmentId]],
    "GET /api/availability/departments/:departmentId": ({ pathParams }) => [
      200,
      AVAILABILITY[pathParams.departmentId],
    ],
  });
  const { router } = renderWithProviders(<AllDepartmentsPage />, {
    queryClient,
    route,
  });
  return { api, router };
}

const row = (name) => screen.getByRole("rowheader", { name }).closest("tr");
const cells = (tr) =>
  within(tr)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);

describe("All departments (Super Admin oversight)", () => {
  it("shows every department by default: deadline counts, who is in, and links", async () => {
    renderPage();
    expect(
      await screen.findByRole("heading", { name: "All departments" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Department")).toHaveValue("");
    await screen.findByText("3 of 5");
    expect(cells(row("Benefit Processing"))).toEqual([
      "4",
      "1",
      "2",
      "0",
      "1",
      "3 of 5",
      "Work queueAvailability",
    ]);
    expect(cells(row("Contribution Processing")).slice(0, 6)).toEqual([
      "9",
      "0",
      "3",
      "1",
      "2",
      "2 of 4",
    ]);
    expect(
      screen.getByRole("link", {
        name: "Work queue of Contribution Processing",
      }),
    ).toHaveAttribute("href", "/departments/d-cp/tickets");
    expect(
      screen.getByRole("link", { name: "Availability of Benefit Processing" }),
    ).toHaveAttribute("href", "/availability/departments/d-bp");
    expect(screen.getByRole("link", { name: "Open reports" })).toHaveAttribute(
      "href",
      "/reports",
    );
    // Unit cards only once one department is chosen.
    expect(
      screen.queryByRole("heading", { name: "Programmed Withdrawal" }),
    ).not.toBeInTheDocument();
  });

  it("choosing a department narrows the page to it, with its units and its reports", async () => {
    const user = userEvent.setup();
    const { router } = renderPage();
    await screen.findByText("3 of 5");
    await user.selectOptions(
      screen.getByLabelText("Department"),
      "Contribution Processing",
    );
    expect(router.state.location.search).toBe("?department=d-cp");
    expect(
      screen.queryByRole("rowheader", { name: "Benefit Processing" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Contribution Processing" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Contribution Matching" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Reports for Contribution Processing" }),
    ).toHaveAttribute("href", "/reports?department=d-cp");

    await user.selectOptions(
      screen.getByLabelText("Department"),
      "All departments",
    );
    expect(router.state.location.search).toBe("");
    expect(
      screen.getByRole("rowheader", { name: "Benefit Processing" }),
    ).toBeInTheDocument();
  });

  it("opens on the department in the address", async () => {
    renderPage({ route: "/departments?department=d-bp" });
    expect(
      await screen.findByRole("heading", { name: "Programmed Withdrawal" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Department")).toHaveValue("d-bp");
  });

  it("a refused count shows the server's message in that row only", async () => {
    renderPage({
      sla: { "d-bp": [403, { message: "Only staff of this department." }] },
    });
    expect(
      await screen.findByText("Only staff of this department."),
    ).toBeInTheDocument();
    expect(
      within(row("Contribution Processing")).getByText("9"),
    ).toBeInTheDocument();
  });

  it("says so when there are no active departments", async () => {
    renderPage({ departments: [] });
    expect(
      await screen.findByText("There are no active departments yet."),
    ).toBeInTheDocument();
  });
});
