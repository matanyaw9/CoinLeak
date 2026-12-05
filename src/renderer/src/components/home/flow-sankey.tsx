// Draws core's nodes and links as a Sankey: names left of the first column,
// right of the last, above any middle one. Hover shows one tooltip that opens
// toward the middle and stays while the pointer moves into it, with "Jump to
// transactions" (spec 48 A); a link stands for its outer end. The names are one
// Tab stop (spec 45): Up and Down move, Enter or Space clicks, Backspace goes
// back, J jumps.

import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { ResponsiveContainer, Sankey, type SankeyLinkProps as LinkProps, type SankeyNodeProps as NodeProps } from "recharts";
import type { MoneyFlowLink, MoneyFlowNode } from "@shared/types";
import { s } from "@/strings";
import type { Slice } from "@/lib/categories";
import { useRoving } from "@/lib/roving";
import { cn } from "@/lib/utils";
import { ils, percent } from "@/lib/format";
import { ChartMenu, JumpTooltip, TipPopup, useTip } from "./hover-tip";

export interface FlowItem {
  node: MoneyFlowNode;
  name: string;
  color: string;
  /** Set when the name stands for a category: a click acts on it and Jump opens its transactions. */
  slice?: Slice;
  /** Clicking opens this group's own flow instead. */
  drill?: boolean;
  /** Drawn and named in the warning color. */
  warn?: boolean;
}

type Side = "start" | "middle" | "end";

/** The column each node is drawn in. */
export function sidesOf(count: number, links: MoneyFlowLink[]): Side[] {
  return Array.from({ length: count }, (_, i) => {
    const into = links.some((l) => l.target === i);
    const out = links.some((l) => l.source === i);
    return into && out ? "middle" : into ? "end" : "start";
  });
}

/** Node indexes in the order Up and Down walk them: column by column, each top to bottom. */
export function keyOrder(sides: Side[]): number[] {
  return (["start", "middle", "end"] as const).flatMap((column) => sides.flatMap((side, i) => (side === column ? [i] : [])));
}

/** What a click or Enter on an item does: open a category one level down, or go back to all (spec 48 A). */
export type FlowPick = { drill: number } | { all: true };

export function pickOf(item: FlowItem): FlowPick | null {
  if (item.drill && item.node.categoryId != null) return { drill: item.node.categoryId };
  return item.slice ? { all: true } : null;
}

