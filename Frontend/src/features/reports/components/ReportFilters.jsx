import { useId, useState } from "react";
import { ChevronDown, Filter } from "lucide-react";
import { Button, Spinner } from "@/shared/ui";
import { FILTER_KEYS, filterCount as count, filtersOf } from "../filters.js";
import useFilterChoices from "../hooks/useFilterChoices.js";

/** One list of checkboxes: a fieldset, scrolling past a few rows. */
function CheckList({ label, items, selected, onChange, loading, empty }) {
  const chosen = new Set(selected);
  const toggle = (id, on) =>
    onChange(on ? [...selected, id] : selected.filter((x) => x !== id));
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold text-ink">
        {label}
        {selected.length > 0 && (
          <span className="ml-1 font-normal text-muted">
            ({selected.length})
          </span>
        )}
      </legend>
      <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-line bg-white">
        {loading && !items.length ? (
          <div className="px-3 py-3 text-muted">
            <Spinner label="Loading…" />
          </div>
        ) : !items.length ? (
          <p className="px-3 py-3 text-xs text-muted">{empty}</p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.id}>
                <label className="flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen.has(item.id)}
                    onChange={(event) => toggle(item.id, event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-brand-navy"
                  />
                  <span className="min-w-0">
                    <span className="text-ink">{item.label}</span>
                    {item.group && (
                      <span className="block text-xs text-muted">
                        {item.group}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </fieldset>
  );
}

/**
 * Unit, category, priority and person filters for a report run (the spec's unitIds, categoryIds,
 * priorities and assigneeIds). Folded until "Filters" is pressed; the choices load then, inside the
 * viewer's scope (useFilterChoices). Ticks take effect with "Apply filters"; "Clear filters" drops
 * them all. `value` is the filters on screen; `onApply(filters)` runs the report with new ones.
 */
export default function ReportFilters({ value, onApply }) {
  const panelId = useId();
  const [open, setOpen] = useState(() => count(value) > 0);
  const [draft, setDraft] = useState(value);
  const choices = useFilterChoices({ enabled: open });
  const active = count(value);
  const set = (key) => (list) => setDraft((d) => ({ ...d, [key]: list }));
  const dirty = FILTER_KEYS.some(
    (key) =>
      draft[key].length !== value[key].length ||
      draft[key].some((id) => !value[key].includes(id)),
  );

  return (
    <div className="rounded-lg border border-line bg-page/40">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-ink"
      >
        <Filter aria-hidden="true" size={15} className="text-brand-navy" />
        Filters
        <span className="font-normal text-muted">
          {active
            ? `${active} chosen`
            : "Unit, category, priority and person: all"}
        </span>
        <ChevronDown
          aria-hidden="true"
          size={16}
          className={`ml-auto text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div id={panelId} className="space-y-3 border-t border-line px-3 py-3">
          {choices.error && (
            <p role="alert" className="text-sm text-danger">
              {choices.error}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <CheckList
              label="Unit"
              items={choices.units}
              selected={draft.unitIds}
              onChange={set("unitIds")}
              loading={choices.loading}
              empty="No units in your reports."
            />
            <CheckList
              label="Category"
              items={choices.categories}
              selected={draft.categoryIds}
              onChange={set("categoryIds")}
              loading={choices.loading}
              empty="No categories in your reports."
            />
            <CheckList
              label="Priority"
              items={choices.priorities}
              selected={draft.priorities}
              onChange={set("priorities")}
              loading={false}
              empty=""
            />
            <CheckList
              label="Person"
              items={choices.people}
              selected={draft.assigneeIds}
              onChange={set("assigneeIds")}
              loading={choices.loading}
              empty="No people in your reports."
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!dirty} onClick={() => onApply(draft)}>
              Apply filters
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!active && !count(draft)}
              onClick={() => {
                const none = filtersOf(null);
                setDraft(none);
                onApply(none);
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
