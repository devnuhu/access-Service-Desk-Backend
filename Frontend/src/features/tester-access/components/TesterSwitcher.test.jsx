import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearCsrfToken, setCsrfToken } from "@/shared/lib/http";
import { installFakeApi } from "@/test/fakeApi";
import { createTestQueryClient, renderWithProviders } from "@/test/render";
import TesterSwitcher from "./TesterSwitcher.jsx";

const OWN = {
  key: "own",
  label: "My own role (Requester)",
  role: "Requester",
  current: true,
  blockedReason: null,
};
const CASE_FUND = {
  key: "case:u-fund",
  label: "Case Worker, Fund (Contribution Processing)",
  role: "CaseWorker",
  current: false,
  blockedReason: null,
};
const HEAD_FUND = {
  key: "head:u-fund",
  label: "Head of Unit, Fund (Contribution Processing)",
  role: "HeadOfUnit",
  current: false,
  blockedReason:
    "Ada Eze is the head of Fund. The switch would take their place.",
};

const meState = (overrides = {}) => ({
  available: true,
  isTester: true,
  currentKey: "own",
  currentLabel: "My own role (Requester)",
  choices: [OWN, CASE_FUND, HEAD_FUND],
  ...overrides,
});

const REFRESHED = {
  statusCode: 200,
  message: "",
  data: {
    csrfToken: "t2",
    accessTokenExpiresAt: "2026-12-20T10:15:00Z",
    user: {
      id: "u-1",
      username: "amaka.obi",
      fullName: "Amaka Obi",
      firstName: "Amaka",
      roles: ["Requester", "CaseWorker"],
    },
  },
  errors: null,
};

/** me: the /me answer, or a function giving the answer at the time (it follows a switch). */
function renderSwitcher(me, extraRoutes = {}, route = "/tickets") {
  const queryClient = createTestQueryClient();
  const api = installFakeApi(queryClient, {
    "GET /api/tester-access/me": () => [
      200,
      typeof me === "function" ? me() : me,
    ],
    "POST /api/Auth/refresh": () => [200, REFRESHED],
    ...extraRoutes,
  });
  const result = renderWithProviders(
    <div data-testid="slot">
      <TesterSwitcher />
    </div>,
    { queryClient, route },
  );
  return { api, ...result, slot: () => screen.getByTestId("slot") };
}

const calls = (api, method, path) =>
  api.adapter.mock.calls.filter(
    ([config]) =>
      config.method.toUpperCase() === method &&
      config.url.toLowerCase() === path.toLowerCase(),
  );

beforeEach(() => setCsrfToken("t1"));
afterEach(() => clearCsrfToken());

