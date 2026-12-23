import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi } from "@/test/fakeApi";
import {
  createTestQueryClient,
  makeUser,
  renderWithProviders,
} from "@/test/render";
import Sidebar from "./Sidebar.jsx";

const CP = { id: "d-cp", code: "CP", name: "Contribution Processing" };
const CM = { id: "u-cm", code: "CM", name: "Contribution Matching" };
const RF = { id: "u-rf", code: "RF", name: "Refund" };

const unit = (base, flags = {}) => ({
  ...base,
  isHead: false,
  isMember: false,
  ...flags,
});

/** test.hou: head (and so member) of Contribution Matching. */
const HOU_ORG = {
  departments: [
    {
      ...CP,
      isHod: false,
      isAdmin: false,
      units: [unit(CM, { isHead: true, isMember: true })],
    },
  ],
};

function renderSidebar(roles, org, departments = [], route = "/") {
  const queryClient = createTestQueryClient();
  const api = installFakeApi(queryClient, {
    "GET /api/org/me": () => [200, org],
    "GET /api/org/departments": () => [200, departments],
  });
  renderWithProviders(<Sidebar user={makeUser({ roles })} />, {
    queryClient,
    route,
  });
  return api;
}

/** The menu's link names, in order. */
const linkNames = () =>
  screen.getAllByRole("link").map((link) => link.textContent);

const section = (title) =>
  screen.getByRole("heading", { name: title }).closest("div");

