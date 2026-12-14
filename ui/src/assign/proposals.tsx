/**
 * An agent's proposals as its drawer shows them (#293, #697): each with a diff
 * of what it would change, what came of it, and Apply and Dismiss while it
 * waits; and, under a rule fix's applied card, Sync and judge again (#657).
 * Apply asks the server to run the proposal it stored when the run ended,
 * through toil's write gate (the connection's `writes`, and this press as the
 * call's allow-write); nothing else here can change a tracker. These were the
 * assignment page's; the page is gone and the forms moved desks, with every
 * signature line still at the bottom.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from 'react-aria-components';
import { gapsText, proposalGaps, richText, writesOffText, type AssignedProposal, type Assignment, type DiffRow } from './model.ts';
import { lineDiff, sideOf } from './line-diff.ts';
import { againText, askRecheck, askedAt, firstShowing, judgeAgain, notJudgedText, passedText, pressedAt, rulesAgain, useJudgeAgain } from './recheck.ts';
import { readingOf } from '../rules.ts';
import { Cluster, DataTable } from '../components/layout.tsx';
import { ProposalCard } from '../components/proposal.tsx';
import { useData } from '../data.ts';
import { dateTime, shortKey, sourceLabel, timeOnDay } from '../format.ts';
import { Unread } from '../components/unread.tsx';
import { SummaryChevron } from '../components/disclosure.tsx';
import { ExternalIcon } from '../components/icons.tsx';
import { fieldName, readiness, withRules } from '../model/readiness.ts';
import { AgentMark } from '../components/agent-mark.tsx';

const STATUS_WORD: Record<AssignedProposal['status'], string> = {
  pending: 'Proposed change, not applied',
  applied: 'Applied',
  failed: 'Not applied',
  dismissed: 'Dismissed',
};

/** One proposal with its diff, what came of it, and Apply and Dismiss while it waits. */
export function AssignedCard({ p, tracker, quiet, busy, onApply, onDismiss, recheck }: { p: AssignedProposal; tracker: string; /** A rule fix: the agent's paragraph above already says why, so the card doesn't repeat it. */ quiet: boolean; busy: boolean; onApply: () => void; onDismiss: () => void; /** Once applied: Sync and judge again, for a rule fix. */ recheck?: ReactNode }) {
  const { toilProject, byId, viewedAt } = useData();
  const item = byId.get(p.item);
  // "at 22:39 UTC" on the day it was applied, "on 17 Nov 2026, 22:39 UTC" after.
  const appliedAt = p.outcome ? timeOnDay(p.outcome.at, viewedAt ?? new Date().toISOString()) : '';
  const open = p.status === 'pending' || p.status === 'failed';
  const area = byId.get(p.item)?.source.area ?? null;
  // Once applied, the table is a record of what it was and what it became, not a choice still to make.
  const applied = p.status === 'applied';
  const writesOff = writesOffText(p.outcome, area ? sourceLabel(area) : tracker);
  // After a refusal the column says which copy it shows: the tracker's as read again, or the agent's, known to be out of date (principle 12).
  const nowHeader = !p.changed ? 'Now' : p.changed.reread ? `In ${p.changed.tracker} now` : 'When the agent read it';
  // Placeholders the agent left in the new text: said on the card, and Apply stays off, so a person fills them before anything is written.
  const gaps = open ? proposalGaps(p) : [];
  return (
    <ProposalCard
      // The agent's note was advice for the person about to apply it; once applied, it no longer is.
      proposal={applied ? { ...p, note: null } : p}
      kind={p.changed && open ? (p.changed.unbased ? `Not checked against ${p.changed.tracker} yet` : `Changed in ${p.changed.tracker} since the agent read it`) : STATUS_WORD[p.status]}
      hideReason={quiet}
      applied={applied}
      lead={
        p.diff.length > 0 ? (
          <DataTable
            className="assign-diff-table"
            label={`What ${p.title} changes`}
            caption="What it changes"
            rows={p.diff}
            rowKey={(r) => r.field}
            columns={[
              { header: 'Field', label: 'Field', rowHeader: true, className: 'assign-diff-field', cell: (r) => <FieldName field={r.field} name={fieldName(r.field, toilProject.readiness, area)} /> },
              { header: applied ? 'Before' : nowHeader, label: applied ? 'Before' : nowHeader, className: 'assign-diff-value', cell: (r) => (r.before === null ? <Unread className="note" titled /> : r.before === '' ? <span className="note">empty</span> : <DiffSide row={r} side="before" applied={applied} />) },
              { header: applied ? 'After' : 'Proposed', label: applied ? 'After' : 'Proposed', className: 'assign-diff-value', cell: (r) => (r.before === null || r.before === '' ? <span className="assign-after">{richText(r.after)}</span> : <DiffSide row={r} side="after" applied={applied} />) },
            ]}
          />
        ) : null
      }
      actions={
        open ? (
          <>
            {p.command && p.input && (
              <Button className="btn btn--accent" onPress={onApply} isDisabled={busy || gaps.length > 0}>
                {p.changed ? 'Apply again' : 'Apply'}
                <span className="sr-only"> {p.title}</span>
              </Button>
            )}
            <Button className="btn btn--quiet" onPress={onDismiss} isDisabled={busy}>
              Dismiss<span className="sr-only"> {p.title}</span>
            </Button>
          </>
        ) : null
      }
    >
      {gaps.length > 0 && (
        <p className="failure" role="note" data-proposal-gaps="">
          {gapsText(gaps, area ? sourceLabel(area) : tracker)}
        </p>
      )}
      {p.outcome && writesOff ? (
        <>
          <p className="failure" role="status" data-writes-off="">
            {writesOff}
          </p>
          <details className="proposal-command" data-outcome-details="">
            <summary>
              <SummaryChevron />
              Details
            </summary>
            <p className="note">What toil said, {dateTime(p.outcome.at)}:</p>
            <pre className="command">
              <code>{p.outcome.message}</code>
            </pre>
          </details>
        </>
      ) : applied && p.outcome?.ok ? (
        <p className="note" role="status" data-applied-line="">
          Applied to {item ? `${sourceLabel(item.source.area)} ${shortKey(item)}` : tracker} {appliedAt.includes(',') ? 'on' : 'at'} {appliedAt}.
          {item?.url && (
            <>
              {' '}
              <a className="btn btn--secondary btn--sm item-open" href={item.url} target="_blank" rel="noopener noreferrer">
                Open in {sourceLabel(item.source.area)} <ExternalIcon size={14} className="icon--external-link" />
                <span className="sr-only"> (opens a new tab)</span>
              </a>
            </>
          )}
        </p>
      ) : (
        p.outcome && (
          <p className={p.outcome.ok ? 'note' : 'failure'} role="status">
            {dateTime(p.outcome.at)}: {p.outcome.message}
          </p>
        )
      )}
      {applied && recheck}
    </ProposalCard>
  );
}

