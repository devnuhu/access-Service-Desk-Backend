import { useState } from "react";
import { useSession } from "@/features/auth";
import { Button, Dialog, Spinner } from "@/shared/ui";
import { useReassignOptions, useTicketActions } from "../hooks/useTickets.js";
import ReassignDialog from "./ReassignDialog.jsx";
import { CancelDialog } from "./WorkflowDialogs.jsx";

/**
 * A row's "Actions" button (the Work queue's All requests tab). Nothing is decided here: on open it
 * asks the server what this person may do with this ticket (GET /api/tickets/{id}/actions and
 * /reassign-options) and offers only that: Assign (nobody holds it) or Reassign when canReassign,
 * Cancel when canCancel. With neither, it says so, with the server's reason when it gives one.
 */
export default function RowActions({ ticket }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Actions <span className="sr-only">for {ticket.reference}</span>
      </Button>
      {open && (
        <ActionsChoice
          ticket={ticket}
          onClose={() => setOpen(false)}
          onChoose={(next) => {
            setOpen(false);
            setDialog(next);
          }}
        />
      )}
      {dialog?.kind === "reassign" && (
        <ReassignDialog
          ticket={ticket}
          candidates={dialog.candidates}
          onClose={close}
        />
      )}
      {dialog?.kind === "cancel" && (
        <CancelDialog
          ticketId={ticket.id}
          forEveryone={dialog.forEveryone}
          onClose={close}
        />
      )}
    </>
  );
}

function ActionsChoice({ ticket, onClose, onChoose }) {
  const { user } = useSession();
  const actions = useTicketActions(ticket.id);
  const options = useReassignOptions(ticket.id);
  const loading = actions.isLoading || options.isLoading;
  const failure = actions.error ?? options.error;
  const canReassign = Boolean(options.data?.canReassign);
  const canCancel = Boolean(actions.data?.canCancel);
  const unheld = !ticket.assignee;

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Actions for ${ticket.reference}`}
      description={ticket.subject}
    >
      {loading ? (
        <div className="py-4 text-center text-muted">
          <Spinner label="Checking what you can do…" />
        </div>
      ) : failure ? (
        <p role="alert" className="text-sm text-danger">
          {failure.message}
        </p>
      ) : canReassign || canCancel ? (
        <div className="flex flex-col gap-2">
          {canReassign && (
            <Button
              variant="secondary"
              onClick={() =>
                onChoose({
                  kind: "reassign",
                  candidates: options.data.candidates ?? [],
                })
              }
            >
              {unheld ? "Assign" : "Reassign"}
            </Button>
          )}
          {canCancel && (
            <Button
              variant="danger"
              onClick={() =>
                onChoose({
                  kind: "cancel",
                  forEveryone: ticket.requester?.userId !== user?.id,
                })
              }
            >
              Cancel ticket
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted" data-testid="no-row-actions">
          {options.data?.reason ??
            "There is nothing you can do with this ticket from here."}
        </p>
      )}
    </Dialog>
  );
}
