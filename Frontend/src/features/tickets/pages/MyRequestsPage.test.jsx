import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi } from "@/test/fakeApi";
import { createTestQueryClient, renderWithProviders } from "@/test/render";
import MyRequestsPage from "./MyRequestsPage.jsx";

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const row = (n, status, overrides = {}) => ({
  id: `t-${n}`,
  reference: `CP-2026-00000${n}`,
  subject: `Subject ${n}`,
  departmentCode: "CP",
  categoryName: "Account Reconciliation",
  unitName: "Contribution Matching",
  locationName: "HQ",
  priority: 2,
  status,
  requester: { userId: "u-r", userName: "test.requester", fullName: null },
  assignee: null,
  assignedAt: null,
  firstRespondedAt: null,
  escalatedToHeadAt: null,
  slaLevel: 0,
  slaDueAt: null,
  createdAt: "2026-11-03T10:00:00Z",
  updatedAt: null,
  ...overrides,
});

function renderMyRequests(search, items = [], total = items.length) {
  const queryClient = createTestQueryClient();
  const asked = [];
  installFakeApi(queryClient, {
    "GET /api/tickets": (config) => {
      asked.push(config.params);
      return [200, { items, total, page: config.params.page, pageSize: 10 }];
    },
  });
  const { router } = renderWithProviders(<MyRequestsPage />, {
    route: `/tickets${search}`,
    queryClient,
  });
  asked.router = router;
  return asked;
}

describe("My requests", () => {
  it("opens filtered from a Home tile (?status=open)", async () => {
    const asked = renderMyRequests("?status=open");
    expect(await screen.findByLabelText("Status")).toHaveValue("open");
    await waitFor(() =>
      expect(asked[0]).toMatchObject({ view: "mine", open: true }),
    );
  });

  it("opens on the tickets waiting for my confirmation (?status=5, Resolved)", async () => {
    const asked = renderMyRequests("?status=5");
    expect(await screen.findByLabelText("Status")).toHaveValue("5");
    await waitFor(() =>
      expect(asked[0]).toMatchObject({ view: "mine", status: 5 }),
    );
    expect(asked[0].open).toBeUndefined();
  });

  it("a Pending row shows who it waits on and for how long; other rows show no chip", async () => {
    renderMyRequests("", [
      row(1, 4, { pendingReason: 1, pendingSince: daysAgo(5) }),
      row(2, 4, { pendingReason: 2, pendingSince: daysAgo(10) }),
      row(3, 3),
    ]);
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    expect(within(first).getByTestId("pending-wait")).toHaveTextContent(
      "Waiting on requester · 5d",
    );
    expect(within(first).getByTestId("pending-wait")).toHaveAttribute(
      "data-tone",
      "amber",
    );
    const second = screen.getByTestId("ticket-row-CP-2026-000002");
    expect(within(second).getByTestId("pending-wait")).toHaveTextContent(
      "Waiting on third party · 10d",
    );
    expect(within(second).getByTestId("pending-wait")).toHaveAttribute(
      "data-tone",
      "red",
    );
    expect(
      within(screen.getByTestId("ticket-row-CP-2026-000003")).queryByTestId(
        "pending-wait",
      ),
    ).toBeNull();
  });

  it("has a Priority filter (no age): read from and written to the address", async () => {
    const user = userEvent.setup();
    const asked = renderMyRequests("?priority=2");
    const priority = await screen.findByLabelText("Priority");
    expect(priority).toHaveValue("2");
    expect(screen.queryByLabelText("Age")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(asked[0]).toMatchObject({ view: "mine", priority: 2 }),
    );
    expect(
      await screen.findByText("No tickets match these filters."),
    ).toBeInTheDocument();
    expect(
      within(priority)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All priorities", "Critical", "High", "Medium", "Low"]);

    await user.selectOptions(priority, "Critical");
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ priority: 4 }));
    expect(asked.router.state.location.search).toBe("?priority=4");

    await user.selectOptions(priority, "All priorities");
    await waitFor(() => expect(asked.at(-1).priority).toBeUndefined());
    expect(asked.router.state.location.search).toBe("");
  });
});

