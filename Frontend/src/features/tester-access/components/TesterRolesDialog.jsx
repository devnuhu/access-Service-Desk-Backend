import { useId, useState } from "react";
import { Info } from "lucide-react";
import { roleLabel } from "@/shared/lib/roles";
import { Button, Dialog, InlineRetry, Spinner, useToast } from "@/shared/ui";
import { useSaveTester, useTesterOptions } from "../hooks/useTesterAccess.js";
import {
  allTicked,
  groupOptions,
  initialTicks,
  keysOfRole,
  rolePlural,
  TESTER_ROLES,
  toggleKeys,
} from "../options.js";

export const PICKER_NOTE =
  "A tester acts as one ticked role at a time. A Head, Head of Department or Department Admin place held by real staff cannot be taken; the switch is refused and names them.";

/** One option: the short role on screen, the server's full label ("Case Worker, Fund (CP)") as its name. */
function OptionBox({ option, checked, onToggle }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-page">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => onToggle(option.key)}
        aria-label={option.label}
        className="h-4 w-4 accent-brand-navy"
      />
      <span aria-hidden="true">{roleLabel(option.role)}</span>
    </label>
  );
}

/**
 * The roles a tester may switch between: every option from GET /options, by department and unit,
 * with Select all and Select all <role type>. Saves with PUT /api/tester-access (replaces the
 * earlier ticks). Mounted only while open, so it starts fresh each time.
 */
export default function TesterRolesDialog({ person, onClose, onSaved }) {
  const toast = useToast();
  const options = useTesterOptions();
  const save = useSaveTester();
  const [ticks, setTicks] = useState(null);
  const [error, setError] = useState(null);
  const countId = useId();

  const list = options.data ?? [];
  // Until the first change: the keys saved earlier, matched to today's options.
  const ticked = ticks ?? initialTicks(person.keys, list);
  const departments = groupOptions(list);
  const allKeys = list.map((option) => option.key);

  const change = (next) => {
    setTicks(next);
    setError(null);
  };
  const toggleOne = (key) => change(toggleKeys(ticked, [key]));

  const submit = async () => {
    if (ticked.size === 0) {
      setError("Tick at least one role.");
      return;
    }
    try {
      // The server's order, so the list reads the same way every time.
      const keys = allKeys.filter((key) => ticked.has(key));
      const saved = await save.mutateAsync({ userId: person.userId, keys });
      toast.success(`${person.name} can now switch between the ticked roles.`);
      onSaved?.(saved);
      onClose();
    } catch (failure) {
      setError(failure.message);
    }
  };

  return (
    <Dialog
      open
      onClose={save.isPending ? undefined : onClose}
      size="wide"
      title={`Roles ${person.name} can test`}
      description="Tick the places this person may act in. Staging only."
      footer={
        <>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={submit}
            busy={save.isPending}
            disabled={!options.isSuccess}
            aria-describedby={countId}
          >
            Save
          </Button>
        </>
      }
    >
      <p className="flex items-start gap-2 rounded-lg border border-line bg-page px-3 py-2 text-sm text-body">
        <Info
          aria-hidden="true"
          size={16}
          className="mt-0.5 shrink-0 text-brand-navy"
        />
        <span>{PICKER_NOTE}</span>
      </p>

      {options.isLoading ? (
        <div className="py-10 text-center text-muted">
          <Spinner label="Loading roles…" />
        </div>
      ) : options.isError ? (
        <div className="mt-4">
          <InlineRetry
            message={options.error.message}
            onRetry={() => options.refetch()}
          />
        </div>
      ) : list.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">
          There are no active departments or units to test yet.
        </p>
      ) : (
        <>
          <div
            role="group"
            aria-label="Select several"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <Button
              size="sm"
              variant="secondary"
              onClick={() => change(toggleKeys(ticked, allKeys))}
            >
              {allTicked(ticked, allKeys) ? "Clear all" : "Select all"}
            </Button>
            {TESTER_ROLES.map((role) => {
              const keys = keysOfRole(list, role);
              if (!keys.length) return null;
              return (
                <Button
                  key={role}
                  size="sm"
                  variant="ghost"
                  onClick={() => change(toggleKeys(ticked, keys))}
                >
                  {allTicked(ticked, keys)
                    ? `Clear all ${rolePlural(role)}`
                    : `Select all ${rolePlural(role)}`}
                </Button>
              );
            })}
            <span
              id={countId}
              aria-live="polite"
              className="ml-auto text-sm text-muted"
            >
              {ticked.size} of {allKeys.length} ticked
            </span>
          </div>

          <div className="mt-4 space-y-4">
            {departments.map((department) => (
              <fieldset
                key={department.id}
                className="rounded-card border border-line"
              >
                <legend className="ml-3 px-1 text-sm font-semibold text-brand-navy">
                  {department.name}
                </legend>
                <div className="space-y-3 px-3 pt-1 pb-3">
                  {department.hod && (
                    <OptionBox
                      option={department.hod}
                      checked={ticked.has(department.hod.key)}
                      onToggle={toggleOne}
                    />
                  )}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {department.units.map((unit) => (
                      <fieldset
                        key={unit.id}
                        className="rounded-lg border border-line bg-page/40 px-2 pb-2"
                      >
                        <legend className="px-1 text-xs font-semibold text-ink">
                          {unit.name}
                        </legend>
                        {unit.options.map((option) => (
                          <OptionBox
                            key={option.key}
                            option={option}
                            checked={ticked.has(option.key)}
                            onToggle={toggleOne}
                          />
                        ))}
                      </fieldset>
                    ))}
                  </div>
                </div>
              </fieldset>
            ))}
          </div>
        </>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-danger/30 bg-danger-light px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
    </Dialog>
  );
}
