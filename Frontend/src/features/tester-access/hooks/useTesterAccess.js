import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SESSION_KEY, refreshSession } from "@/features/auth";
import { unitKeys } from "@/features/admin-units";
import { ORG_DEPARTMENTS_KEY, ORG_ME_KEY } from "@/features/org";
import { request } from "@/shared/lib/http";
import {
  getTesterMe,
  listTesterOptions,
  listTesters,
  removeTester,
  saveTester,
  switchTesterRole,
} from "../api/endpoints.js";

export const testerKeys = {
  all: ["tester"],
  me: ["tester", "me"],
  list: ["tester", "list"],
  options: ["tester", "options"],
};

/**
 * GET /api/tester-access/me. Refetched when the window regains focus, but only where the switcher
 * is on: where the server said available: false (Production) nothing more is ever asked.
 */
export function useTesterMe({ enabled = true } = {}) {
  return useQuery({
    queryKey: testerKeys.me,
    queryFn: () => request(getTesterMe),
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: (query) => query.state.data?.available === true,
  });
}

/** The switcher is on here and this person is a tester: the only case the header shows anything. */
export const canSwitch = (me) => Boolean(me?.available && me?.isTester);

/**
 * What a switch can change, refetched (and waited for) before the app moves on: the session (its
 * roles), the switcher itself, the person's place in the organisation and the unit lists. Every
 * other query is marked stale too, since what it shows depended on the old place.
 */
const AFTER_SWITCH = [
  SESSION_KEY,
  testerKeys.me,
  ORG_ME_KEY,
  ORG_DEPARTMENTS_KEY,
  unitKeys.departments,
];

/**
 * POST /switch, then POST /api/Auth/refresh so the token carries the new roles, then the refetches.
 * Resolves { state, refreshed }; refreshed is false when the new session could not be fetched (the
 * switch itself happened). A failed switch throws and leaves the cache as it was.
 */
export function useSwitchTesterRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (key) => {
      const state = await request(switchTesterRole, { body: { key } });
      const refreshed = await refreshSession();
      queryClient.setQueryData(testerKeys.me, state);
      await Promise.all(
        AFTER_SWITCH.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      queryClient.invalidateQueries({ refetchType: "none" });
      return { state, refreshed };
    },
  });
}

/** 409: the switcher is not on in this environment. */
export const isSwitcherOff = (error) => error?.status === 409;

export function useTesters({ enabled = true } = {}) {
  return useQuery({
    queryKey: testerKeys.list,
    queryFn: () => request(listTesters),
    enabled,
  });
}

export function useTesterOptions({ enabled = true } = {}) {
  return useQuery({
    queryKey: testerKeys.options,
    queryFn: () => request(listTesterOptions),
    enabled,
    staleTime: 60_000,
  });
}

/**
 * Saving or removing a tester can move them in or out of units (removal hands their places back),
 * so the unit lists and org views are refreshed with the tester list.
 */
function useTesterAdminMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: testerKeys.list });
      queryClient.invalidateQueries({ queryKey: unitKeys.departments });
      queryClient.invalidateQueries({ queryKey: ORG_DEPARTMENTS_KEY });
    },
  });
}

export function useSaveTester() {
  return useTesterAdminMutation(({ userId, keys }) =>
    request(saveTester, { body: { userId, keys } }),
  );
}

export function useRemoveTester() {
  return useTesterAdminMutation((userId) =>
    request(removeTester, { params: { userId } }),
  );
}
