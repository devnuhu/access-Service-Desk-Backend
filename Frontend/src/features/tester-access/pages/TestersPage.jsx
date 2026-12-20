import { useState } from "react";
import { FlaskConical, UserPlus } from "lucide-react";
import { AddFromDirectoryDialog } from "@/features/admin-people";
import { formatWat } from "@/shared/lib/time";
import {
  Button,
  Card,
  Chip,
  ConfirmDialog,
  InlineRetry,
  MessageCard,
  PageHeader,
  Spinner,
  useToast,
} from "@/shared/ui";
import TesterRolesDialog from "../components/TesterRolesDialog.jsx";
import {
  isSwitcherOff,
  useRemoveTester,
  useTesterMe,
  useTesters,
} from "../hooks/useTesterAccess.js";

const nameOf = (tester) => tester.fullName || tester.userName;

function SwitcherOff() {
  return (
    <MessageCard icon={FlaskConical} title="Testers are not available here">
      The tester role switcher is switched off in this environment.
    </MessageCard>
  );
}

function TestersTable({ testers, onEdit, onRemove }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-page/60 text-[12px] font-semibold tracking-wider text-muted uppercase">
          <tr>
            <th scope="col" className="px-5 py-4">
              Name
            </th>
            <th scope="col" className="px-5 py-4">
              Ticked roles
            </th>
            <th scope="col" className="px-5 py-4">
              Acting as
            </th>
            <th scope="col" className="px-5 py-4">
              Enabled
            </th>
            <th scope="col" className="px-5 py-4">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {testers.map((tester) => {
            const testing = tester.currentKey.toLowerCase() !== "own";
            return (
              <tr key={tester.userId}>
                <td className="px-5 py-3">
                  <span className="block font-semibold text-ink">
                    {nameOf(tester)}
                  </span>
                  <span className="block text-xs text-muted">
                    {tester.userName}
                  </span>
                </td>
                <td className="px-5 py-3 whitespace-nowrap">
                  {tester.keys.length}{" "}
                  {tester.keys.length === 1 ? "role" : "roles"}
                </td>
                <td className="px-5 py-3">
                  {testing ? (
                    <Chip tone="orange" className="whitespace-normal">
                      {tester.currentLabel}
                    </Chip>
                  ) : (
                    <span className="text-body">{tester.currentLabel}</span>
                  )}
                </td>
                <td className="px-5 py-3 whitespace-nowrap text-body">
                  {formatWat(tester.enabledAt)}
                </td>
                <td className="px-5 py-3">
                  <span className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onEdit(tester)}
                      aria-label={`Edit roles for ${nameOf(tester)}`}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => onRemove(tester)}
                      aria-label={`Remove ${nameOf(tester)} as a tester`}
                    >
                      Remove
                    </Button>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Super Admin: who may use the staging role switcher, and which roles each may act in. Shown only
 * where GET /api/tester-access/me says the switcher is on; a 409 from the list means the same.
 */
export default function TestersPage() {
  const toast = useToast();
  const me = useTesterMe();
  const available = me.data?.available === true;
  const testers = useTesters({ enabled: available });
  const remove = useRemoveTester();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);

  const header = (
    <PageHeader
      title="Testers"
      description="Staging only. Let a person switch between ticked roles to test them."
      actions={
        available && (
          <Button onClick={() => setAdding(true)}>
            <UserPlus aria-hidden="true" size={16} />
            Add tester
          </Button>
        )
      }
    />
  );

  if (me.isLoading) {
    return (
      <div className="py-10 text-center text-muted">
        <Spinner label="Loading…" />
      </div>
    );
  }
  if (me.isError) {
    return (
      <div className="space-y-4">
        {header}
        <InlineRetry message={me.error.message} onRetry={() => me.refetch()} />
      </div>
    );
  }
  if (!available || isSwitcherOff(testers.error)) return <SwitcherOff />;

  const list = testers.data ?? [];

  const confirmRemove = async () => {
    try {
      const result = await remove.mutateAsync(removing.userId);
      toast.success(result.message);
      setRemoving(null);
    } catch (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="space-y-4">
      {header}

      <Card>
        {testers.isLoading ? (
          <div className="px-5 py-10 text-center text-muted">
            <Spinner label="Loading testers…" />
          </div>
        ) : testers.isError ? (
          <div className="px-5 py-6">
            <InlineRetry
              message={testers.error.message}
              onRetry={() => testers.refetch()}
            />
          </div>
        ) : list.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">
            No testers yet.
          </p>
        ) : (
          <TestersTable
            testers={list}
            onEdit={(tester) =>
              setEditing({
                userId: tester.userId,
                name: nameOf(tester),
                keys: tester.keys,
              })
            }
            onRemove={setRemoving}
          />
        )}
      </Card>

      <AddFromDirectoryDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(userId, person) => {
          // Someone already set up: their earlier ticks, so nothing is lost by accident.
          const existing = list.find((tester) => tester.userId === userId);
          setEditing({
            userId,
            name: person?.fullName || person?.userName || "this person",
            keys: existing?.keys ?? [],
          });
        }}
      />

      {editing && (
        <TesterRolesDialog person={editing} onClose={() => setEditing(null)} />
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title={removing ? `Remove ${nameOf(removing)} as a tester?` : ""}
        message="Their place in the units goes back to normal."
        confirmLabel="Remove"
        danger
        busy={remove.isPending}
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
