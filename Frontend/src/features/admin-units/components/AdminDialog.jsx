import { useState } from "react";
import { UserSearch } from "lucide-react";
import { Button, Dialog, useToast } from "@/shared/ui";
import PickPersonDialog from "./PickPersonDialog.jsx";

const DESCRIPTION =
  "Works tickets like any member if they are in a unit, sees every ticket in the department, reassigns and assigns anywhere in it, and can cancel any unfinished ticket. The person must be a member or the head of an active unit in that department.";

function personName(person) {
  return person.fullName || person.userName;
}

/**
 * Name the Department Admin: the current one (listed first), anyone found with the person search
 * (the API accepts a member or the head of an active unit of the department), or nobody. The
 * search is the shared PickPersonDialog, shown in place of this dialog while it is open. The API's
 * refusals (for example, someone who works in no unit of the department) show as the message here.
 */
export default function AdminDialog({ department, onClose, onSave }) {
  const toast = useToast();
  const current = department.admin
    ? {
        id: department.admin.userId,
        fullName: department.admin.fullName,
        userName: department.admin.userName,
      }
    : null;
  const [chosen, setChosen] = useState(null);
  const [userId, setUserId] = useState(current?.id ?? "");
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  const choices = [
    current && { person: current, post: "Department Admin now" },
    chosen && chosen.id !== current?.id && { person: chosen, post: "Chosen" },
  ].filter(Boolean);

  const save = async (event) => {
    event.preventDefault();
    setFailure(null);
    setBusy(true);
    try {
      const result = await onSave(userId || null);
      toast.success(result.message);
      onClose();
    } catch (error) {
      setFailure(error.message);
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog
        open={!searching}
        onClose={onClose}
        title={`Department Admin of ${department.name}`}
        description={DESCRIPTION}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="admin-form" busy={busy}>
              Save
            </Button>
          </>
        }
      >
        <form id="admin-form" onSubmit={save} noValidate className="space-y-3">
          {failure && (
            <p
              role="alert"
              className="rounded-lg border border-danger bg-danger-light px-3 py-2 text-sm text-danger"
            >
              {failure}
            </p>
          )}
          <fieldset>
            <legend className="text-sm font-semibold text-ink">
              Department Admin
            </legend>
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
              {choices.map(({ person, post }) => (
                <li key={person.id}>
                  <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                    <input
                      type="radio"
                      name="department-admin"
                      checked={userId === person.id}
                      onChange={() => setUserId(person.id)}
                      className="h-4 w-4"
                    />
                    <span className="text-ink">{personName(person)}</span>
                    <span className="text-xs text-muted">{post}</span>
                  </label>
                </li>
              ))}
              <li>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                  <input
                    type="radio"
                    name="department-admin"
                    checked={userId === ""}
                    onChange={() => setUserId("")}
                    className="h-4 w-4"
                  />
                  <span className="text-ink">No Department Admin</span>
                </label>
              </li>
            </ul>
          </fieldset>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setSearching(true)}
          >
            <UserSearch aria-hidden="true" size={16} />
            {current || chosen ? "Choose someone else" : "Choose a person"}
          </Button>
        </form>
      </Dialog>
      <PickPersonDialog
        open={searching}
        onClose={() => setSearching(false)}
        title={`Choose the Department Admin of ${department.name}`}
        description="A member or the head of an active unit in this department."
        onPick={(person) => {
          setChosen(person);
          setUserId(person.id);
          setFailure(null);
          setSearching(false);
        }}
      />
    </>
  );
}
