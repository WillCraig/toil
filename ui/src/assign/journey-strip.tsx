/**
 * Where an item stands, as one strip of four steps (Refine, Plan, Implement, Verify), and the one next action beside
 * it (./journey.ts has the rules). The item page leads its AI agents part with it, and the agent drawer carries it
 * compact under its title, so a person always sees which step they are on and what comes after it. A step with a run
 * is the way into that run's drawer; the next action is the screen's one accent control (principle 11). The earlier
 * runs no step stands on fold under one line. A progress bar, except every segment has to be signed off by hand.
 */

import { useState, type ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { AgentMark } from '../components/agent-mark.tsx';
import { SummaryChevron } from '../components/disclosure.tsx';
import { ExternalLink } from '../components/external-link.tsx';
import { NavButton } from '../components/nav-button.tsx';
import { useData } from '../data.ts';
import { usePlain } from '../plain-words.ts';
import type { WorkItem } from '../toil.ts';
import { stepLabel } from './card.ts';
import { clock, journey, remoteHost, stepStateText, type Journey, type NextAction, type StepView } from './journey.ts';
import { useAssignments, useReadsReady } from './live.ts';
import { ADAPTER_NAME, modeInfo, type Assignment } from './model.ts';
import { AssignButton, AssignModal, StateChip, assignmentHref } from './views.tsx';
import { Card } from '../components/layout.tsx';
import { Help, InfoTip } from '../components/help.tsx';
import './assign.css';

/** Why Refine is not needed on an item nobody refined. */
const NOT_NEEDED = 'It reads Ready: every check passes, so there is nothing for Refine to ask. Plan is the first step.';

/** The four steps, each a way into its run where it has one; `current` marks the run the drawer is open on. */
export function JourneySteps({ j, compact = false, current }: { j: Journey; compact?: boolean; current?: string }) {
  const { now, toilProject } = useData();
  const plain = usePlain();
  return (
    <ol className={`journey__steps${compact ? ' journey__steps--compact' : ''}`} aria-label="Where this item stands" data-journey={compact ? 'compact' : 'full'}>
      {j.steps.map((s) => {
        const body = (
          <>
            <span className="journey__name">{modeInfo(s.step, plain.on).label}</span>
            <span className="journey__state">
              {stepStateText(s, now)}
              {/* Why a step is not needed is an explanation, so it is the tile's (i) (principle 11). */}
              {s.state === 'not-needed' && (
                <>
                  {' '}
                  <InfoTip label="a step not needed" tip={NOT_NEEDED}>
                    <p>{NOT_NEEDED}</p>
                  </InfoTip>
                </>
              )}
            </span>
          </>
        );
        const here = Boolean(current && s.run?.id === current);
        return (
          <li key={s.step} className={`journey__step journey__step--${s.state}`} data-journey-step={s.step} data-state={s.state} aria-current={here ? 'step' : undefined}>
            {s.run && !here ? (
              // An anchor drawn as a tile, as every step within the app is: the run's drawer has its own address.
              <a className="journey__open" href={assignmentHref(toilProject.name, s.run.id)} data-press="" data-agent-open={s.run.id}>
                {body}
              </a>
            ) : (
              <span className="journey__open">{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A failed step's reason, which stays on screen beside the strip (principle 4). */
function Failure({ s }: { s: StepView | undefined }) {
  if (!s?.run?.stop) return null;
  return (
    <p className="failure journey__failure" data-journey-failure={s.step}>
      {modeInfo(s.step, true).label} failed: {s.run.stop.message}
    </p>
  );
}

/** The one next action: a step to start (its start screen), a run to open, or the code review on the host. */
export function NextActionButton({ next, item }: { next: NextAction | null; item: Pick<WorkItem, 'id' | 'title'> }) {
  const { toilProject, now } = useData();
  const [open, setOpen] = useState(false);
  if (!next) return null;
  if (next.kind === 'open')
    return (
      // A press inside the drawer (Commit, Push, Apply) is named in the address, so the drawer opens on it, focused (#709).
      <NavButton href={assignmentHref(toilProject.name, next.run.id, next.press)} kind="primary" data-journey-next="open" data-journey-press={next.press} data-agent-open={next.run.id}>
        {next.label}
      </NavButton>
    );
  if (next.kind === 'review')
    return (
      <p className="journey__review" data-journey-next="review">
        Pushed <code>{next.branch}</code>
        {next.run.branch?.pushed ? ` ${clock(next.run.branch.pushed.at, now)}` : ''}.{' '}
        {next.url ? (
          <ExternalLink href={next.url} data-review-link="">
            Open a code review
          </ExternalLink>
        ) : (
          `Open a code review for it on ${next.run.branch?.pushed ? remoteHost(next.run.branch.pushed.remote) : 'your git host'}.`
        )}
      </p>
    );
  const repo = next.after?.repo ?? next.after?.branch?.repo ?? null;
  return (
    <>
      <Button className="btn btn--accent" onPress={() => setOpen(true)} data-journey-next="start" data-journey-mode={next.mode}>
        <AgentMark />
        {next.label}…
      </Button>
      {open && <AssignModal item={item} mode={next.mode} repo={repo} direct isOpen onOpenChange={(o) => !o && setOpen(false)} />}
    </>
  );
}

/** One earlier run: its state, its step, the agent and when, and the way into its drawer. */
function EarlierRun({ a }: { a: Assignment }) {
  const { now } = useData();
  const plain = usePlain();
  return (
    <li className="journey__earlier-run">
      <StateChip a={a} /> <span>{stepLabel(a, plain.on)}</span>{' '}
      <span className="note">
        {a.adapter ? ADAPTER_NAME[a.adapter] : 'no AI agent chosen'} · {clock(a.createdAt, now)}
        {a.renewedBy ? ' · renewed' : ''}
      </span>{' '}
      <NavButton href={assignmentHref(a.toilProject, a.id)} kind="quiet" size="sm" data-agent-open={a.id}>
        Open<span className="sr-only"> the {stepLabel(a, plain.on)} run</span>
      </NavButton>
    </li>
  );
}

/** The item page's strip: the four steps, a failed step's reason, the next action, and the earlier runs folded. */
export function ItemJourney({ item, extra }: { item: Pick<WorkItem, 'id' | 'title'>; /** A second, plain control beside the next action. */ extra?: ReactNode }) {
  const { toilProject } = useData();
  const { list } = useAssignments(toilProject.name);
  const ready = useReadsReady(item.id);
  if (!list) return null;
  const j = journey(list.assignments, item.id, { ready });
  return (
    <div className="journey" data-item-journey={item.id}>
      <JourneySteps j={j} />
      <Failure s={j.steps.find((s) => s.state === 'failed')} />
      <div className="assign-actions journey__next">
        <NextActionButton next={j.next} item={item} />
        {extra}
      </div>
      {j.earlier.length > 0 && (
        <details className="assign-run journey__earlier" data-journey-earlier="">
          <summary>
            <SummaryChevron />
            Earlier runs ({j.earlier.length})
          </summary>
          <ul className="rows">
            {j.earlier.map((a) => (
              <EarlierRun key={a.id} a={a} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The drawer's compact strip, with the run it is open on marked. */
export function DrawerJourney({ item, current }: { item: string; current: string }) {
  const { toilProject } = useData();
  const { list } = useAssignments(toilProject.name);
  const ready = useReadsReady(item);
  if (!list) return null;
  const j = journey(list.assignments, item, { ready });
  return <JourneySteps j={j} compact current={current} />;
}

/**
 * The item page's AI agents part: where the item stands on the four steps, the one next action, "Send to AI agent" for
 * any step (Investigate among them) as a plain button beside it, and the earlier runs folded.
 */
export function ItemAssignments({ item }: { item: WorkItem }) {
  const { toilProject, assignments: api } = useData();
  const { error } = useAssignments(toilProject.name);
  if (!api) return null;
  return (
    <Card as="section" className="panel item-agents" aria-labelledby="item-agents">
      {/* What the steps do is an explanation, so it is the heading's (i), not a paragraph beside the strip (#657). */}
      <h2>
        <span id="item-agents">AI agents</span> <Help topic="agent-journey" />
      </h2>
      {error && <p className="failure">{error}</p>}
      <ItemJourney item={item} extra={<AssignButton item={item} />} />
    </Card>
  );
}