describe("My requests: 10 per page, search on the server", () => {
  it("asks for 10 rows, shows the pager from the server's total, and a search goes back to page 1", async () => {
    const user = userEvent.setup();
    const asked = renderMyRequests("", [row(1, 3)], 134);
    expect(await screen.findByTestId("pager-summary")).toHaveTextContent(
      "Showing 1-10 of 134",
    );
    await waitFor(() =>
      expect(asked.at(-1)).toMatchObject({ page: 1, pageSize: 10 }),
    );
    await user.click(screen.getByRole("button", { name: "Page 2" }));
    await waitFor(() =>
      expect(asked.at(-1)).toMatchObject({ page: 2, pageSize: 10 }),
    );
    expect(screen.getByTestId("pager-summary")).toHaveTextContent(
      "Showing 11-20 of 134",
    );
    await user.type(
      screen.getByLabelText("Search by reference or subject"),
      "refund",
    );
    await waitFor(() =>
      expect(asked.at(-1)).toMatchObject({
        search: "refund",
        page: 1,
        pageSize: 10,
      }),
    );
    expect(screen.getByRole("button", { name: "Page 1" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

describe("My requests: waiting on me or on someone else", () => {
  it("sends pendingReason (1 me, 2 someone else) and no status; the Home link opens it", async () => {
    const user = userEvent.setup();
    const asked = renderMyRequests("?status=pending-me", [row(1, 4)]);
    expect(await screen.findByLabelText("Status")).toHaveValue("pending-me");
    await waitFor(() =>
      expect(asked.at(-1)).toMatchObject({ view: "mine", pendingReason: 1 }),
    );
    expect(asked.at(-1).status).toBeUndefined();
    await user.selectOptions(
      screen.getByLabelText("Status"),
      "Waiting on someone else",
    );
    await waitFor(() =>
      expect(asked.at(-1)).toMatchObject({ pendingReason: 2, page: 1 }),
    );
    expect(asked.at(-1).status).toBeUndefined();
  });
});

describe("My requests: the unit and who works the ticket", () => {
  const ADA = { userId: "u-ada", userName: "ada.obi", fullName: "Ada Obi" };

  it("shows the unit and the assignee's full name, in that order after Category", async () => {
    renderMyRequests("", [row(1, 2, { assignee: ADA })]);
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    expect(
      within(first).getByText("Contribution Matching"),
    ).toBeInTheDocument();
    expect(within(first).getByTestId("assigned-to")).toHaveTextContent(
      "Ada Obi",
    );
    expect(
      screen.getAllByRole("columnheader").map((th) => th.textContent),
    ).toEqual([
      "Ticket",
      "Category",
      "Unit",
      "Assigned to",
      "Status",
      "Priority",
      "Location",
      "Raised",
      "Updated",
    ]);
  });

  it('a ticket nobody has yet shows "Not assigned yet"', async () => {
    renderMyRequests("", [row(1, 1)]);
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    const cell = within(first).getByTestId("assigned-to");
    expect(cell).toHaveTextContent("Not assigned yet");
    expect(within(cell).getByText("Not assigned yet")).toHaveClass(
      "text-muted",
    );
  });

  it("falls back to the login name when the assignee has no full name", async () => {
    renderMyRequests("", [row(1, 3, { assignee: { ...ADA, fullName: null } })]);
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    expect(within(first).getByTestId("assigned-to")).toHaveTextContent(
      "ada.obi",
    );
  });

  it("Copied to me has the same columns", async () => {
    const user = userEvent.setup();
    const asked = renderMyRequests("", [row(1, 2, { assignee: ADA })]);
    await screen.findByTestId("ticket-row-CP-2026-000001");
    await user.click(screen.getByRole("tab", { name: /Copied to me/ }));
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ view: "copied" }));
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    expect(within(first).getByTestId("assigned-to")).toHaveTextContent(
      "Ada Obi",
    );
    expect(
      screen.getByRole("columnheader", { name: "Unit" }),
    ).toBeInTheDocument();
  });
});

describe("My requests: a cancelled ticket", () => {
  it('shows no deadline and no "Not assigned yet"', async () => {
    renderMyRequests("", [
      row(1, 8, { slaLevel: 2, slaDueAt: "2026-11-04T09:00:00Z" }),
    ]);
    const first = await screen.findByTestId("ticket-row-CP-2026-000001");
    expect(within(first).getByTestId("assigned-to")).toHaveTextContent(
      /^Not assigned$/,
    );
    expect(within(first).queryByTestId("sla-badge")).not.toBeInTheDocument();
    expect(within(first).queryByTestId("due")).not.toBeInTheDocument();
  });
});