describe("TesterSwitcher visibility", () => {
  it("renders nothing and asks nothing more when the switcher is off here (Production)", async () => {
    const { api, slot } = renderSwitcher({
      available: false,
      isTester: false,
      currentKey: "own",
      currentLabel: "My own role (Requester)",
      choices: [],
    });
    await waitFor(() => expect(api.adapter).toHaveBeenCalledTimes(1));
    expect(slot()).toBeEmptyDOMElement();
    expect(
      screen.queryByRole("button", { name: /switch/i }),
    ).not.toBeInTheDocument();
    // Only GET /me: no other tester call, no refresh.
    expect(api.adapter.mock.calls.map(([c]) => c.url)).toEqual([
      "/api/tester-access/me",
    ]);
  });

  it("renders nothing for someone who is not a tester", async () => {
    const { api, slot } = renderSwitcher(
      meState({ isTester: false, choices: [] }),
    );
    await waitFor(() => expect(api.adapter).toHaveBeenCalledTimes(1));
    expect(slot()).toBeEmptyDOMElement();
  });

  it("renders nothing while /me fails", async () => {
    const { api, slot } = renderSwitcher(
      () => {
        throw new Error("unused");
      },
      {
        "GET /api/tester-access/me": () => [500, { message: "Down" }],
      },
    );
    await waitFor(() => expect(api.adapter).toHaveBeenCalled());
    expect(slot()).toBeEmptyDOMElement();
  });

  it("shows the button but no chip while the tester is in their own role", async () => {
    renderSwitcher(meState());
    expect(
      await screen.findByRole("button", { name: /switch test role/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Testing as/)).not.toBeInTheDocument();
  });

  it("shows a 'Testing as' chip in words whenever the tester acts as another role", async () => {
    renderSwitcher(
      meState({
        currentKey: CASE_FUND.key,
        currentLabel: CASE_FUND.label,
        choices: [
          { ...OWN, current: false },
          { ...CASE_FUND, current: true },
        ],
      }),
    );
    expect(
      await screen.findByText(`Testing as ${CASE_FUND.label}`),
    ).toBeInTheDocument();
  });
});

describe("TesterSwitcher menu", () => {
  it("marks the current choice and disables a blocked one with its reason", async () => {
    const { api } = renderSwitcher(meState());
    await userEvent.click(
      await screen.findByRole("button", { name: /switch test role/i }),
    );
    const menu = screen.getByRole("menu", { name: "Test as" });
    const own = within(menu).getByRole("menuitemradio", {
      name: /My own role/,
    });
    expect(own).toHaveAttribute("aria-checked", "true");

    const blocked = within(menu).getByRole("menuitemradio", {
      name: /Head of Unit, Fund/,
    });
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    expect(blocked).toHaveAccessibleDescription(HEAD_FUND.blockedReason);
    expect(within(menu).getByText(HEAD_FUND.blockedReason)).toBeVisible();

    await userEvent.click(blocked);
    expect(calls(api, "POST", "/api/tester-access/switch")).toHaveLength(0);
  });

  it("is keyboard operable: opens on focus of the current item, arrows move, Escape closes", async () => {
    renderSwitcher(meState());
    const button = await screen.findByRole("button", {
      name: /switch test role/i,
    });
    button.focus();
    await userEvent.keyboard("{ArrowDown}");
    const items = screen.getAllByRole("menuitemradio");
    await waitFor(() => expect(items[0]).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    // Blocked items stay reachable so their reason is read out.
    await userEvent.keyboard("{ArrowDown}");
    expect(items[2]).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(items[0]).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(items[2]).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("groups a long list by role type", async () => {
    const units = ["a", "b", "c", "d", "e", "f"].map((id) => ({
      ...CASE_FUND,
      key: `case:${id}`,
      label: `Case Worker, Unit ${id}`,
    }));
    renderSwitcher(meState({ choices: [OWN, ...units, HEAD_FUND] }));
    await userEvent.click(
      await screen.findByRole("button", { name: /switch test role/i }),
    );
    expect(
      screen.getByRole("group", { name: "Case Workers" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Heads of Unit" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Your own role" })).getAllByRole(
        "menuitemradio",
      ),
    ).toHaveLength(1);
  });

  it("a switch posts the key, refreshes the session, refetches what changed and goes home", async () => {
    const after = meState({
      currentKey: CASE_FUND.key,
      currentLabel: CASE_FUND.label,
      choices: [
        { ...OWN, current: false },
        { ...CASE_FUND, current: true },
        HEAD_FUND,
      ],
    });
    let releaseSwitch;
    let current = meState();
    const { api, queryClient, router } = renderSwitcher(() => current, {
      "POST /api/tester-access/switch": () =>
        new Promise((resolve) => {
          releaseSwitch = () => {
            current = after;
            resolve([200, after]);
          };
        }),
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    const button = await screen.findByRole("button", {
      name: /switch test role/i,
    });
    await userEvent.click(button);
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: /Case Worker, Fund/ }),
    );

    // While it runs: a spinner, and the control cannot be used again.
    const busy = await screen.findByRole("button", { name: /switching role/i });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");

    releaseSwitch();
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));

    const posted = calls(api, "POST", "/api/tester-access/switch");
    expect(posted).toHaveLength(1);
    expect(JSON.parse(posted[0][0].data)).toEqual({ key: CASE_FUND.key });
    expect(calls(api, "POST", "/api/Auth/refresh")).toHaveLength(1);
    // The refresh comes after the switch.
    const urls = api.adapter.mock.calls.map(([c]) => c.url);
    expect(urls.indexOf("/api/Auth/refresh")).toBeGreaterThan(
      urls.indexOf("/api/tester-access/switch"),
    );

    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["auth", "me"],
        ["tester", "me"],
        ["org", "me"],
        ["org", "departments"],
        ["admin", "departments"],
      ]),
    );
    expect(
      await screen.findByText(`Testing as ${CASE_FUND.label}`),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(`You are now testing as ${CASE_FUND.label}.`),
    ).toBeInTheDocument();
  });

  it("a refused switch shows the server's message and changes nothing", async () => {
    const message =
      "Ada Eze is the head of Fund. The switch would take their place.";
    const { api, queryClient, router } = renderSwitcher(meState(), {
      "POST /api/tester-access/switch": () => [400, { message, errors: {} }],
    });
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await userEvent.click(
      await screen.findByRole("button", { name: /switch test role/i }),
    );
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: /Case Worker, Fund/ }),
    );
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(calls(api, "POST", "/api/Auth/refresh")).toHaveLength(0);
    expect(invalidate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/tickets");
    expect(screen.queryByText(/Testing as/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /switch test role/i }),
    ).toBeEnabled();
  });

  it("picking the current choice only closes the menu", async () => {
    const { api } = renderSwitcher(meState());
    await userEvent.click(
      await screen.findByRole("button", { name: /switch test role/i }),
    );
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: /My own role/ }),
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(calls(api, "POST", "/api/tester-access/switch")).toHaveLength(0);
  });
});
