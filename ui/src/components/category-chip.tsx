/**
 * An item's category as a small chip (#567, docs/work-classification-proposal.md,
 * "How the category is named"): its plain name, "Keep the lights on", with a badge
 * for how it was decided, and its short form ("KTLO"), its definition and a Read
 * more link one hover away, in the app's own tooltip like every (i). A person
 * reads the name to act; the short form is for someone who already knows it.
 * An item nobody has sorted reads "Not sorted yet", a category of its own on the
 * screen, because an item nobody has decided about should not look like one
 * somebody has; and an unknown says so plainly (principle 12), rather than
 * "Unsure", which read as the app doubting itself (#657). The label shows what the
 * tracker holds as it holds it; this shows what toil made of it.
 *
 * An AI agent's answer that no person has confirmed reads as a suggestion, never as
 * a fact (#709): "Suggested" before the category, in grey, with the agent's reason
 * in the tooltip. That is a verdict the engine took from the agent, or, on a board
 * card, an answer of the agent's still waiting in Backlog, Sort (`suggestion`) for an
 * item nothing else has decided. Once a person accepts it, it is their word and
 * reads like any other category.
 *
 * The chip is display-only for now: it is a plain element with a tooltip, not a
 * button. `onPress` is the one seam a later change (reclassify) fills in; with
 * it the chip becomes a real button with the same look and tooltip, and nothing
 * else about it moves. A chip with a title attribute, in an age of tooltips, was
 * a modest thing to be proud of; this one has a stylesheet and a footnote.
 */

import { Button, Focusable, Tooltip, TooltipTrigger } from 'react-aria-components';
import type { ReactNode } from 'react';
import type { AgentVerdict, Verdict } from '../../../src/core/classify/types.ts';
import { fromCode } from '../../../src/core/classify/code.ts';
import { HELP, helpHref } from '../help.ts';
import { NOT_SORTED, type WorkInsights } from '../model/work-insights.ts';
import './items-drawer.css';
import './help.css';
import { ExternalMark } from './external-link.tsx';

/** How a verdict was reached, in the words a person would use. */
export function decidedBy(source: Verdict['source']): string {
  if (source === 'label' || source === 'field') return 'label';
  if (fromCode(source)) return 'the code';
  if (source === 'agent') return 'AI agent';
  if (source === 'person') return 'person';
  if (source === 'unsure') return 'not decided';
  return 'rules';
}

/** What a hover says about a category: "KTLO: Security patches, bug fixes…", or that nobody has decided. */
export function categoryHint(ins: WorkInsights, id: string | null): string {
  if (id === null) return `${NOT_SORTED}: no rule, label or person has decided this one yet.`;
  const c = ins.definitions[id];
  return c ? `${c.short}: ${c.definition}` : id;
}

/** The lines the tooltip shows for a category: its short form and name, its definition, and, for an item, how it was decided. */
export function categoryTip(ins: WorkInsights, id: string | null, verdict?: Pick<Verdict, 'source' | 'reason'> | undefined): { title: string; definition: string; decided: string | null } {
  const c = id === null ? null : ins.definitions[id];
  const title = id === null ? NOT_SORTED : c ? `${c.short} (${c.name})` : id;
  const definition = id === null ? 'No rule, label or person has decided this one yet.' : (c?.definition ?? '');
  const decided = verdict && id !== null ? (verdict.source === 'agent' ? `Suggested by your AI agent, not confirmed yet: ${verdict.reason} A person confirms it in Backlog, under Sort.` : `Decided by ${decidedBy(verdict.source)}: ${verdict.reason}`) : null;
  return { title, definition, decided };
}

/** The tooltip itself: the app's Tooltip, in the (i)'s own look, with the Read more link of the Work mix topic. */
function Tip({ ins, id, verdict }: { ins: WorkInsights; id: string | null; verdict?: Pick<Verdict, 'source' | 'reason'> | undefined }) {
  const t = categoryTip(ins, id, verdict);
  return (
    <Tooltip className="help-tooltip cat-tip" offset={6} data-category-tip="">
      <strong className="cat-tip__title">{t.title}</strong>
      <span className="cat-tip__line">{t.definition}</span>
      {t.decided && <span className="cat-tip__line">{t.decided}</span>}
      <a className="cat-tip__more" href={helpHref(HELP['work-mix'])} target="_blank" rel="noopener noreferrer" data-read-more="">
        Read more<span className="sr-only"> about how the category is worked out</span>
        <ExternalMark />
      </a>
    </Tooltip>
  );
}

