import { describe, expect, it } from "vitest";
import {
  groupChoices,
  groupOptions,
  initialTicks,
  keysOfRole,
  toggleKeys,
} from "./options.js";

const option = (key, role, dept, unit) => ({
  key,
  label: key,
  role,
  departmentId: dept,
  departmentName: dept?.toUpperCase() ?? null,
  unitId: unit ?? null,
  unitName: unit?.toUpperCase() ?? null,
});

// The server's order: per department its HOD, then per unit Case Worker, Head, Admin.
const OPTIONS = [
  option("hod:d-cp", "HOD", "d-cp"),
  option("case:u-fund", "CaseWorker", "d-cp", "u-fund"),
  option("head:u-fund", "HeadOfUnit", "d-cp", "u-fund"),
  option("admin:u-fund", "DepartmentAdmin", "d-cp", "u-fund"),
  option("case:u-rf", "CaseWorker", "d-cp", "u-rf"),
  option("head:u-rf", "HeadOfUnit", "d-cp", "u-rf"),
  option("admin:u-rf", "DepartmentAdmin", "d-cp", "u-rf"),
  option("hod:d-bp", "HOD", "d-bp"),
  option("case:u-pay", "CaseWorker", "d-bp", "u-pay"),
  option("head:u-pay", "HeadOfUnit", "d-bp", "u-pay"),
  option("admin:u-pay", "DepartmentAdmin", "d-bp", "u-pay"),
];

describe("tester options", () => {
  it("groups by department then unit, with the HOD on the department", () => {
    const groups = groupOptions(OPTIONS);
    expect(groups.map((d) => d.id)).toEqual(["d-cp", "d-bp"]);
    expect(groups[0].hod.key).toBe("hod:d-cp");
    expect(groups[0].units.map((u) => u.id)).toEqual(["u-fund", "u-rf"]);
    expect(groups[0].units[0].options.map((o) => o.role)).toEqual([
      "CaseWorker",
      "HeadOfUnit",
      "DepartmentAdmin",
    ]);
  });

  it("keys of one role type, and toggling them all on then off", () => {
    const heads = keysOfRole(OPTIONS, "HeadOfUnit");
    expect(heads).toEqual(["head:u-fund", "head:u-rf", "head:u-pay"]);
    const on = toggleKeys(new Set(["case:u-fund"]), heads);
    expect([...on].sort()).toEqual([...heads, "case:u-fund"].sort());
    const off = toggleKeys(on, heads);
    expect([...off]).toEqual(["case:u-fund"]);
    // Some ticked, not all: the button ticks the rest.
    expect([...toggleKeys(new Set(["head:u-rf"]), heads)].sort()).toEqual(
      [...heads].sort(),
    );
  });

  it("earlier ticks match today's options without regard to case; gone ones are dropped", () => {
    expect([...initialTicks(["CASE:U-FUND", "head:u-gone"], OPTIONS)]).toEqual([
      "case:u-fund",
    ]);
  });

  it("header choices: own first, then the role types in order", () => {
    const groups = groupChoices([
      { key: "hod:d-cp", role: "HOD" },
      { key: "case:u-fund", role: "CaseWorker" },
      { key: "own", role: "Requester" },
      { key: "case:u-rf", role: "CaseWorker" },
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "Your own role",
      "Case Workers",
      "Heads of Department",
    ]);
    expect(groups[1].choices.map((c) => c.key)).toEqual([
      "case:u-fund",
      "case:u-rf",
    ]);
  });
});
