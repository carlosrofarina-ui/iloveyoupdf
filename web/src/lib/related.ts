import { TOOLS, type Tool } from "@/lib/tools";

export const STEPS = [1, 2, 3] as const;
export const FAQS = [1, 2, 3, 4] as const;

/** Up to 6 tools of the same group first, then neighbours from the catalog. */
export function related(tool: Tool, n = 6): Tool[] {
  const same = TOOLS.filter((t) => t.group === tool.group && t.id !== tool.id);
  const rest = TOOLS.filter((t) => t.group !== tool.group);
  return [...same, ...rest].slice(0, n);
}