/**
 * One column of a field's diff, line by line (#657, round 4): lines the
 * proposal keeps read plainly in both columns; a line it removes is struck
 * through in Now (muted, not struck, once applied, when it is a record); a
 * line it adds is emphasised in Proposed. Each marked line says so to a
 * screen reader, which can't see a strike.
 */
function DiffSide({ row, side, applied }: { row: DiffRow; side: 'before' | 'after'; applied: boolean }) {
  const lines = sideOf(lineDiff(richText(row.before ?? ''), richText(row.after)), side);
  return (
    <span className="assign-lines-diff" data-diff-side={side}>
      {lines.map((l, i) => (
        <span key={i} className={`diff-line diff-line--${l.kind === 'del' && applied ? 'was' : l.kind}`} data-diff={l.kind}>
          {l.kind === 'del' && l.text.trim() && <span className="sr-only">{applied ? 'Was: ' : 'Removed: '}</span>}
          {l.kind === 'add' && l.text.trim() && <span className="sr-only">Added: </span>}
          {l.text || '\u00a0'}
        </span>
      ))}
    </span>
  );
}

/**
 * Sync and judge again (#657, round 4), on a rule fix's applied card: syncs
 * the Toil project, which reads the applied item back by its key, then asks
 * the AI agent to judge the item on what that sync read, once, since
 * the person's press asked for it. The verdicts shown are the ones that press
 * answered with, kept outside the page (the sync remounts it), and nothing is
 * said about a rule until one is on screen (principle 12). Every way it can
 * end says so: a verdict, a rule the agent still didn't judge and why, a sync
 * that read nothing newer, or the agent's failure, never a wait with no end.
 */
