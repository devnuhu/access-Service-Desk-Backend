/** The report spec fields the run dialog's filters set; an empty list means "all". */
export const FILTER_KEYS = [
  "unitIds",
  "categoryIds",
  "priorities",
  "assigneeIds",
];

/** The filters a definition carries, every list present (possibly empty). */
export function filtersOf(definition) {
  return Object.fromEntries(
    FILTER_KEYS.map((key) => [key, definition?.[key] ?? []]),
  );
}

/** How many choices the filters hold in all. */
export const filterCount = (filters) =>
  FILTER_KEYS.reduce((sum, key) => sum + (filters[key]?.length ?? 0), 0);
