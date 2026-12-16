/**
 * The line under a Refine's rewrite that says how it stands against the Toil project's ticket rules: the rewrite laid
 * over the item as last synced, judged by the person's AI agent in a call of its own, after the run (the same judging
 * Ticket rules uses, ui/server/standards.ts), so the agent that wrote it never grades its own work. One summary line,
 * "Meets 4 of 4 ticket rules", then each rule it misses with the agent's reason, labelled as that agent's reading.
 * Unknown is not zero (principle 12): before the check has run, while it runs and when it failed, the line says so with
 * a way to run it again, never "meets 0". A Toil project with no rules says that instead, with the way to choose some.
 * Every rewrite is inspected before release; the inspector, mercifully, is not the author.
 */

import { Button } from 'react-aria-components';
import { AgentMark } from '../components/agent-mark.tsx';
import { Help } from '../components/help.tsx';
import { NavButton } from '../components/nav-button.tsx';
import { Unread } from '../components/unread.tsx';
import { dateTime } from '../format.ts';
import { readingBy } from '../rules.ts';
import { rulesCheckTally, type Assignment, type RulesCheck } from './model.ts';

/** The check for this proposal, or null when the one on the record is for another (an older rewrite) or none ran. */
export function checkFor(a: Pick<Assignment, 'rulesCheck'>, proposal: string): RulesCheck | null {
  return a.rulesCheck?.proposal === proposal ? a.rulesCheck : null;
}

/** What the "Still unknown" list adds for a checked rewrite: each rule it misses, by name, with the agent's reason. */
export function missedRuleLines(c: RulesCheck | null): string[] {
  if (c?.state !== 'read') return [];
  return rulesCheckTally(c).missed.map((v) => `The rewrite misses the ticket rule ${v.name}: ${v.reason}`);
}

/** "Meets 3 of 4 ticket rules": the rules that apply to the rewrite, as the agent read them. */
export function tallyText(c: RulesCheck): string {
  const t = rulesCheckTally(c);
  if (t.apply === 0) return `None of the ${c.rules === 1 ? 'ticket rule applies' : `${c.rules} ticket rules apply`} to this item.`;
  return `Meets ${t.met} of ${t.apply} ticket ${t.apply === 1 ? 'rule' : 'rules'}.`;
}

export function RulesCheckLine({ a, check, toilProject, busy, onCheck }: { a: Pick<Assignment, 'state'>; check: RulesCheck | null; toilProject: string; busy: boolean; /** Runs the check (again); absent where this Toil UI can't. */ onCheck?: (() => void) | undefined }) {
  const again = (label: string) =>
    onCheck && (
      <Button className="btn btn--sm" onPress={onCheck} isDisabled={busy} data-rules-check-run="">
        <AgentMark />
        {label}
      </Button>
    );
  if (!check) {
    // A run still going has not proposed its last word yet; the check follows it on its own.
    if (a.state === 'working' || a.state === 'queued') return null;
    return (
      <p className="note rules-check" data-rules-check="unread">
        Ticket rules: <Unread titled /> not checked yet. {again('Judge the rewrite')}
      </p>
    );
  }
  if (check.state === 'checking')
    return (
      <p className="note rules-check" role="status" data-rules-check="checking">
        Ticket rules: <Unread titled /> checking the rewrite against them now…
      </p>
    );
  if (check.state === 'none')
    return (
      <p className="note rules-check" data-rules-check="none">
        {toilProject} has no ticket rules, so the rewrite was checked against none.{' '}
        <NavButton href={`#/settings/rules/${encodeURIComponent(toilProject)}`} size="sm">
          Choose ticket rules
        </NavButton>
      </p>
    );
  if (check.state === 'failed')
    return (
      <p className="failure rules-check" role="status" data-rules-check="failed">
        Ticket rules: <Unread titled /> the rewrite couldn't be checked against them. {check.message} {again('Judge it again')}
      </p>
    );
  const t = rulesCheckTally(check);
  const ok = t.missed.length === 0 && t.unsure.length === 0;
  return (
    <div className="rules-check" data-rules-check={ok ? 'met' : 'missed'}>
      <p>
        <strong>{tallyText(check)}</strong>{' '}
        <span className="note">
          {check.by ? readingBy({ by: check.by, at: check.at }, dateTime) : `Read ${dateTime(check.at)}`}. <Help topic="rewrite-rules-check" />
        </span>
      </p>
      {(t.missed.length > 0 || t.unsure.length > 0) && (
        <ul className="rows rules-check__missed" data-rules-check-missed="">
          {t.missed.map((v) => (
            <li key={`${v.standard}/${v.rule}`}>
              Misses <strong>{v.name}</strong>: {v.reason}
            </li>
          ))}
          {t.unsure.map((v) => (
            <li key={`${v.standard}/${v.rule}`} className="note">
              Couldn't tell for <strong>{v.name}</strong>: {v.note ?? v.reason}
            </li>
          ))}
        </ul>
      )}
      {check.message && <p className="note">{check.message}</p>}
      <p>{again('Judge it again')}</p>
    </div>
  );
}
