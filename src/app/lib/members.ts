// How the sidebar names the people in the planner. The names come from the
// users list; this only decides how many fit.

/** "Cobus & Janice" for two, the first two and "+N" for more, a single name for one. */
export function memberSummary(names: readonly string[]): string {
  if (names.length <= 2) return names.join(" & ");
  return `${names[0]} & ${names[1]} +${names.length - 2}`;
}
