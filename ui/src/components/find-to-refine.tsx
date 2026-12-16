/**
 * "Find items to refine" (the maintainer's call, 2026-12-15): a whole backlog held to the ticket rules in one press.
 * It asks the person's AI agent to check every listed item not checked on its current text yet, in one pass with no
 * tools (the judging src/rules.ts describes, at most 60 items a press), and changes nothing: each item comes back Ready
 * or Needs more detail, with the rule it misses on its row in the list. Labelling them, or refining them with an agent,
 * is a press of its own on the Needs more detail line. It never runs on a page load. It carries the theme's agent mark,
 * like every control that starts an agent, says in its tooltip what it does and what it reads (principle 11), and
 * afterwards one line says what came of it; a failure stays on screen in the agent's words (principle 4). Items whose
 * every verdict still holds are left alone, so pressing twice costs nothing the second time. A sorting office that
 * reads every letter, stamps none, and leaves the posting to whoever holds the stamp.
 */

import { useState } from 'react';
import { Button, Tooltip, TooltipTrigger } from 'react-aria-components';
import { useData } from '../data.ts';
import { readingOf, rulesOf, unjudged } from '../rules.ts';
import { withRules } from '../model/readiness.ts';
import { byVerdict, foundFigure, foundText } from '../assign/check-first.ts';
import { AgentMark } from './agent-mark.tsx';
import { AGENT_SETTINGS_HREF } from '../format.ts';
import { NavButton } from './nav-button.tsx';

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** What a press came to: its figure, the sentence behind it, and the agent's notes; or the failure, in its words. */
export interface FoundSaid {
  ok: boolean;
  text: string;
  title?: string;
  notes: string[];
}

/**
 * The press for these items: the Ready check's Checked line (the items not checked yet), or the Rules section's (the
 * open items listed). Hidden where nothing can check (a view rendered on its own) or the Toil project names no rules.
 * What a press came to can be kept by the caller (`said`, `onSaid`), so it stays on screen after the last item is
 * checked and the line no longer offers the press; once nothing is left to check, only that result shows.
 */
export function FindToRefineButton({
  items,
  said: kept,
  onSaid,
}: {
  items: readonly string[];
  said?: FoundSaid | null;
  onSaid?: (said: FoundSaid | null) => void;
}) {
  const { rules, toilProject, byId } = useData();
  const [own, setOwn] = useState<FoundSaid | null>(null);
  const said = onSaid ? (kept ?? null) : own;
  const setSaid = onSaid ?? setOwn;
  if (!rules?.judge || rules.reading.state !== 'read') return null;
  const all = rulesOf(rules.reading);
  if (all.length === 0) return null;
  const agent = rules.view?.agent ?? null;
  const busy = Boolean(rules.judging) || Boolean(rules.view?.judging);
  const waiting = items.filter((id) => unjudged(rules.reading, id) > 0);
  const who = agent?.label ?? 'your AI agent';
  const tip = `Asks ${who} to check the ${count(waiting.length || items.length, 'item')} not checked yet against the ${count(all.length, 'ticket rule')} this Toil project names, in one pass: each comes back Ready or Needs more detail, with the rule it misses. It reads each rule's text and each item's title, type, labels, description, acceptance criteria and repro steps as last synced, and changes nothing: labelling or refining them is up to you.`;
  const disabled =
    busy || waiting.length === 0 || !agent || agent.problem !== null;
  const press = async () => {
    setSaid(null);
    try {
      const r = await rules.judge!(waiting);
      const reading = readingOf(r.view);
      // What the press found: the items it was asked about that now hold a verdict on every rule, by the verdict they give.
      const checked = waiting.filter((id) => unjudged(reading, id) === 0);
      const found = byVerdict(
        checked,
        withRules(toilProject.readiness, reading),
        byId,
      );
      setSaid({
        ok: true,
        text: foundFigure(r, found),
        title: foundText(r, found),
        notes: r.notes,
      });
    } catch (e) {
      setSaid({
        ok: false,
        text: e instanceof Error ? e.message : String(e),
        notes: [],
      });
    }
  };
  // Every item checked: no press left to make, so no button, only what the last press found (the funnel's line says the rest).
  const spent = waiting.length === 0 && !busy;
  return (
    <span className="find-refine" data-find-refine="">
      {!spent && (
        <TooltipTrigger delay={300} closeDelay={150}>
          <Button
            className="btn btn--sm"
            onPress={press}
            isDisabled={disabled}
            data-find-refine-button=""
          >
            <AgentMark />
            {busy ? 'Checking…' : 'Find items to refine'}
          </Button>
          <Tooltip className="help-tooltip" offset={6}>
            {tip}
          </Tooltip>
        </TooltipTrigger>
      )}
      <span
        className={said && !said.ok ? 'failure' : 'note'}
        role="status"
        data-find-refine-status=""
        title={!busy ? said?.title : undefined}
      >
        {busy
          ? `${who} is checking ${count(rules.judging?.items.length ?? waiting.length, 'item')}…`
          : said
            ? said.text
            : !agent
              ? 'No AI agent is set up yet.'
              : (agent.problem ?? '')}
      </span>
      {!busy && !said && (!agent || agent.problem) && (
        <NavButton href={AGENT_SETTINGS_HREF} size="sm" data-choose-agent="">
          Choose an AI agent
        </NavButton>
      )}
      {said?.notes.map((n) => (
        <span key={n} className="note find-refine__note" role="note">
          {n}
        </span>
      ))}
    </span>
  );
}