export function FlowSankey({
  items,
  links,
  share,
  hoverFirst,
  takeFocus,
  onPick,
  onJump,
  onBack,
}: {
  items: FlowItem[];
  links: MoneyFlowLink[];
  /** What the tooltip's percentage is of. */
  share: { of: number; label: string };
  /** Demo screenshots: start hovering the first node on the right. */
  hoverFirst?: boolean;
  /** Focus the first name on the right once drawn (a level opened from the keyboard). */
  takeFocus?: boolean;
  onPick: (pick: FlowPick, byKeys: boolean) => void;
  /** Open this category's transactions. */
  onJump: (slice: Slice) => void;
  /** Back one level; undefined at the top. */
  onBack?: () => void;
}) {
  const sides = sidesOf(items.length, links);
  const order = keyOrder(sides);
  const { list, item: nameItem } = useRoving(order.map((i) => `${items[i]?.node.kind}:${items[i]?.node.categoryId}`));
  const wantsFocus = useRef(takeFocus);
  const middle = sides.indexOf("middle");
  const { box, tip, show, showAt, leave, keep, close } = useTip<number>();
  const hover = tip?.value;
  const shown = useRef(false);
  useEffect(() => {
    const first = sides.indexOf("end");
    if (!hoverFirst || shown.current || first < 0) return;
    shown.current = true;
    showAt(first, 760, 70, true);
  });

  // A link stands for its end that is not in the middle.
  const outer = (link: number): number => {
    const l = links[link];
    if (!l) return -1;
    return sides[l.target] === "end" ? l.target : l.source;
  };
  const hovered = hover !== undefined ? items[hover] : undefined;
  const clickable = (item: FlowItem | undefined) => Boolean(item && pickOf(item));
  const pick = (item: FlowItem, byKeys: boolean) => {
    const what = pickOf(item);
    if (what) onPick(what, byKeys);
  };
  const jump = (item: FlowItem | undefined) => {
    if (!item?.slice) return;
    close();
    onJump(item.slice);
  };
  const hintOf = (item: FlowItem) => {
    const what = pickOf(item);
    if (!what) return undefined;
    return "drill" in what ? s.chartJump.open(item.name) : s.chartJump.all;
  };
  // Same node or link: the tooltip stays where it is, so the pointer can reach its Jump button.
  const hoverItem = (e: MouseEvent<SVGGraphicsElement>, i: number) => (tip && tip.value === i ? keep() : show(i, e));

  const node = (p: NodeProps) => {
    const item = items[p.index];
    if (!item) return null;
    const side = sides[p.index] ?? "start";
    const dim = hover !== undefined && hover !== p.index && p.index !== middle && hover !== middle;
    const tx = side === "start" ? p.x - 10 : side === "end" ? p.x + p.width + 10 : p.x + p.width / 2;
    const ty = side === "middle" ? p.y - 10 : p.y + p.height / 2;
    const roving = nameItem(order.indexOf(p.index));
    return (
      <g
        // An SVG group takes focus like any element; roving types it as an HTML one.
        ref={(el) => {
          roving.ref(el as unknown as HTMLElement | null);
          if (el && wantsFocus.current && p.index === sides.indexOf("end")) {
            wantsFocus.current = false;
            el.focus({ preventScroll: true });
          }
        }}
        tabIndex={roving.tabIndex}
        role={clickable(item) ? "button" : "img"}
        aria-label={`${item.name} ${ils(item.node.amount, { decimals: false })}`}
        className={cn("outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid", clickable(item) && "cursor-pointer")}
        opacity={dim ? 0.45 : 1}
        onMouseMove={(e) => hoverItem(e, p.index)}
        onMouseLeave={leave}
        onClick={() => pick(item, false)}
        onFocus={(e) => {
          roving.onFocus();
          // The tooltip a hover shows, at the bar. A mouse click keeps the mouse's own.
          if (e.currentTarget.matches(":focus-visible")) {
            showAt(p.index, side === "end" ? p.x : p.x + p.width, p.y + p.height / 2, side === "end");
          }
        }}
        onBlur={(e) => {
          roving.onBlur(e);
          close();
        }}
        onKeyDown={(e) => {
          if (e.key === "Backspace" && onBack) {
            e.preventDefault();
            return onBack();
          }
          if ((e.key === "j" || e.key === "J") && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            return jump(item);
          }
          // Enter or Space presses the name, as on any button.
          if (e.key !== "Enter" && e.key !== " ") return roving.onKeyDown(e as unknown as KeyboardEvent<HTMLElement>);
          e.preventDefault();
          if (!e.repeat) pick(item, true);
        }}
      >
        <rect x={p.x} y={p.y} width={p.width} height={Math.max(p.height, 1)} rx={3} fill={item.color} />
        <text
          x={tx}
          y={ty}
          textAnchor={side === "start" ? "end" : side === "end" ? "start" : "middle"}
          dominantBaseline="middle"
          className={cn("text-[13px]", item.warn ? "fill-status-over font-medium" : "fill-foreground", item.drill && "underline decoration-dotted underline-offset-4")}
        >
          {item.name}
          <tspan dx={8} className={cn("num text-[12px]", item.warn ? "fill-status-over" : "fill-muted-foreground")}>
            {ils(item.node.amount, { decimals: false })}
          </tspan>
        </text>
      </g>
    );
  };

  const link = (p: LinkProps) => {
    const end = outer(p.index);
    const item = items[end];
    const active = hover === end;
    return (
      <path
        d={`M${p.sourceX},${p.sourceY}C${p.sourceControlX},${p.sourceY} ${p.targetControlX},${p.targetY} ${p.targetX},${p.targetY}`}
        fill="none"
        stroke={item?.color ?? "var(--muted-foreground)"}
        strokeWidth={Math.max(p.linkWidth, 1)}
        strokeOpacity={active ? 0.55 : hover !== undefined ? 0.14 : item?.warn ? 0.4 : 0.3}
        className={clickable(item) ? "cursor-pointer transition-[stroke-opacity]" : "transition-[stroke-opacity]"}
        onMouseMove={(e) => hoverItem(e, end)}
        onMouseLeave={leave}
        onClick={() => item && pick(item, false)}
      />
    );
  };

  return (
    <ChartMenu target={() => (hovered?.slice ? { name: hovered.name, onJump: () => jump(hovered) } : null)}>
      <div
        ref={(el) => {
          list(el);
          box(el);
        }}
        className="relative h-[360px]"
        data-testid="money-flow"
      >
        <ResponsiveContainer width="100%" height="100%">
          <Sankey
            // No Tab stop on the drawing itself: the names are the one stop.
            accessibilityLayer={false}
            data={{
              nodes: items.map((x) => ({ name: x.name })),
              links: links.map((l) => ({ source: l.source, target: l.target, value: l.amount })),
            }}
            sort={false}
            nodeWidth={10}
            nodePadding={22}
            linkCurvature={0.5}
            iterations={0}
            margin={{ top: 28, right: 230, bottom: 8, left: 230 }}
            node={node}
            link={link}
          />
        </ResponsiveContainer>
        {hovered && tip && (
          // Opens toward the middle, so it never spills out of the card.
          <TipPopup tip={tip} onEnter={keep} onLeave={leave}>
            <JumpTooltip
              title={hovered.name}
              rows={[
                {
                  key: "amount",
                  label: share.of > 0 ? `${percent(hovered.node.amount, share.of)} ${share.label}` : share.label,
                  amount: hovered.node.amount,
                  color: hovered.color,
                  strong: true,
                },
              ]}
              note={hintOf(hovered)}
              onJump={hovered.slice ? () => jump(hovered) : undefined}
            />
          </TipPopup>
        )}
      </div>
    </ChartMenu>
  );
}
