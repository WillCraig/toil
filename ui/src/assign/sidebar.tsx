/**
 * The Agents sidebar (#394), beside every toil project tab, or a drawer on a
 * narrower screen: the toil project's assignments as small cards in three groups, those that need you, those working and those
 * gone stale, with the finished ones folded under Earlier; then Renew all
 * stale, the limits, and the toil project's recent analyses (#395). It replaced the Agents
 * lane, a panel halfway down the old dashboard, and reads the same
 * assignments the same way (./views.tsx). Same trays, nearer the desk.
 */

import { useState } from 'react';
import { Button } from 'react-aria-components';
import { NavButton } from '../components/nav-button.tsx';
import { Help } from '../components/help.tsx';
import { StaleNote } from '../components/stale.tsx';
import { usePlain } from '../plain-words.ts';
import { useChatScope, type Turn } from '../components/ask.tsx';
import { useData } from '../data.ts';
import { analysesHref, analysisHref, boardHref, dateTime, shortKey } from '../format.ts';
import { changesItem, pending, renewRefusal, rewriteWaits, type Assignment } from './model.ts';
import { Limits, RenewAll, StateChip, assignmentHref, useAssignments } from './views.tsx';
import { stepLabel } from './card.ts';
import './assign.css';
import { AgentMark } from '../components/agent-mark.tsx';

type Group = 'needs-you' | 'working' | 'stale' | 'earlier';
const GROUP_LABEL: Record<Group, string> = { 'needs-you': 'Needs you', working: 'Working', stale: 'Stale', earlier: 'Earlier' };
const PLAIN_GROUP_LABEL: Record<Group, string> = { ...GROUP_LABEL, stale: 'Out of date' };

/** A run that waits for a person's Start: a renewed step that runs code, which needs its own yes to the sandbox. */
const toStart = (a: Assignment) => a.state === 'queued' && a.waiting === 'start';

/**
 * A failure a person still has to see to: one nobody stopped on purpose, that no newer run of the same step on the
 * same item has taken the place of. It needs them, so it sits under Needs you and counts on the button.
 */
const failureToSee = (a: Assignment, all: readonly Assignment[]) => a.state === 'failed' && a.stop?.reason !== 'cancelled' && !a.renewedBy && !all.some((x) => x.item === a.item && x.mode === a.mode && x.createdAt > a.createdAt);

/** What a finished Verify hands back to the person, while it does: a change to commit, or a branch to push. */
export function branchWaits(a: Pick<Assignment, 'mode' | 'state' | 'branch'>): 'commit' | 'push' | null {
  if (a.mode !== 'verify' || a.state !== 'done' || !a.branch) return null;
  if (a.branch.files.length) return 'commit';
  return a.branch.commits?.length && !a.branch.pushed && a.branch.remote ? 'push' : null;
}

/**
 * A verified change still waiting on the person: the item's newest Verify, finished, with a change to commit or a branch
 * to push. The last step hands the branch back, so it is the person's to do, never only under Earlier (#709).
 */
const branchToSee = (a: Assignment, all: readonly Assignment[]) => !a.renewedBy && branchWaits(a) !== null && !all.some((x) => x.item === a.item && x.mode === 'verify' && x.createdAt > a.createdAt && !(x.state === 'failed' && x.stop?.reason === 'cancelled'));

/** Which group an assignment sits in: what it waits on first, then whether it has gone stale, then everything finished. */
export function groupOf(a: Assignment, all: readonly Assignment[] = []): Group {
  if (a.state === 'needs-you' || toStart(a) || failureToSee(a, all) || branchToSee(a, all)) return 'needs-you';
  if (a.state === 'working' || a.state === 'queued') return 'working';
  if (a.stale && !a.renewedBy) return 'stale';
  return 'earlier';
}

/**
 * What waits on a person, for the AI agents button: the runs under the panel's Needs you, one each, whatever each
 * waits on (a run to start, a rewrite to apply, a question, a failure to see). The same figure as the
 * panel's Needs you heading, so the number on the button is the number of tasks behind it (#709). A failure counts
 * because the panel starts closed: a button that stays quiet about one is a silent failure (principle 4).
 */
export function waitingOnYou(assignments: Assignment[]): number {
  return assignments.filter((a) => groupOf(a, assignments) === 'needs-you').length;
}

/** How many things wait on a person, for the button that opens the panel. */
export function useAgentsSummary(): { needsYou: number } {
  const { toilProject } = useData();
  const { list } = useAssignments(toilProject.name);
  return { needsYou: waitingOnYou(list?.assignments ?? []) };
}

