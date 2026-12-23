import { Hand, UserRoundCog } from "lucide-react";
import { Link } from "react-router-dom";
import { PriorityChip } from "@/features/catalogue";
import { Button, Spinner } from "@/shared/ui";
import { formatWat } from "@/shared/lib/time";
import usePickAndOpen from "../hooks/usePickAndOpen.js";
import usePickable from "../hooks/usePickable.js";
import { ASSIGNMENT_PANEL_ID } from "./AssignmentPanel.jsx";
import { sinceText } from "../ticketText.js";

/** "2 hours", "just now": how long a ticket has waited in the pool. */
const waited = (createdAt) => sinceText(createdAt).replace(/ ago$/, "");

/**
 * One page of the unit pool: New tickets nobody holds yet, oldest first, each with its subject.
 * Pick takes one and opens it, on the rows I may pick (a member of the unit who handles the category,
 * or its head: usePickable). Other rows (a Department Admin sees every unit of the department) get
 * Assign, which opens the ticket at its Assignment panel. `selected` (a Set of ids) with
 * `onSelect(ticket, on)` and `onSelectAll(tickets, on)` adds checkboxes for Pick in bulk, on the
 * rows I may pick of the page shown. PoolPanel adds the search, chips and pager.
 */
export default function PoolTable({
  pool,
  showUnit,
  emptyText,
  selected,
  onSelect,
  onSelectAll,
}) {
  const { pick, picking } = usePickAndOpen();
  const canPick = usePickable();
  const items = pool.data?.items ?? [];
  const pickable = items.filter(canPick);

  if (pool.isLoading) {
    return (
      <div className="px-5 py-10 text-center text-muted">
        <Spinner label="Loading the unit pool…" />
      </div>
    );
  }
  if (pool.isError) {
    return (
      <p role="alert" className="px-5 py-10 text-center text-sm text-danger">
        {pool.error.message}
      </p>
    );
  }
  if (!items.length) {
    return (
      <p className="px-5 py-10 text-center text-sm text-muted">{emptyText}</p>
    );
  }

  return (
    <div
      className={`overflow-x-auto ${pool.isPlaceholderData ? "opacity-60" : ""}`}
    >
      <table className="mt-2 w-full text-left text-sm">
        <thead className="border-b border-line bg-page/60 text-[12px] font-semibold tracking-wider text-muted uppercase">
          <tr>
            {selected && (
              <th scope="col" className="w-10 py-4 pl-5">
                {pickable.length > 0 ? (
                  <input
                    type="checkbox"
                    aria-label="Select every ticket on this page"
                    checked={pickable.every((t) => selected.has(t.id))}
                    onChange={(event) =>
                      onSelectAll(pickable, event.target.checked)
                    }
                    className="h-4 w-4 accent-brand-navy"
                  />
                ) : (
                  <span className="sr-only">Select</span>
                )}
              </th>
            )}
            <th scope="col" className="px-5 py-4">
              Ticket
            </th>
            {showUnit && (
              <th scope="col" className="px-5 py-4">
                Unit
              </th>
            )}
            <th scope="col" className="px-5 py-4">
              Category
            </th>
            <th scope="col" className="px-5 py-4">
              Priority
            </th>
            <th scope="col" className="px-5 py-4">
              Waiting
            </th>
            <th scope="col" className="px-5 py-4">
              <span className="sr-only">Pick or assign</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((ticket) => {
            const mayPick = canPick(ticket);
            return (
              <tr key={ticket.id} data-testid={`pool-${ticket.reference}`}>
                {selected && (
                  <td className="w-10 py-3 pl-5">
                    {mayPick && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${ticket.reference}`}
                        checked={selected.has(ticket.id)}
                        onChange={(event) =>
                          onSelect(ticket, event.target.checked)
                        }
                        className="h-4 w-4 accent-brand-navy"
                      />
                    )}
                  </td>
                )}
                <td className="max-w-md px-5 py-3">
                  <span className="block font-semibold whitespace-nowrap text-brand-navy">
                    {ticket.reference}
                  </span>
                  <span
                    data-testid="pool-subject"
                    className="line-clamp-2 text-body"
                  >
                    {ticket.subject}
                  </span>
                </td>
                {showUnit && <td className="px-5 py-3">{ticket.unitName}</td>}
                <td className="px-5 py-3 text-ink">{ticket.categoryName}</td>
                <td className="px-5 py-3">
                  <PriorityChip priority={ticket.priority} />
                </td>
                <td className="px-5 py-3 whitespace-nowrap">
                  <time
                    dateTime={ticket.createdAt}
                    title={formatWat(ticket.createdAt)}
                  >
                    {waited(ticket.createdAt)}
                  </time>
                </td>
                <td className="px-5 py-3 text-right">
                  {mayPick ? (
                    <Button
                      size="sm"
                      busy={picking === ticket.id}
                      disabled={Boolean(picking)}
                      onClick={() => pick(ticket)}
                    >
                      <Hand aria-hidden="true" size={14} />
                      Pick <span className="sr-only">{ticket.reference}</span>
                    </Button>
                  ) : (
                    <Link
                      to={`/tickets/id/${ticket.id}#${ASSIGNMENT_PANEL_ID}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold whitespace-nowrap text-brand-navy hover:border-brand-navy"
                    >
                      <UserRoundCog aria-hidden="true" size={14} />
                      Assign <span className="sr-only">{ticket.reference}</span>
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
