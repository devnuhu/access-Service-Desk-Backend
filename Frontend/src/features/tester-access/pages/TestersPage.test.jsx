import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearCsrfToken, setCsrfToken } from "@/shared/lib/http";
import { installFakeApi } from "@/test/fakeApi";
import { createTestQueryClient, renderWithProviders } from "@/test/render";
import { PICKER_NOTE } from "../components/TesterRolesDialog.jsx";
import TestersPage from "./TestersPage.jsx";

const option = (key, role, label, dept, unit = null) => ({
  key,
  label,
  role,
  departmentId: dept.id,
  departmentName: dept.name,
  unitId: unit?.id ?? null,
  unitName: unit?.name ?? null,
});
const CP = { id: "d-cp", name: "Contribution Processing" };
const BP = { id: "d-bp", name: "Benefit Payment" };
const FUND = { id: "u-fund", name: "Fund" };
const PAY = { id: "u-pay", name: "Payments" };

const OPTIONS = [
  option("hod:d-cp", "HOD", "Head of Department, Contribution Processing", CP),
  option("case:u-fund", "CaseWorker", "Case Worker, Fund (CP)", CP, FUND),
  option("head:u-fund", "HeadOfUnit", "Head of Unit, Fund (CP)", CP, FUND),
  option(
    "admin:u-fund",
    "DepartmentAdmin",
    "Department Admin, CP (heads Fund)",
    CP,
    FUND,
  ),
  option("hod:d-bp", "HOD", "Head of Department, Benefit Payment", BP),
  option("case:u-pay", "CaseWorker", "Case Worker, Payments (BP)", BP, PAY),
  option("head:u-pay", "HeadOfUnit", "Head of Unit, Payments (BP)", BP, PAY),
  option(
    "admin:u-pay",
    "DepartmentAdmin",
    "Department Admin, BP (heads Payments)",
    BP,
    PAY,
  ),
];

const TESTER = {
  userId: "t-1",
  userName: "chidi.okafor",
  fullName: "Chidi Okafor",
  keys: ["case:u-fund", "head:u-pay"],
  currentKey: "case:u-fund",
  currentLabel: "Case Worker, Fund (CP)",
  enabledAt: "2026-12-18T09:00:00Z",
};

/** The People page's Add from directory: one match, whose local account is t-1. */
const DIRECTORY = {
  "GET /api/directory/users/search": () => [
    200,
    [
      {
        distinguishedName: "CN=Chidi Okafor",
        displayName: "Chidi Okafor",
        email: "chidi.okafor@example.test",
        jobTitle: "Officer",
        department: "Operations",
        samAccountName: "chidi.okafor",
      },
    ],
  ],
  "POST /api/directory/users/ensure": () => [
    200,
    {
      userId: "t-1",
      userName: "chidi.okafor",
      fullName: "Chidi Okafor",
      email: "chidi.okafor@example.test",
      department: "Operations",
      created: true,
      roles: ["Requester"],
    },
  ],
};

const ME_ON = {
  available: true,
  isTester: false,
  currentKey: "own",
  currentLabel: "My own role (Requester)",
  choices: [],
};

function renderPage({ me = ME_ON, testers = [TESTER], routes = {} } = {}) {
  const queryClient = createTestQueryClient();
  const api = installFakeApi(queryClient, {
    "GET /api/tester-access/me": () => [200, me],
    "GET /api/tester-access": () => [200, testers],
    "GET /api/tester-access/options": () => [200, OPTIONS],
    ...routes,
  });
  renderWithProviders(<TestersPage />, { queryClient });
  return api;
}

const calls = (api, method, path) =>
  api.adapter.mock.calls.filter(
    ([c]) => c.method.toUpperCase() === method && c.url === path,
  );

beforeEach(() => setCsrfToken("t1"));
afterEach(() => clearCsrfToken());

