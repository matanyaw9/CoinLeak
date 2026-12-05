// The one click rule of the Home charts (spec 48 A, F102): a category that
// holds others opens one level down, any other goes back to all categories.
// A click never leaves Home; "Jump to transactions" is its own, separate act.

import type { CategoryIndex } from "@/lib/categories";

export type CategoryClick = { kind: "drill"; id: number } | { kind: "all" };

/** `id` is null for uncategorized and undefined for an "Other" bucket: neither holds anything. */
export function clickOf(index: CategoryIndex, id: number | null | undefined): CategoryClick {
  if (typeof id === "number" && (index.children.get(id)?.length ?? 0) > 0) return { kind: "drill", id };
  return { kind: "all" };
}

/** The categories opened, top level first, after a click on `id`. */
export function pathAfterClick(path: number[], index: CategoryIndex, id: number | null | undefined): number[] {
  const click = clickOf(index, id);
  return click.kind === "drill" ? [...path, click.id] : [];
}

/** Back one level. */
export const pathBack = (path: number[]): number[] => path.slice(0, -1);

/** Recharts gives the hovered point's index as text ("3"), or nothing: a number or undefined. */
export const tooltipIndex = (index: unknown): number | undefined => {
  const n = index == null || index === "" ? NaN : Number(index);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
};
