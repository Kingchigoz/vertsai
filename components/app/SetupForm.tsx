"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { MARKETS, MARKET_SPECS } from "@/lib/trading/markets";
import {
  EMPTY_SETUP_FORM_STATE,
  MAX_RULE_TEXT,
  MAX_RULES_PER_SECTION,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTIONS,
  SETUP_DIRECTION_LABELS,
  moveItem,
  type RuleSection,
  type Setup,
  type SetupFormState,
} from "@/lib/trading/playbook";
import { cn } from "@/lib/cn";

/**
 * Writing a setup down.
 *
 * The structure is the product. A trader given one big textarea writes a paragraph, and
 * a paragraph cannot later be checked against anything — so this asks five separate
 * questions and keeps each answer as its own rule. That is more work to build and the
 * entire reason the Playbook is worth having.
 *
 * ─── Why it does not feel like a form with thirty fields ───────────────────────────
 *
 * Identity first, then the sections in the order a trade actually happens: recognise
 * it, enter it, know when it is wrong, size it, manage it, leave it. Each section is a
 * heading, one line saying what it is for, and a list that starts empty. Nothing is
 * required beyond a name, a market and a direction, so a trader can put down what they
 * know today and come back — a half-written playbook is worth more than an unwritten one.
 *
 * ─── Identity survives editing ─────────────────────────────────────────────────────
 *
 * Every rule carries a hidden id. A trader rewording "wait for confirmation" has
 * clarified that rule, not replaced it, and anything that later points at it must still
 * find it. New rules submit an empty id and the server names them; the local `key` here
 * is only React's, and never becomes the stored one.
 */
interface DraftRule {
  /** React's key. Local to this form and never stored. */
  key: string;
  /** The stored id, or "" for a rule the trader has just added. */
  id: string;
  text: string;
}

type DraftRules = Record<RuleSection, DraftRule[]>;

let localKeys = 0;
const nextKey = () => `local-${++localKeys}`;

function toDraft(setup?: Setup): DraftRules {
  const draft = {} as DraftRules;
  for (const section of RULE_SECTIONS) {
    draft[section] = (setup?.rules[section] ?? []).map((rule) => ({
      key: nextKey(),
      id: rule.id,
      text: rule.text,
    }));
  }
  return draft;
}