/**
 * One assignment, small (#657): its state, the item's title as the button into the assignment's drawer, and one muted
 * line ("SCRUM-32 · Plan · 1 question"). Out of date is a chip and a Run again button; what changed is in the chip's
 * tooltip and in the drawer's Run details, never on the card. The adapter and its run time are in the drawer.
 */
function AgentCard({ a, onChanged }: { a: Assignment; onChanged: () => void }) {
  const { byId, assignments: api } = useData();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const noun = (n: number, one: string, many: string) => (n === 1 ? one : many);
  // A rewrite of the item has one name on every screen, whichever step proposed it: the rewrite to apply (#709).
  const rewrite = rewriteWaits(a);
  const pendingN = a.proposals.filter((p) => pending(p) && !changesItem(a, p)).length;
  const item = byId.get(a.item);
  const plain = usePlain();
  const line = [
    // The tracker's key, never toil's own id (`jira:SCRUM-15`): an item this read doesn't hold still shows its key.
    item ? shortKey(item) : a.item.replace(/^[^:]+:/, ''),
    stepLabel(a, plain.on),
    a.state === 'needs-you' && a.ask && !a.ask.answer ? 'asked you a question' : '',
    a.state === 'needs-you' && a.interview && !a.interview.answers ? 'questions to answer' : '',
    // A verified change waits on the person's own press.
    branchWaits(a) === 'commit' ? 'change to commit' : branchWaits(a) === 'push' ? 'branch to push' : '',
    a.state === 'needs-you' && rewrite ? 'rewrite to apply' : '',
    a.state === 'needs-you' && pendingN ? `${pendingN} ${noun(pendingN, 'change', 'changes')} to apply` : '',
    // What a Refine couldn't settle is still unknown; nobody is being asked.
    a.state === 'needs-you' && a.questions.length ? (a.mode === 'refine' ? `${a.questions.length} still unknown` : `${a.questions.length} ${noun(a.questions.length, 'question', 'questions')}`) : '',
  ].filter(Boolean);
  const canRenew = Boolean(a.stale && api && !api.disabled && !renewRefusal(a));
  return (
    <li className="agent-card" data-card="">
      <p className="agent-card__top">
        {/* A finished Verify whose change waits on the person's press sits under Needs you, and its chip says so, not Done. */}
        {branchWaits(a) ? <span className="assign-state assign-state--needs-you">Needs you</span> : <StateChip a={a} />}
      </p>
      <NavButton href={assignmentHref(a.toilProject, a.id)} kind="quiet" row className="agent-card__title" data-agent-open={a.id}>
        {a.itemTitle}
      </NavButton>
      <p className="note agent-card__line">{line.join(' · ')}</p>
      {/* A failure is the one thing a card always says in full (principle 4). */}
      {a.state === 'failed' && a.stop && <p className="failure">{a.stop.message}</p>}
      {a.stale && !a.renewedBy && (
        <StaleNote
          stale={a.stale}
          {...(canRenew
            ? {
                action: (
                  <Button
                    className="btn btn--secondary btn--sm"
                    isDisabled={busy}
                    onPress={async () => {
                      if (!api) return;
                      setBusy(true);
                      setProblem(null);
                      try {
                        await api.renew(a.id);
                        onChanged();
                      } catch (e) {
                        setProblem(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    data-run-again=""
                  >
                    <AgentMark />
                    Run again<span className="sr-only"> on {a.itemTitle}</span>
                  </Button>
                ),
              }
            : {})}
        />
      )}
      {a.renewedBy && (
        <p>
          <NavButton href={assignmentHref(a.toilProject, a.renewedBy)} kind="quiet" size="sm">
            Renewed as a fresh run
          </NavButton>
        </p>
      )}
      {problem && (
        <p role="alert" className="failure">
          {problem}
        </p>
      )}
    </li>
  );
}

/** The chat's Analyze answers in this page, newest first. */
export function analysesOf(turns: Turn[]): Turn[] {
  return turns.filter((t) => t.analyze).reverse();
}

/** The three newest analyses the toil project keeps (#395), the same list the Analyses tab shows, and one being written now. */
function RecentAnalyses() {
  const { toilProject } = useData();
  const plain = usePlain();
  const chat = useChatScope();
  const running = analysesOf(chat?.turns ?? []).find((t) => !t.done);
  const list = (chat?.history.list ?? []).slice(0, 3);
  return (
    <section className="agents-side__analyses" aria-labelledby="recent-analyses">
      <h3 id="recent-analyses">{plain.pw('Recent analyses', 'Recent briefings')}</h3>
      {chat?.history.error && <p className="failure">{chat.history.error}</p>}
      {running && <p className="note analysis-line">{plain.pw('Analyze is answering now.', 'A briefing is being written now.')}</p>}
      {list.length ? (
        <ul className="plain">
          {list.map((a) => (
            <li key={a.id} className="analysis-line">
              <NavButton href={analysisHref(toilProject.name, a.id)} kind="quiet" row>
                <span className="note">{dateTime(a.at)}</span>
                <span className="sr-only">, </span> <span>{a.recommendation ? plainText(a.recommendation) : 'No recommendation line.'}</span>
              </NavButton>
            </li>
          ))}
        </ul>
      ) : (
        !running && <p className="note">None yet.</p>
      )}
      <NavButton href={analysesHref(toilProject.name)} kind="quiet" size="sm">
        {plain.pw('All analyses', 'All earlier briefings')}
      </NavButton>
    </section>
  );
}

/** Text with its citations as their keys, cut to one sentence: for a line with no room for chips. */
export function plainText(text: string): string {
  const flat = text.replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => id.slice(id.indexOf(':') + 1)).replace(/\s+/g, ' ').trim();
  const first = /^(.{1,140}?[.!?])(\s|$)/.exec(flat)?.[1] ?? flat.slice(0, 140);
  return first.length < flat.length && !/[.!?]$/.test(first) ? `${first}…` : first;
}

/** The sidebar itself, the same inside the drawer and beside the view. */
export function AgentsSidebar() {
  const { toilProject, assignments: api } = useData();
  const plain = usePlain();
  const { list, error, reload } = useAssignments(toilProject.name);
  const all = list?.assignments ?? [];
  const groups = (['needs-you', 'working', 'stale', 'earlier'] as const).map((g) => ({ g, items: all.filter((a) => groupOf(a, all) === g) }));
  const needing = groups[0]!.items;
  return (
    <section className="agents-sidebar" aria-labelledby="agents">
      <div className="edit-head">
        <h2 id="agents">
          {plain.pw('Agents', 'AI agents')}
        </h2>
        <Help topic="assignments" {...(list ? { note: `${plain.on ? (list.settings.concurrent === 1 ? 'One works at a time' : `${list.settings.concurrent} work at once`) : list.settings.concurrent === 1 ? 'One runs at a time' : `${list.settings.concurrent} run at a time`}, for up to ${list.settings.timeLimitMinutes} minutes each.` } : {})} />
      </div>
      {!api && <p className="note">{plain.text("Sending work to an agent isn't available here.")}</p>}
      {api?.disabled && <p className="note">{api.disabled}</p>}
      {error && <p className="failure">{error}</p>}
      {list?.settings.problem && <p className="failure">{list.settings.problem}</p>}
      {/* Needs you: the runs that wait on you; its figure is the AI agents button's. */}
      {needing.length > 0 && (
        <section className="agents-group agents-group--needs-you" aria-labelledby="agents-needs-you" data-agents-needs-you={needing.length}>
          <h3 id="agents-needs-you">
            {GROUP_LABEL['needs-you']} <span className="count">{needing.length}</span>
          </h3>
          <ul className="agent-cards">
            {needing.map((a) => (
              <AgentCard key={a.id} a={a} onChanged={reload} />
            ))}
          </ul>
        </section>
      )}
      {list && !all.length && (
        <p className="note">
          Nothing sent to an agent yet.{' '}
          <NavButton href={boardHref(toilProject.name)} size="sm">
            Send one from the board
          </NavButton>
        </p>
      )}
      {groups.map(({ g, items }) =>
        items.length === 0 || g === 'needs-you' ? null : g === 'earlier' ? (
          <details key={g} className="agents-group agents-group--earlier">
            <summary>
              {(plain.on ? PLAIN_GROUP_LABEL : GROUP_LABEL)[g]} ({items.length})
            </summary>
            <ul className="agent-cards">
              {items.map((a) => (
                <AgentCard key={a.id} a={a} onChanged={reload} />
              ))}
            </ul>
          </details>
        ) : (
          <section key={g} className={`agents-group agents-group--${g}`} aria-labelledby={`agents-${g}`}>
            <h3 id={`agents-${g}`}>
              {(plain.on ? PLAIN_GROUP_LABEL : GROUP_LABEL)[g]} <span className="count">{items.length}</span>
            </h3>
            <ul className="agent-cards">
              {items.map((a) => (
                <AgentCard key={a.id} a={a} onChanged={reload} />
              ))}
            </ul>
          </section>
        ),
      )}
      {list && <RenewAll list={list} onDone={reload} />}
      {list && <Limits list={list} onSaved={reload} />}
      <RecentAnalyses />
    </section>
  );
}
