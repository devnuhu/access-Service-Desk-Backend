import { z } from "zod";
import { defineEndpoint } from "../../../shared/lib/http/endpoint.js";

/**
 * The staging tester role switcher (TesterAccessController). The server decides everything: it
 * answers available: false wherever the switcher is off (always in Production), and a switch
 * changes the tester's real place in the units, so roles stay structure-derived. Failures answer
 * { message }: 400 not allowed, 403 not a tester / role not ticked, 404, 409 switcher off here.
 */

/** TesterChoiceDto: "own" (role Requester) or one ticked key. blockedReason names the real holder. */
const choiceSchema = z.object({
  key: z.string(),
  label: z.string(),
  role: z.string(),
  current: z.boolean(),
  blockedReason: z.string().nullable(),
});

/** TesterMeDto: what the header switcher needs. */
const testerMeSchema = z.object({
  available: z.boolean(),
  isTester: z.boolean(),
  currentKey: z.string(),
  currentLabel: z.string(),
  choices: z.array(choiceSchema),
});

/** TesterDto: a person set up as a tester. */
const testerSchema = z.object({
  userId: z.string(),
  userName: z.string(),
  fullName: z.string().nullable(),
  keys: z.array(z.string()),
  currentKey: z.string(),
  currentLabel: z.string(),
  enabledAt: z.string(),
});

// Any signed-in user. available: false (and nothing else) wherever the switcher is off.
export const getTesterMe = defineEndpoint({
  method: "GET",
  path: "/api/tester-access/me",
  response: testerMeSchema,
});

// The signed-in tester: "own" or a ticked key. The token keeps the old roles until POST /api/Auth/refresh.
export const switchTesterRole = defineEndpoint({
  method: "POST",
  path: "/api/tester-access/switch",
  body: z.object({ key: z.string().min(1) }),
  response: testerMeSchema,
});

// Super Admin. Per active department: Head of Department; per unit: Case Worker, Head of Unit, Department Admin.
export const listTesterOptions = defineEndpoint({
  method: "GET",
  path: "/api/tester-access/options",
  response: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      role: z.string(),
      departmentId: z.string().nullable(),
      departmentName: z.string().nullable(),
      unitId: z.string().nullable(),
      unitName: z.string().nullable(),
    }),
  ),
});

// Super Admin.
export const listTesters = defineEndpoint({
  method: "GET",
  path: "/api/tester-access",
  response: z.array(testerSchema),
});

// Super Admin. Replaces the earlier ticks. 400 Super Admin / already in a unit / nothing ticked; 409 off here.
export const saveTester = defineEndpoint({
  method: "PUT",
  path: "/api/tester-access",
  body: z.object({
    userId: z.string().min(1),
    keys: z.array(z.string()).min(1, "Tick at least one role."),
  }),
  response: testerSchema,
});

// Super Admin. The server hands the tester's places back first.
export const removeTester = defineEndpoint({
  method: "DELETE",
  path: "/api/tester-access/{userId}",
  response: z.object({ message: z.string() }),
});
