import { useMyCategories } from "@/features/catalogue";
import { useMyOrganisation } from "@/features/org";

/**
 * Whether I may pick a pool ticket, with the server's rule: I am a member of its unit (org/me), and
 * I head that unit or handle its category (GET /api/catalogue/mine). A Department Admin also sees
 * the pool of the department's other units, and every category of their own; for those rows the
 * server answers 403, so they get "Assign" instead. Until my categories load (or if they fail) a
 * member is given Pick and the server decides.
 * @returns {(ticket: { unitId: string, categoryId: string }) => boolean}
 */
export default function usePickable() {
  const org = useMyOrganisation();
  const mine = useMyCategories();
  return (ticket) => {
    const unit = (org.data?.departments ?? [])
      .flatMap((department) => department.units)
      .find((u) => u.id === ticket.unitId && u.isMember);
    if (!unit) return false;
    if (unit.isHead || !mine.data) return true;
    return mine.data.some(
      (place) =>
        place.unitId === ticket.unitId &&
        place.categories.some((category) => category.id === ticket.categoryId),
    );
  };
}