describe("Sidebar from org/me", () => {
  it("a head of one unit gets no group: all five head items are in the main list", async () => {
    renderSidebar(["Requester", "CaseWorker", "HeadOfUnit"], HOU_ORG);
    expect(
      await screen.findByRole("link", { name: "My unit" }),
    ).toHaveAttribute("href", "/units/u-cm");
    expect(linkNames()).toEqual([
      "Dashboard",
      "Knowledge base",
      "Work queue",
      "Team availability",
      "My unit",
      "Reports",
    ]);
    expect(screen.getByRole("link", { name: "Work queue" })).toHaveAttribute(
      "href",
      "/departments/d-cp/tickets",
    );
    expect(
      screen.getByRole("link", { name: "Team availability" }),
    ).toHaveAttribute("href", "/availability/units/u-cm");
    // No group header and nothing to fold.
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { expanded: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Contribution Processing"),
    ).not.toBeInTheDocument();
  });

  it("an HOD of one department gets no heading: Work queue and Department availability in the main list, no My requests", async () => {
    renderSidebar(["Requester", "HOD"], {
      departments: [{ ...CP, isHod: true, isAdmin: false, units: [] }],
    });
    expect(
      await screen.findByRole("link", { name: "Department availability" }),
    ).toHaveAttribute("href", "/availability/departments/d-cp");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Contribution Processing"),
    ).not.toBeInTheDocument();
    expect(linkNames()).toEqual([
      "Dashboard",
      "Knowledge base",
      "Work queue",
      "Department availability",
      "Reports",
    ]);
  });

  it("a case worker of one unit gets no group: Work queue is a top-level link to the unit's queue", async () => {
    const user = userEvent.setup();
    renderSidebar(["Requester", "CaseWorker"], {
      departments: [
        {
          ...CP,
          isHod: false,
          isAdmin: false,
          units: [unit(RF, { isMember: true })],
        },
      ],
    });
    const queue = await screen.findByRole("link", { name: "Work queue" });
    // Work queue directly under Knowledge base.
    expect(linkNames()).toEqual([
      "Dashboard",
      "My requests",
      "My availability",
      "Knowledge base",
      "Work queue",
    ]);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByText("Refund")).not.toBeInTheDocument();
    await user.click(queue);
    expect(queue).toHaveAttribute("aria-current", "page");
    expect(queue).toHaveAttribute("href", "/departments/d-cp/tickets");
  });

  it("a head of two units keeps one group per unit", async () => {
    renderSidebar(["Requester", "CaseWorker", "HeadOfUnit"], {
      departments: [
        {
          ...CP,
          isHod: false,
          isAdmin: false,
          units: [unit(CM, { isHead: true, isMember: true })],
        },
        {
          id: "d-bp",
          code: "BP",
          name: "Benefit Processing",
          isHod: false,
          isAdmin: false,
          units: [
            unit(
              { id: "u-pw", code: "PW", name: "Programmed Withdrawal" },
              { isHead: true, isMember: true },
            ),
          ],
        },
      ],
    });
    expect(
      await screen.findByRole("heading", { name: "Contribution Matching" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Programmed Withdrawal" }),
    ).toBeInTheDocument();
    expect(
      within(section("Programmed Withdrawal")).getByText("Benefit Processing"),
    ).toBeInTheDocument();
    expect(
      within(section("Contribution Matching")).getByRole("link", {
        name: "My unit",
      }),
    ).toHaveAttribute("href", "/units/u-cm");
  });

  it("someone in units of two departments gets one group per unit", async () => {
    renderSidebar(["Requester", "CaseWorker"], {
      departments: [
        {
          ...CP,
          isHod: false,
          isAdmin: false,
          units: [unit(RF, { isMember: true })],
        },
        {
          id: "d-bp",
          code: "BP",
          name: "Benefit Processing",
          isHod: false,
          isAdmin: false,
          units: [
            unit(
              { id: "u-pw", code: "PW", name: "Programmed Withdrawal" },
              {
                isMember: true,
              },
            ),
          ],
        },
      ],
    });
    expect(
      await screen.findByRole("heading", { name: "Programmed Withdrawal" }),
    ).toBeInTheDocument();
    expect(
      within(section("Programmed Withdrawal")).getByRole("link", {
        name: "Work queue",
      }),
    ).toHaveAttribute("href", "/departments/d-bp/tickets");
    expect(
      within(section("Refund")).getByRole("link", { name: "Work queue" }),
    ).toHaveAttribute("href", "/departments/d-cp/tickets");
  });

  it("a requester with no departments has no module section and no My availability", async () => {
    const api = renderSidebar(["Requester"], { departments: [] });
    expect(
      await screen.findByRole("link", { name: "Dashboard" }),
    ).toBeInTheDocument();
    await screen.findByText("My requests");
    // Wait for org/me to have answered before asserting what is absent.
    await expect.poll(() => api.adapter.mock.calls.length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("link", { name: "My availability" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Contribution Processing"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Administration")).not.toBeInTheDocument();
    expect(screen.queryByText("Reports")).not.toBeInTheDocument();
  });

  it("has one Knowledge base item for everyone, and never asks who writes articles", async () => {
    const api = renderSidebar(["CaseWorker", "HeadOfUnit"], HOU_ORG);
    expect(
      await screen.findByRole("link", { name: "Knowledge base" }),
    ).toHaveAttribute("href", "/knowledge");
    expect(
      screen.getAllByRole("link", { name: "Knowledge base" }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole("link", { name: "Write articles" }),
    ).not.toBeInTheDocument();
    expect(
      api.adapter.mock.calls.some(([c]) => c.url.includes("/api/kb")),
    ).toBe(false);
  });

  it("the editor and the old manage address mark Knowledge base, and only it", async () => {
    renderSidebar(
      ["Requester"],
      { departments: [] },
      [],
      "/knowledge/manage/new",
    );
    const kb = await screen.findByRole("link", { name: "Knowledge base" });
    expect(kb).toHaveAttribute("aria-current", "page");
    expect(
      screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current")),
    ).toEqual([kb]);
  });

  it("an article page marks Knowledge base", async () => {
    renderSidebar(["Requester"], { departments: [] }, [], "/knowledge/a-1");
    expect(
      await screen.findByRole("link", { name: "Knowledge base" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("a Department Admin gets Reports", async () => {
    renderSidebar(["Requester", "DepartmentAdmin"], { departments: [] });
    expect(
      await screen.findByRole("link", { name: "Reports" }),
    ).toHaveAttribute("href", "/reports");
  });

  it("a Case Worker has no Reports", async () => {
    renderSidebar(["Requester", "CaseWorker"], {
      departments: [
        {
          ...CP,
          isHod: false,
          isAdmin: false,
          units: [unit(RF, { isMember: true })],
        },
      ],
    });
    expect(
      await screen.findByRole("link", { name: "My requests" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Reports")).not.toBeInTheDocument();
  });
});

describe("Department groups only for people who work in the department", () => {
  const BP = { id: "d-bp", code: "BP", name: "Benefit Processing" };
  const PW = { id: "u-pw", code: "PW", name: "Programmed Withdrawal" };
  const ICT = { id: "d-ict", code: "ICT", name: "Information Technology" };
  const ALL = [
    { ...CP, units: [CM, RF] },
    { ...BP, units: [PW] },
  ];
  const dept = (base, flags = {}, units = []) => ({
    ...base,
    isHod: false,
    isAdmin: false,
    units,
    ...flags,
  });
  const headings = () =>
    screen.getAllByRole("heading").map((heading) => heading.textContent);

  it("a Super Admin in no department: the main items, All departments and Administration, no department group", async () => {
    const api = renderSidebar(
      ["Requester", "SuperAdmin"],
      { departments: [] },
      ALL,
    );
    const all = await screen.findByRole("link", { name: "All departments" });
    expect(all).toHaveAttribute("href", "/departments");
    expect(headings()).toEqual(["Administration"]);
    const names = linkNames();
    expect(names.slice(0, 3)).toEqual([
      "Dashboard",
      "My requests",
      "Knowledge base",
    ]);
    expect(names).toContain("People and roles");
    expect(names).not.toContain("Work queue");
    expect(names).not.toContain("Department availability");
    expect(
      screen.queryByText("Contribution Processing"),
    ).not.toBeInTheDocument();
    // The menu no longer asks for every department.
    expect(
      api.adapter.mock.calls.some(([c]) =>
        c.url.includes("/api/org/departments"),
      ),
    ).toBe(false);
  });

  it("a Super Admin who also heads a unit sees that department's group, and no other", async () => {
    renderSidebar(
      ["Requester", "SuperAdmin", "CaseWorker", "HeadOfUnit"],
      HOU_ORG,
      ALL,
    );
    expect(
      await screen.findByRole("heading", { name: "Contribution Matching" }),
    ).toBeInTheDocument();
    expect(
      within(section("Contribution Matching")).getByText(
        "Contribution Processing",
      ),
    ).toBeInTheDocument();
    expect(
      within(section("Contribution Matching")).getByRole("link", {
        name: "Work queue",
      }),
    ).toHaveAttribute("href", "/departments/d-cp/tickets");
    expect(headings()).toEqual(["Contribution Matching", "Administration"]);
    expect(screen.queryByText("Benefit Processing")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "All departments" }),
    ).toBeInTheDocument();
  });

  it("a case worker in one department: its Work queue, no Administration, no All departments", async () => {
    renderSidebar(["Requester", "CaseWorker"], {
      departments: [dept(CP, {}, [unit(RF, { isMember: true })])],
    });
    expect(
      await screen.findByRole("link", { name: "Work queue" }),
    ).toHaveAttribute("href", "/departments/d-cp/tickets");
    expect(screen.queryByText("Administration")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "All departments" }),
    ).not.toBeInTheDocument();
  });

  it("a Department Admin of one department gets no heading (the department's links join the main list), and no All departments", async () => {
    renderSidebar(
      ["Requester", "CaseWorker", "HeadOfUnit", "DepartmentAdmin"],
      {
        departments: [
          dept(CP, { isAdmin: true }, [
            unit(CM, { isHead: true, isMember: true }),
          ]),
        ],
      },
    );
    expect(
      await screen.findByRole("link", {
        name: "Contribution Matching availability",
      }),
    ).toHaveAttribute("href", "/availability/units/u-cm");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Work queue" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Work queue" })).toHaveAttribute(
      "href",
      "/departments/d-cp/tickets",
    );
    expect(screen.queryByText("Administration")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "All departments" }),
    ).not.toBeInTheDocument();
  });

  it("a person in units of two departments keeps both headings", async () => {
    const FUND = { id: "d-fund", code: "FA", name: "Fund Administration" };
    const ICT = { id: "d-it", code: "IT", name: "ICT" };
    renderSidebar(["Requester", "CaseWorker"], {
      departments: [
        dept(FUND, {}, [
          unit(
            { id: "u-fund", code: "FU", name: "Fund Unit" },
            { isMember: true },
          ),
        ]),
        dept(ICT, {}, [
          unit(
            { id: "u-sd", code: "SD", name: "Service Desk" },
            { isMember: true },
          ),
        ]),
      ],
    });
    expect(
      await screen.findByRole("heading", { name: "Fund Unit" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Service Desk" }),
    ).toBeInTheDocument();
    expect(
      within(section("Fund Unit")).getByRole("link", { name: "Work queue" }),
    ).toHaveAttribute("href", "/departments/d-fund/tickets");
    expect(
      within(section("Service Desk")).getByRole("link", { name: "Work queue" }),
    ).toHaveAttribute("href", "/departments/d-it/tickets");
  });

  it("a requester sees Dashboard, My requests and Knowledge base only", async () => {
    const api = renderSidebar(["Requester"], { departments: [] });
    await screen.findByRole("link", { name: "My requests" });
    await expect.poll(() => api.adapter.mock.calls.length).toBeGreaterThan(0);
    expect(linkNames()).toEqual(["Dashboard", "My requests", "Knowledge base"]);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("an HOD of two departments sees two groups, both open", async () => {
    renderSidebar(["Requester", "HOD"], {
      departments: [dept(BP, { isHod: true }), dept(CP, { isHod: true })],
    });
    expect(
      await screen.findByRole("heading", { name: "Benefit Processing" }),
    ).toBeInTheDocument();
    expect(headings()).toEqual([
      "Benefit Processing",
      "Contribution Processing",
    ]);
    expect(screen.getAllByRole("button", { expanded: true }).length).toBe(2);
  });

  it("more than two department groups start folded; the one holding the page stays open", async () => {
    const user = userEvent.setup();
    renderSidebar(
      ["Requester", "HOD"],
      {
        departments: [
          dept(BP, { isHod: true }),
          dept(CP, { isHod: true }),
          dept(ICT, { isHod: true }, []),
        ],
      },
      [],
      "/departments/d-cp/tickets",
    );
    const cp = await screen.findByRole("button", {
      name: "Contribution Processing",
    });
    expect(cp).toHaveAttribute("aria-expanded", "true");
    const bp = screen.getByRole("button", { name: "Benefit Processing" });
    expect(bp).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("button", { name: "Information Technology" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      within(section("Benefit Processing")).queryByRole("link"),
    ).not.toBeInTheDocument();
    await user.click(bp);
    expect(bp).toHaveAttribute("aria-expanded", "true");
    expect(
      within(section("Benefit Processing")).getByRole("link", {
        name: "Work queue",
      }),
    ).toHaveAttribute("href", "/departments/d-bp/tickets");
  });
});

describe("Testers item (staging tester switcher)", () => {
  const testerMe = (available) => ({
    available,
    isTester: false,
    currentKey: "own",
    currentLabel: "My own role (Requester)",
    choices: [],
  });

  function renderWithSwitcher(roles, available) {
    const queryClient = createTestQueryClient();
    const api = installFakeApi(queryClient, {
      "GET /api/org/me": () => [200, { departments: [] }],
      "GET /api/org/departments": () => [200, []],
      "GET /api/tester-access/me": () => [200, testerMe(available)],
    });
    renderWithProviders(<Sidebar user={makeUser({ roles })} />, {
      queryClient,
    });
    return api;
  }

  it("a Super Admin gets Testers after People and roles where the switcher is on", async () => {
    renderWithSwitcher(["Requester", "SuperAdmin"], true);
    const testers = await screen.findByRole("link", { name: "Testers" });
    expect(testers).toHaveAttribute("href", "/admin/testers");
    const admin = within(section("Administration"))
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(admin.indexOf("Testers")).toBe(
      admin.indexOf("People and roles") + 1,
    );
  });

  it("no Testers item where the switcher is off", async () => {
    const api = renderWithSwitcher(["Requester", "SuperAdmin"], false);
    await screen.findByRole("link", { name: "People and roles" });
    await expect
      .poll(() =>
        api.adapter.mock.calls.some(([c]) =>
          c.url.includes("/api/tester-access/me"),
        ),
      )
      .toBe(true);
    expect(
      screen.queryByRole("link", { name: "Testers" }),
    ).not.toBeInTheDocument();
  });

  it("anyone else never gets it, and the menu never asks about the switcher", async () => {
    const api = renderWithSwitcher(["Requester"], true);
    await screen.findByRole("link", { name: "My requests" });
    expect(
      screen.queryByRole("link", { name: "Testers" }),
    ).not.toBeInTheDocument();
    expect(
      api.adapter.mock.calls.some(([c]) => c.url.includes("/tester-access")),
    ).toBe(false);
  });
});