export function CheckAgain({ a }: { a: Assignment }) {
  const { sync, syncedAt, rules, now, toilProject, byId } = useData();
  const [, setPressed] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const at = a.rules?.length ? askedAt(a.id) : undefined;
  const fresh = at !== undefined && Date.parse(now) > Date.parse(at);
  const run = useJudgeAgain(a.id, at);
  // A sync that finished after the press without a newer reading (it failed, or read nothing) leaves nothing new to judge.
  const pressed = pressedAt(a.id);
  const staleSync = at !== undefined && !fresh && Boolean(syncedAt && pressed && Date.parse(syncedAt) >= Date.parse(pressed));
  // Once the new reading is here, the agent judges the item, once per press; the server leaves alone any verdict that still holds.
  const judge = rules?.judge;
  useEffect(() => {
    if (!fresh || at === undefined || !judge || rules?.reading.state !== 'read') return;
    judgeAgain(a.id, at, () => judge([a.item]));
  }, [fresh, at, judge, rules?.reading.state, a.id, a.item]);
  const reading = run?.state === 'done' ? readingOf(run.result.view) : undefined;
  const again = reading && a.rules?.length ? rulesAgain(a.rules, reading, a.item) : null;
  const unjudged = again && run?.state === 'done' ? notJudgedText(again, run.result.notes) : null;
  // The sync remounts the page at its top, so the result is brought to the button once, where the press was made (round 5).
  const settled = run?.state === 'done' || run?.state === 'failed' || staleSync;
  useEffect(() => {
    if (settled && at !== undefined && firstShowing(a.id, at)) box.current?.scrollIntoView?.({ block: 'center' });
  }, [settled, at, a.id]);
  if (!sync || !a.rules?.length) return null;
  const item = byId.get(a.item);
  // The verdict on the same reading, so "ready to start" is said only when it is (principle 12).
  const after = again && reading && !unjudged && item ? readiness({ item, settings: withRules(toilProject.readiness, reading), byId }) : null;
  const passed = again && !unjudged ? passedText(again, item ? shortKey(item) : a.item, after) : null;
  const press = () => {
    askRecheck(a.id, now);
    setPressed((n) => n + 1);
    sync();
  };
  const failure = fresh && rules?.reading.state === 'failed' ? `Toil UI couldn't read the ticket rules: ${rules.reading.message}` : run?.state === 'failed' ? `Your AI agent couldn't judge the rule again: ${run.message}` : staleSync ? "The sync finished without a newer reading of the Toil project, so there is nothing new to judge. The Sync panel says what happened." : unjudged;
  const busy = (at !== undefined && !fresh && !staleSync) || run?.state === 'judging' || Boolean(rules?.judging);
  return (
    <div className="check-again" data-check-again="" ref={box}>
      <Cluster>
        <Button className="btn" onPress={press} isDisabled={busy}>
          <AgentMark />
          Sync and judge again
        </Button>
        <span className={passed ? 'check-again--pass' : 'note'} role="status" data-again-result={passed ? 'pass' : failure ? 'failed' : undefined}>
          {failure
            ? null
            : at !== undefined && !fresh
              ? 'Syncing, then your AI agent judges the rule again. The Sync panel says how it is going.'
              : fresh && !again
                ? 'Your AI agent is judging the rule on the new reading…'
                : passed
                  ? passed
                  : again
                    ? `Read ${dateTime(now)}.`
                    : 'Reads the Toil project again, then asks your AI agent to judge the rule on what it read.'}
        </span>
      </Cluster>
      {failure && (
        <p className="failure" role="alert" data-again-failure="">
          {failure}
        </p>
      )}
      {again && !passed && (
        <ul className="rows check-again__rules">
          {again.map((r) => (
            <li key={r.name} className={r.state === 'pass' ? 'check-again--pass' : r.state === 'missing' ? 'check-again--missing' : undefined} data-again={r.state}>
              {againText(r)}
              {r.by && <span className="note"> ({r.by}'s reading)</span>}
            </li>
          ))}
        </ul>
      )}
      {passed && <p className="note">Read {dateTime(now)}.</p>}
    </div>
  );
}

/** A field by its plain name where one is known, with the tracker's own id one hover away; the id itself where none is. */
function FieldName({ field, name }: { field: string; name: string | null }) {
  return name ? <span title={`In the tracker: ${field}`}>{name}</span> : <code>{field}</code>;
}
