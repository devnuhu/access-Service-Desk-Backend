import { Chip } from "@/shared/ui";

/**
 * In place of a "Waiting" chip on a cancelled ticket: it will never get a first response or run
 * against a deadline, so it shows a neutral (grey) chip, never an amber or red warning.
 */
export default function CancelledChip() {
  return (
    <Chip tone="grey" data-testid="cancelled-chip">
      Cancelled
    </Chip>
  );
}
