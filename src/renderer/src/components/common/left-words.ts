// Why "what was left" is below zero, for its words and color: spending beat
// income (overspent, red), or only money moved to savings took it there
// (not spending: plain). Owner's friend, 2026-12-05.

export type LeftReason = "fine" | "overspent" | "savings";

export function leftReason(summary: { income: number; spending: number; left: number }): LeftReason {
  if (summary.left >= 0) return "fine";
  return summary.spending > summary.income ? "overspent" : "savings";
}
