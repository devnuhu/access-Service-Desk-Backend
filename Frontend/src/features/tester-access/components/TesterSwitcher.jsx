import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronDown, FlaskConical } from "lucide-react";
import { Spinner, useToast } from "@/shared/ui";
import {
  canSwitch,
  useSwitchTesterRole,
  useTesterMe,
} from "../hooks/useTesterAccess.js";
import { groupChoices } from "../options.js";

/** More choices than this: shown under role-type headings. */
const GROUP_AFTER = 6;

const isOwn = (key) => key?.toLowerCase() === "own";

/** The menu's items in screen order (blocked ones too: they stay focusable so their reason is read out). */
const menuItems = (menu) => [
  ...(menu?.querySelectorAll('[role="menuitemradio"]') ?? []),
];

/**
 * "Testing as <role>": an orange chip in the header whenever a tester acts as anything but their
 * own role, so nobody mistakes it for real access. Text, not colour alone.
 */
export function TestingChip({ label }) {
  return (
    <span
      title={`Testing as ${label}`}
      className="inline-flex max-w-40 min-w-0 items-center gap-1.5 rounded-md bg-brand-orange-light px-2 py-1 text-xs font-semibold text-brand-orange-ink ring-1 ring-brand-orange-ink/30 ring-inset sm:max-w-xs"
    >
      <FlaskConical aria-hidden="true" size={14} className="shrink-0" />
      <span className="truncate">Testing as {label}</span>
    </span>
  );
}

function ChoiceItem({ choice, describedBy, onPick }) {
  const blocked = Boolean(choice.blockedReason);
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={choice.current}
      aria-disabled={blocked || undefined}
      aria-describedby={blocked ? describedBy : undefined}
      tabIndex={-1}
      onClick={() => !blocked && onPick(choice)}
      className={`flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy ${
        blocked
          ? "cursor-not-allowed text-muted"
          : "text-ink hover:bg-page focus:bg-page"
      } ${choice.current ? "font-semibold" : "font-medium"}`}
    >
      <Check
        aria-hidden="true"
        size={16}
        className={`mt-0.5 shrink-0 ${choice.current ? "text-brand-green-ink" : "invisible"}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block">{choice.label}</span>
        {choice.current && (
          <span className="block text-xs font-normal text-brand-green-text">
            Current
          </span>
        )}
        {blocked && (
          <span id={describedBy} className="block text-xs font-normal">
            {choice.blockedReason}
          </span>
        )}
      </span>
    </button>
  );
}

function SwitcherMenu({ me }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const baseId = useId();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const switching = useSwitchTesterRole();
  const navigate = useNavigate();
  const toast = useToast();
  const busy = switching.isPending;
  const testing = !isOwn(me.currentKey);

  const grouped = me.choices.length > GROUP_AFTER;
  const groups = grouped
    ? groupChoices(me.choices)
    : [{ role: "all", label: null, choices: me.choices }];
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  const focusItem = (index) => {
    const list = menuItems(menuRef.current);
    if (list.length) list[(index + list.length) % list.length].focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    // The current choice first, else the first one.
    const list = menuItems(menuRef.current);
    (
      list.find((item) => item.getAttribute("aria-checked") === "true") ??
      list[0]
    )?.focus();
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  const onMenuKeyDown = (event) => {
    const list = menuItems(menuRef.current);
    const index = list.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItem(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItem(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusItem(list.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      close(false);
    }
  };

  const pick = async (choice) => {
    close();
    if (choice.current) return;
    try {
      const { state, refreshed } = await switching.mutateAsync(choice.key);
      if (refreshed) {
        toast.success(
          isOwn(state.currentKey)
            ? "You are back to your own role."
            : `You are now testing as ${state.currentLabel}.`,
        );
      } else {
        toast.error(
          "Your role was switched, but your session could not be refreshed. Sign out and sign in again.",
        );
      }
      // The page you were on may not be allowed in the new role.
      navigate("/");
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      {testing && <TestingChip label={me.currentLabel} />}
      <div ref={rootRef} className="relative">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && !open) {
              event.preventDefault();
              setOpen(true);
            }
          }}
          disabled={busy}
          aria-busy={busy || undefined}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-haspopup="menu"
          className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm font-semibold text-brand-navy hover:bg-brand-navy-light disabled:cursor-wait disabled:text-muted"
        >
          {busy ? (
            <Spinner size={16} />
          ) : (
            <FlaskConical aria-hidden="true" size={16} />
          )}
          <span className="hidden lg:inline">
            {busy ? "Switching…" : "Switch role"}
          </span>
          <span className="sr-only lg:hidden">
            {busy ? "Switching role…" : "Switch test role"}
          </span>
          <ChevronDown aria-hidden="true" size={14} className="text-muted" />
        </button>

        {open && (
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Test as"
            onKeyDown={onMenuKeyDown}
            className="absolute right-0 z-40 mt-2 max-h-[70vh] w-80 overflow-y-auto rounded-card border border-line bg-white p-1.5 text-body shadow-xl"
          >
            <p className="px-3 pt-1.5 pb-2 text-xs text-muted">
              Staging only. Switching changes your place in the units; the page
              reloads at the dashboard.
            </p>
            {groups.map((group, groupIndex) => {
              const headingId = `${baseId}-${group.role}`;
              return (
                <div
                  key={group.role}
                  role="group"
                  aria-labelledby={group.label ? headingId : undefined}
                  className="border-t border-line py-1 first-of-type:border-t-0"
                >
                  {group.label && (
                    <p
                      id={headingId}
                      className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase"
                    >
                      {group.label}
                    </p>
                  )}
                  {group.choices.map((choice, index) => (
                    <ChoiceItem
                      key={choice.key}
                      choice={choice}
                      describedBy={`${baseId}-reason-${groupIndex}-${index}`}
                      onPick={pick}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The header's role switcher for staging testers. Renders nothing (and asks nothing more) unless
 * GET /api/tester-access/me says the switcher is on here and this person is a tester.
 */
export default function TesterSwitcher() {
  const { data } = useTesterMe();
  if (!canSwitch(data)) return null;
  return <SwitcherMenu me={data} />;
}
