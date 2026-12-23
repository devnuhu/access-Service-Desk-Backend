/**
 * The categories that match a search, best first: a name that starts with the words, then a name
 * that contains them, then a department name or code that does. Case is ignored. Within a rank the
 * catalogue's order stays (department, then the category's own order).
 */
export function matchCategories(categories, text) {
  const term = text.trim().toLowerCase();
  if (!term) return categories;
  const rank = (category) => {
    const name = category.name.toLowerCase();
    if (name.startsWith(term)) return 0;
    if (name.includes(term)) return 1;
    const department = `${category.departmentName ?? ""} ${category.departmentCode ?? ""}`;
    return department.toLowerCase().includes(term) ? 2 : -1;
  };
  return categories
    .map((category, index) => ({ category, index, rank: rank(category) }))
    .filter((match) => match.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((match) => match.category);
}
