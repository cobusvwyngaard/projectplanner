// How the planner shows its people: the sidebar's summary of their names, and
// the colour each person's avatar takes. Names come from the users list.

/** "Cobus & Janice" for two, the first two and "+N" for more, a single name for one. */
export function memberSummary(names: readonly string[]): string {
  if (names.length <= 2) return names.join(" & ");
  return `${names[0]} & ${names[1]} +${names.length - 2}`;
}

/** The person colours in the design tokens (--person-1, --person-2). */
const PERSON_COLOURS = 2;

/**
 * Which person colour (1 or 2) a user's avatar takes: by their place in the list of
 * everyone's ids, oldest first. Ids are time-ordered, so a person keeps their colour
 * when someone joins; with more people than colours the colours repeat.
 */
export function personColour(userId: string, allIds: readonly string[]): number {
  const place = [...allIds].sort().indexOf(userId);
  return (Math.max(place, 0) % PERSON_COLOURS) + 1;
}
