// The short form inside the category picker (spec 52): a new category made
// without leaving the picker. The pure rules sit on top; the form is below.

import { useEffect, useRef, useState } from "react";
import type { Category, CategoryKind } from "@shared/types";
import { s } from "@/strings";
import { pathOf, parentChoices, type CategoryIndex } from "@/lib/categories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/misc";
import { Choices, SWATCHES } from "@/components/categories/category-editor";
import { KIND_TONES } from "@/components/common/segmented";
import { KINDS, kindLabel, problemText, useCategoryActions } from "@/components/categories/category-actions";

// What the Categories page gives a new category (category-editor.tsx): this emoji,
// and its first swatch. There is no second rule for a child.
const NEW_EMOJI = "🏷️";

/** The "+ New category" row's text: the typed name in quotes, unless a category already has exactly that name. */
export function newRowLabel(index: CategoryIndex, query: string): string {
  const name = query.trim();
  if (!name) return s.picker.newCategory;
  const taken = [...index.byId.values()].some((c) => c.name.trim().toLowerCase() === name.toLowerCase());
  return taken ? s.picker.newCategory : s.picker.newNamed(name);
}

export interface InsideChoice {
  id: number;
  /** The full path, "Groceries & Shop › Groceries". */
  label: string;
}

/** Where the new category may sit: same kind, level 1 or 2 (it may be at most level 3), in tree order. */
export function insideChoices(index: CategoryIndex, kind: CategoryKind): InsideChoice[] {
  return parentChoices(index, kind, null).map((e) => ({ id: e.category.id, label: pathOf(index, e.category) }));
}

export interface QuickForm {
  name: string;
  kind: CategoryKind;
  parentId: number | null;
}

/** A new kind means a new list of places, so "Inside" goes back to top level. */
export function withKind(form: QuickForm, kind: CategoryKind): QuickForm {
  return kind === form.kind ? form : { ...form, kind, parentId: null };
}

export function QuickAdd({
  index,
  name,
  preferKind,
  inFirstGroup = false,
  onCreated,
  onBack,
}: {
  index: CategoryIndex;
  name: string;
  preferKind: CategoryKind;
  /** Screenshot runs only: start "Inside" on the first group. */
  inFirstGroup?: boolean;
  onCreated: (category: Category) => void;
  onBack: () => void;
}) {
  const { create } = useCategoryActions();
  const [form, setForm] = useState<QuickForm>(() => ({
    name,
    kind: preferKind,
    parentId: inFirstGroup ? (insideChoices(index, preferKind)[0]?.id ?? null) : null,
  }));
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const places = insideChoices(index, form.kind);

  // Name focused with its text selected, after the popup is positioned.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const submit = () => {
    if (!form.name.trim() || create.isPending) return;
    setProblem(null);
    create.mutate(
      { name: form.name, kind: form.kind, parentId: form.parentId, emoji: NEW_EMOJI, color: SWATCHES[0] ?? null },
      { onSuccess: (r) => (r.ok ? onCreated(r.category) : setProblem(problemText(r.problem))) },
    );
  };

  return (
    <form
      className="p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FieldLabel text={s.picker.formName} />
      <Input
        ref={input}
        value={form.name}
        maxLength={60}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
        placeholder={s.catEdit.namePlaceholder}
        aria-invalid={problem !== null}
      />
      {problem && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          {problem}
        </p>
      )}

      <FieldLabel text={s.picker.formKind} />
      <Choices value={form.kind} options={KINDS.map((k) => ({ value: k, label: kindLabel(k), tone: KIND_TONES[k] }))} onChange={(k) => setForm(withKind(form, k))} />

      <FieldLabel text={s.picker.formInside} />
      <select
        value={form.parentId ?? ""}
        onChange={(e) => setForm({ ...form, parentId: e.target.value === "" ? null : Number(e.target.value) })}
        aria-label={s.picker.formInside}
        className="h-9 w-full rounded-lg border border-border bg-popover px-2 text-sm text-popover-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <option value="">{s.picker.topLevel}</option>
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          {s.picker.back}
        </Button>
        <Button type="submit" disabled={create.isPending || !form.name.trim()}>
          {create.isPending ? s.picker.creating : s.picker.createAndUse}
        </Button>
      </div>
    </form>
  );
}

function FieldLabel({ text }: { text: string }) {
  return <div className="mt-3 mb-1.5 text-xs font-medium text-muted-foreground first:mt-0">{text}</div>;
}