describe("TestersPage", () => {
  it("lists testers: name, ticked roles, acting as, enabled date, Edit and Remove", async () => {
    renderPage();
    const row = (await screen.findByText("Chidi Okafor")).closest("tr");
    expect(within(row).getByText("chidi.okafor")).toBeInTheDocument();
    expect(within(row).getByText("2 roles")).toBeInTheDocument();
    expect(within(row).getByText("Case Worker, Fund (CP)")).toBeInTheDocument();
    expect(within(row).getByText(/18 Dec 2026/)).toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: "Edit roles for Chidi Okafor" }),
    ).toBeInTheDocument();
    expect(
      within(row).getByRole("button", {
        name: "Remove Chidi Okafor as a tester",
      }),
    ).toBeInTheDocument();
  });

  it("shows No testers yet when there are none", async () => {
    renderPage({ testers: [] });
    expect(await screen.findByText("No testers yet.")).toBeInTheDocument();
  });

  it("shows a load error with Try again", async () => {
    renderPage({
      routes: {
        "GET /api/tester-access": () => [500, { message: "Server down." }],
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  });

  it("where the switcher is off it says so and never asks for testers or options", async () => {
    const api = renderPage({ me: { ...ME_ON, available: false } });
    expect(
      await screen.findByText("Testers are not available here"),
    ).toBeInTheDocument();
    expect(calls(api, "GET", "/api/tester-access")).toHaveLength(0);
    expect(calls(api, "GET", "/api/tester-access/options")).toHaveLength(0);
    expect(
      screen.queryByRole("button", { name: "Add tester" }),
    ).not.toBeInTheDocument();
  });

  it("a 409 from the list is treated as switched off", async () => {
    renderPage({
      routes: {
        "GET /api/tester-access": () => [
          409,
          {
            message:
              "The tester switcher is not switched on in this environment.",
          },
        ],
      },
    });
    expect(
      await screen.findByText("Testers are not available here"),
    ).toBeInTheDocument();
  });

  it("Edit opens the picker pre-ticked from the tester's keys, grouped by department and unit", async () => {
    renderPage();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Edit roles for Chidi Okafor",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Roles Chidi Okafor can test",
    });
    expect(within(dialog).getByText(PICKER_NOTE)).toBeInTheDocument();
    expect(
      await within(dialog).findByRole("checkbox", {
        name: "Case Worker, Fund (CP)",
      }),
    ).toBeChecked();
    expect(
      within(dialog).getByRole("checkbox", {
        name: "Head of Unit, Payments (BP)",
      }),
    ).toBeChecked();
    expect(
      within(dialog).getByRole("checkbox", {
        name: "Head of Unit, Fund (CP)",
      }),
    ).not.toBeChecked();
    const cp = within(dialog).getByRole("group", {
      name: "Contribution Processing",
    });
    expect(
      within(cp).getByRole("checkbox", {
        name: "Head of Department, Contribution Processing",
      }),
    ).toBeInTheDocument();
    expect(within(cp).getByRole("group", { name: "Fund" })).toBeInTheDocument();
    expect(within(dialog).getByText("2 of 8 ticked")).toBeInTheDocument();
  });

  it("Select all <role type> ticks exactly that role's keys and saves them", async () => {
    let saved;
    renderPage({
      testers: [],
      routes: {
        ...DIRECTORY,
        "PUT /api/tester-access": ({ body }) => {
          saved = body;
          return [200, { ...TESTER, keys: body.keys }];
        },
      },
    });
    // A new tester: found in the directory, then straight into the picker.
    await screen.findByText("No testers yet.");
    await userEvent.click(screen.getByRole("button", { name: "Add tester" }));
    await addFromDirectory();

    const dialog = await screen.findByRole("dialog", {
      name: "Roles Chidi Okafor can test",
    });
    await within(dialog).findByText("0 of 8 ticked");
    await userEvent.click(
      within(dialog).getByRole("button", {
        name: "Select all Heads of Unit",
      }),
    );
    const checked = within(dialog)
      .getAllByRole("checkbox")
      .filter((box) => box.checked)
      .map((box) => box.getAttribute("aria-label"));
    expect(checked).toEqual([
      "Head of Unit, Fund (CP)",
      "Head of Unit, Payments (BP)",
    ]);
    // The button now clears them.
    expect(
      within(dialog).getByRole("button", { name: "Clear all Heads of Unit" }),
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole("button", {
        name: "Select all Heads of Department",
      }),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(saved).toEqual({
        userId: "t-1",
        keys: ["hod:d-cp", "head:u-fund", "hod:d-bp", "head:u-pay"],
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: /can test/ }),
      ).not.toBeInTheDocument(),
    );
  });

  it("Select all ticks everything; saving with nothing ticked is refused before sending", async () => {
    const api = renderPage();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Edit roles for Chidi Okafor",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Roles Chidi Okafor can test",
    });
    await within(dialog).findByText("2 of 8 ticked");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Select all" }),
    );
    expect(within(dialog).getByText("8 of 8 ticked")).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Clear all" }),
    );
    expect(within(dialog).getByText("0 of 8 ticked")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Tick at least one role.",
    );
    expect(calls(api, "PUT", "/api/tester-access")).toHaveLength(0);
  });

  it("shows the server's 400 message on save and keeps the picker open", async () => {
    const message =
      "Chidi Okafor is already a member of Fund. A tester must work in no unit to start with.";
    renderPage({
      routes: {
        "PUT /api/tester-access": () => [400, { message, errors: {} }],
      },
    });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Edit roles for Chidi Okafor",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Roles Chidi Okafor can test",
    });
    await within(dialog).findByText("2 of 8 ticked");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
  });

  it("Remove asks first, then deletes and shows the server's message", async () => {
    let removed;
    renderPage({
      routes: {
        "DELETE /api/tester-access/:userId": ({ pathParams }) => {
          removed = pathParams.userId;
          return [
            200,
            {
              message:
                "Tester removed. Their place in the units is back to normal.",
            },
          ];
        },
      },
    });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove Chidi Okafor as a tester",
      }),
    );
    const confirm = await screen.findByRole("dialog", {
      name: "Remove Chidi Okafor as a tester?",
    });
    expect(
      within(confirm).getByText(
        "Their place in the units goes back to normal.",
      ),
    ).toBeInTheDocument();
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Remove" }),
    );
    await waitFor(() => expect(removed).toBe("t-1"));
    expect(
      await screen.findByText(
        "Tester removed. Their place in the units is back to normal.",
      ),
    ).toBeInTheDocument();
  });
});

/** The directory dialog: search, then Add the one result (Chidi Okafor, t-1). */
async function addFromDirectory() {
  const dialog = await screen.findByRole("dialog", {
    name: "Add from directory",
  });
  await userEvent.type(
    within(dialog).getByRole("searchbox", { name: "Search the directory" }),
    "chidi",
  );
  await userEvent.click(within(dialog).getByRole("button", { name: "Search" }));
  await userEvent.click(
    await within(dialog).findByRole("button", { name: "Add" }),
  );
}