export function SetupForm({
  action,
  setup,
  submitLabel,
  cancelHref,
}: {
  action: (state: SetupFormState, formData: FormData) => Promise<SetupFormState>;
  /** Present when editing. Its revision is submitted so a stale form cannot win. */
  setup?: Setup;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_SETUP_FORM_STATE);
  const [rules, setRules] = useState<DraftRules>(() => toDraft(setup));

  const update = (section: RuleSection, next: DraftRule[]) =>
    setRules((current) => ({ ...current, [section]: next }));

  return (
    <form action={formAction} className="max-w-3xl">
      {setup ? <input type="hidden" name="revision" value={setup.revision} /> : null}

      {state.message ? (
        <p
          role="alert"
          className={cn(
            "mb-8 rounded-xl border px-4 py-3 text-small",
            state.conflict
              ? "border-accent/50 bg-accent/[0.06] text-text"
              : "border-line bg-surface text-muted",
          )}
        >
          {state.message}
          {state.conflict ? (
            <>
              {" "}
              <Link href={cancelHref} className="text-accent underline">
                Reload this setup
              </Link>{" "}
              and make the change again — saving now would overwrite the newer version.
            </>
          ) : null}
        </p>
      ) : null}

      {/* ── identity ── */}
      <fieldset>
        <legend className="label text-faint mb-4">The setup</legend>

        <Field
          id="name"
          label="Name"
          error={state.errors.name}
          hint="How you refer to it: Main Pattern, Failed Reclaim, Gap Fade."
        >
          <Input
            id="name"
            name="name"
            defaultValue={setup?.name}
            placeholder="Main Pattern"
            autoComplete="off"
            required
          />
        </Field>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <Field id="market" label="Market" error={state.errors.market}>
            <select
              id="market"
              name="market"
              defaultValue={setup?.market ?? ""}
              required
              className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
            >
              <option value="" disabled>
                Choose a market…
              </option>
              {MARKETS.map((market) => (
                <option key={market} value={market}>
                  {MARKET_SPECS[market].label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            id="direction"
            label="Direction"
            error={state.errors.direction}
            hint="A setup can describe both sides; a trade is only ever one."
          >
            <select
              id="direction"
              name="direction"
              defaultValue={setup?.direction ?? "long"}
              required
              className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
            >
              {SETUP_DIRECTIONS.map((direction) => (
                <option key={direction} value={direction}>
                  {SETUP_DIRECTION_LABELS[direction]}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          id="description"
          label="Description (optional)"
          className="mt-6"
          error={state.errors.description}
          hint="Describe the setup in your own words."
        >
          <textarea
            id="description"
            name="description"
            rows={3}
            defaultValue={setup?.description ?? ""}
            className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong rounded-xl border px-4 py-3 text-body transition-colors duration-150"
          />
        </Field>
      </fieldset>

      {state.errors.rules ? (
        <p role="alert" className="text-error mt-8 text-small">
          {state.errors.rules}
        </p>
      ) : null}

      {/* ── the sections, in the order a trade happens ── */}
      {RULE_SECTIONS.map((section) => (
        <RuleEditor
          key={section}
          section={section}
          rules={rules[section]}
          onChange={(next) => update(section, next)}
        />
      ))}

      <div className="border-line mt-10 flex flex-wrap items-center gap-3 border-t pt-8">
        <Button type="submit" variant="primary" size="md" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        <Link
          href={cancelHref}
          className="text-muted hover:text-text px-2 text-small transition-colors duration-150"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

/**
 * One section's rules.
 *
 * Reordering is two buttons rather than a drag. A drag handle is the obvious choice and
 * the wrong one here: it needs a pointer, it needs a library, and it cannot be operated
 * from a keyboard without building the keyboard version anyway. Two buttons are the
 * keyboard version, and they work identically for everyone.
 */
function RuleEditor({
  section,
  rules,
  onChange,
}: {
  section: RuleSection;
  rules: DraftRule[];
  onChange: (next: DraftRule[]) => void;
}) {
  const spec = RULE_SECTION_SPECS[section];
  const full = rules.length >= MAX_RULES_PER_SECTION;

  const add = () => onChange([...rules, { key: nextKey(), id: "", text: "" }]);
  const edit = (key: string, text: string) =>
    onChange(rules.map((rule) => (rule.key === key ? { ...rule, text } : rule)));
  const remove = (key: string) => onChange(rules.filter((rule) => rule.key !== key));

  // The same movement the domain defines, applied to drafts by their own local key.
  const move = (key: string, offset: number) =>
    onChange(moveItem(rules, rules.findIndex((rule) => rule.key === key), offset));

  return (
    <fieldset className="border-line mt-10 border-t pt-8">
      <legend className="sr-only">{spec.label}</legend>

      <SectionLabel as="h2" className="block">
        {spec.label}
      </SectionLabel>
      <p className="text-muted mt-3 max-w-prose text-small">{spec.helper}</p>

      {rules.length > 0 ? (
        <ol className="mt-5 space-y-2">
          {rules.map((rule, index) => (
            <li key={rule.key} className="flex items-center gap-2">
              <input type="hidden" name={`rule.${section}.id`} value={rule.id} />

              <span className="text-faint w-6 shrink-0 text-right font-mono text-small">
                {index + 1}
              </span>

              <Input
                name={`rule.${section}.text`}
                value={rule.text}
                onChange={(event) => edit(rule.key, event.target.value)}
                maxLength={MAX_RULE_TEXT}
                placeholder={spec.placeholder}
                aria-label={`${spec.label} rule ${index + 1}`}
                autoComplete="off"
                className="min-w-0 flex-1"
              />

              <span className="flex shrink-0 items-center">
                <RuleButton
                  label={`Move up`}
                  onClick={() => move(rule.key, -1)}
                  disabled={index === 0}
                >
                  <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </RuleButton>
                <RuleButton
                  label={`Move down`}
                  onClick={() => move(rule.key, 1)}
                  disabled={index === rules.length - 1}
                >
                  <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </RuleButton>
                <RuleButton label="Remove" onClick={() => remove(rule.key)}>
                  <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </RuleButton>
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <button
        type="button"
        onClick={add}
        disabled={full}
        className="border-line text-muted hover:border-line-strong hover:text-text mt-4 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-small transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {spec.addLabel}
      </button>

      {full ? (
        <p className="text-faint mt-3 text-small">
          That is {MAX_RULES_PER_SECTION} rules in one section — as much as this is meant
          to hold.
        </p>
      ) : null}
    </fieldset>
  );
}

function RuleButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="text-faint hover:text-text flex size-8 items-center justify-center rounded-lg transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}
