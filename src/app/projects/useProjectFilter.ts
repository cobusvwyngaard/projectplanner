// The project filter of the Board and the List view: kept in the address
// (?project=none or ?project=<id>), so it survives a reload and can be shared.

import { PROJECT_PARAM, parseProjectFilter, type ProjectFilter } from "../lib/projects";
import { setProjectFilter, useLocation } from "../router";
import { usePlanner } from "../store";

export function useProjectFilter(): [ProjectFilter, (filter: ProjectFilter) => void] {
  const projects = usePlanner((s) => s.projects);
  const { search } = useLocation();
  return [parseProjectFilter(search.get(PROJECT_PARAM), projects), setProjectFilter];
}