/** A category's name where a sentence needs one: its plain name, its short form and definition on hover. */
export function CategoryName({ ins, id }: { ins: WorkInsights; id: string | null }) {
  const c = id === null ? null : ins.definitions[id];
  return (
    <TooltipTrigger delay={300} closeDelay={200}>
      <Focusable>
        <span className="cat-name" role="img" aria-label={c?.name ?? (id === null ? NOT_SORTED : id)}>
          {c?.name ?? (id === null ? NOT_SORTED : id)}
        </span>
      </Focusable>
      <Tip ins={ins} id={id} />
    </TooltipTrigger>
  );
}

export interface CategoryChipProps {
  ins: WorkInsights;
  itemId: string;
  /** Plain words with no "decided by" and no chip of its own, for a board card's foot, where it is an attribute (lanes.css). */
  compact?: boolean;
  /** Left out of the tab order, for a chip inside a card that is itself the one thing to focus. */
  skipTab?: boolean;
  /** Reclassify: makes the chip a button. Absent, it is display-only. */
  onPress?: () => void;
  /** An AI agent's answer not yet accepted (Backlog, Sort), shown as a suggestion where nothing has decided the item. */
  suggestion?: Pick<AgentVerdict, 'category' | 'reason'> | undefined;
}

/** An answer of the agent's that no person has confirmed: a verdict the engine took from the agent, else a waiting suggestion for an item nothing decided. */
export function suggestionFor(ins: WorkInsights, itemId: string, suggestion?: Pick<AgentVerdict, 'category' | 'reason'>): Pick<AgentVerdict, 'category' | 'reason'> | null {
  const v = ins.verdicts.get(itemId);
  if (v?.category != null) return v.source === 'agent' ? { category: v.category, reason: v.reason } : null;
  return suggestion ?? null;
}

/** The chip's face and tooltip. An item with no verdict reads as Not sorted yet; on a board card, where that is left out to keep cards quiet, use `hasCategory` first. */
export function CategoryChip({ ins, itemId, compact = false, skipTab = false, onPress, suggestion }: CategoryChipProps) {
  const suggested = suggestionFor(ins, itemId, suggestion);
  const verdict = ins.verdicts.get(itemId);
  const v = suggested ? { source: 'agent' as const, reason: suggested.reason } : verdict;
  const id = suggested ? suggested.category : (verdict?.category ?? null);
  const name = id === null ? NOT_SORTED : (ins.definitions[id]?.name ?? id);
  const how = suggested ? 'suggested by your AI agent, not confirmed yet' : v ? `decided by ${decidedBy(v.source)}` : 'not decided';
  const className = `cat-chip${id === null ? ' cat-chip--unsure' : ''}${suggested ? ' cat-chip--suggested' : ''}${compact ? ' cat-chip--compact' : ''}`;
  const face: ReactNode = suggested ? (
    <>
      <span className="cat-chip__suggested">Suggested:</span> {name}
    </>
  ) : (
    <>
      {name}
      {id !== null && !compact && <span className="cat-chip__how"> · {decidedBy(v!.source)}</span>}
    </>
  );
  return (
    <TooltipTrigger delay={300} closeDelay={200}>
      {onPress ? (
        <Button className={`${className} cat-chip--button`} onPress={onPress} data-category={id ?? 'none'}>
          {face}
        </Button>
      ) : (
        <Focusable excludeFromTabOrder={skipTab}>
          <span className={className} role="img" aria-label={id === null ? `Category: ${NOT_SORTED.toLowerCase()}` : `${name}, ${how}`} data-category={id ?? 'none'}>
            {face}
          </span>
        </Focusable>
      )}
      <Tip ins={ins} id={id} verdict={v} />
    </TooltipTrigger>
  );
}

/** Whether an item has a category to show: a board card shows its category only for one that does, or one the agent suggested. */
export const hasCategory = (ins: WorkInsights, itemId: string, suggestion?: Pick<AgentVerdict, 'category'>): boolean => (ins.verdicts.get(itemId)?.category ?? null) !== null || suggestion !== undefined;
