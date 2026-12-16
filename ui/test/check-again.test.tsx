// @vitest-environment jsdom
// A re-inspection booked after the work was signed off, which is the order most audits only aspire to.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { resetApplied } from '../src/applied.ts';
import { settledState, type AssignmentRecord, type AssignmentsApi } from '../src/assign/model.ts';
import { resetRechecks } from '../src/assign/recheck.ts';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureConfig } from '../src/fixtures/config.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import { fixtureStandards, SAMPLE_JUDGE } from '../src/fixtures/standards.ts';
import type { RuleVerdict, RulesApi, RulesView } from '../src/rules.ts';
import { resetBrowserState } from './views-kit.tsx';

/**
 * Sync and judge again (#657, round 4): an applied fix's card syncs the Toil
 * project, then asks the AI agent to judge the rule on what that sync read,
 * once, and says nothing about the rule until that verdict is on screen.
 */

beforeEach(() => {
  resetBrowserState();
  resetApplied();
  resetRechecks();
});

const ITEM = 'corp-jira:PAY-103';

/** The sample's assignments with one rule fix on PAY-103, its proposal applied. */
async function appliedFix(): Promise<{ api: AssignmentsApi; id: string }> {
  const real = fixtureAssignments({ delay: 0 });
  const a = await real.assign({ toilProject: 'card-payments', item: ITEM, mode: 'refine', adapter: 'codex', standard: { standard: 'acceptance-checklist', rule: 'checklist' } });
  let r: AssignmentRecord | null = null;
  await waitFor(async () => {
    r = structuredClone(await real.get(a.id));
    if (r.state !== 'needs-you') throw new Error('not yet');
  });
  const done = r!;
  for (const p of done.proposals) Object.assign(p, { status: 'applied', outcome: { at: '2026-10-13T09:15:00Z', ok: true, message: 'Applied with toil jira issue update.' } });
  done.state = settledState(done);
  return { api: { ...real, get: async (id) => (id === a.id ? structuredClone(done) : real.get(id)) }, id: a.id };
}

/**
 * The sample's rules, where the sync after an Apply changes PAY-103 (so its verdicts no longer hold) and the agent then
 * judges it met, or still missed: what a real Sync and judge again sees.
 */
function rulesAfterSync(outcome: 'met' | 'missed'): { api: RulesApi; synced: () => void; judged: () => number } {
  const base = fixtureStandards();
  let changed = false;
  let again: RuleVerdict[] | null = null;
  let presses = 0;
  const read = async (p: string): Promise<RulesView> => {
    const v = structuredClone(await base.read(p));
    if (changed) v.verdicts[ITEM] = again ?? [];
    if (changed && !again) delete v.verdicts[ITEM];
    return v;
  };
  return {
    synced: () => void (changed = true),
    judged: () => presses,
    api: {
      read,
      judge: async (p, request) => {
        presses++;
        if (changed && request.items.includes(ITEM)) {
          const was = (await base.read(p)).verdicts[ITEM]!;
          again = was.map((v) => (v.standard === 'acceptance-checklist' ? { ...v, verdict: outcome, reason: outcome === 'met' ? 'The criteria are a list of statements a person can test.' : 'Still only one statement.', quote: outcome === 'met' ? '- Confirming a payment with a saved card token charges the card once.' : null, at: '2026-10-13T10:00:00.000Z' } : v));
        }
        return { view: await read(p), judged: 1, current: 0, left: 0, by: SAMPLE_JUDGE, notes: [] };
      },
    },
  };
}

describe('Sync and judge again (#657, round 4)', () => {
  it("syncs, then asks the agent to judge the item's new text once, and says the rule is now met, as its reading", async () => {
    const { api, id } = await appliedFix();
    const rules = rulesAfterSync('met');
    let syncs = 0;
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: rules.api, onSync: () => void syncs++ };
    const view = render(<App {...props} now={FIXTURE_NOW} />);
    const button = await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 });
    const box = button.closest<HTMLElement>('[data-check-again]')!;
    expect(box.querySelector('[data-again]')).toBeNull();
    await userEvent.click(button);
    expect(syncs).toBe(1);
    // Until a newer reading is on screen, it says only that it is syncing.
    expect(box.textContent).toContain('Syncing, then your AI agent judges the rule again.');
    expect(box.querySelector('[data-again]')).toBeNull();

    // The sync finishes: the app is given a later reading, on which the item changed and its verdict no longer holds.
    rules.synced();
    const later = new Date(Date.parse(FIXTURE_NOW) + 3_600_000).toISOString();
    await act(async () => view.rerender(<App {...props} now={later} />));
    // The result is beside the button, in the status line, with the readiness verdict on the same reading (round 5).
    const line = await waitFor(() => {
      const el = document.querySelector('[data-check-again] [data-again-result="pass"]');
      if (!el) throw new Error('not yet');
      return el;
    });
    expect(line.getAttribute('role')).toBe('status');
    expect(line.closest('.cluster, [class*="cluster"]')?.contains(document.querySelector('[data-check-again] button'))).toBe(true);
    // The sample's PAY-103 still waits on a blocker, so the verdict says that rather than "ready to start".
    expect(line.textContent).toBe("\u2713 The sample's scripted agent judges Acceptance criteria as a checklist now met. PAY-103 is blocked, so it isn't ready to start: Blockers, Acceptance criteria, Description, Written as a user story.");
    // One press, one judgement.
    expect(rules.judged()).toBe(1);
    expect(document.querySelector('[data-check-again] [data-again]')).toBeNull();
    expect(document.querySelector('[data-check-again]')!.textContent).toMatch(/Read /);
  });

  it('says what is still missing when the new reading still misses the rule', async () => {
    const { api, id } = await appliedFix();
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const rules = rulesAfterSync('missed');
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: rules.api, onSync: () => undefined };
    const view = render(<App {...props} now={FIXTURE_NOW} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 }));
    rules.synced();
    const later = new Date(Date.parse(FIXTURE_NOW) + 3_600_000).toISOString();
    await act(async () => view.rerender(<App {...props} now={later} />));
    const line = await waitFor(() => {
      const el = document.querySelector('[data-check-again] [data-again]');
      if (!el) throw new Error('not yet');
      return el;
    });
    expect(line.getAttribute('data-again')).toBe('missing');
    expect(line.textContent).toBe("Acceptance criteria as a checklist: still missed: Still only one statement (The sample's scripted agent's reading)");
  });

  it('shows the verdict the judge press answered with, even when the sync remounted the page while the agent was judging', async () => {
    const { api, id } = await appliedFix();
    const rules = rulesAfterSync('met');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: RulesApi = { read: rules.api.read, judge: async (p, request) => (await gate, rules.api.judge(p, request)) };
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: slow, onSync: () => undefined };
    const view = render(<App key="a" {...props} now={FIXTURE_NOW} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 }));
    rules.synced();
    const later = new Date(Date.parse(FIXTURE_NOW) + 3_600_000).toISOString();
    // The sync finishing remounts the App, as the local app does.
    await act(async () => view.rerender(<App key="b" {...props} now={later} />));
    await waitFor(() => expect(document.querySelector('[data-check-again]')?.textContent).toContain('Your AI agent is judging the rule on the new reading…'));
    // Another remount while the agent is still judging: the press isn't asked twice, and its answer still arrives.
    await act(async () => view.rerender(<App key="c" {...props} now={later} />));
    await act(async () => release());
    await waitFor(() => expect(document.querySelector('[data-check-again] [data-again-result="pass"]')).not.toBeNull());
    expect(rules.judged()).toBe(1);
  });

  it("says plainly when the agent couldn't judge, never a blank", async () => {
    const { api, id } = await appliedFix();
    const rules = rulesAfterSync('met');
    const failing: RulesApi = { read: rules.api.read, judge: async () => Promise.reject(new Error('Claude is not signed in.')) };
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: failing, onSync: () => undefined };
    const view = render(<App {...props} now={FIXTURE_NOW} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 }));
    rules.synced();
    await act(async () => view.rerender(<App key="b" {...props} now={new Date(Date.parse(FIXTURE_NOW) + 3_600_000).toISOString()} />));
    const failure = await waitFor(() => {
      const el = document.querySelector('[data-check-again] [data-again-failure]');
      if (!el) throw new Error('not yet');
      return el;
    });
    expect(failure.textContent).toBe("Your AI agent couldn't judge the rule again: Claude is not signed in.");
    expect(screen.getByRole('button', { name: 'Sync and judge again' }).hasAttribute('disabled')).toBe(false);
  });

  it('says which rule the agent left unjudged, and why, rather than waiting for ever', async () => {
    const { api, id } = await appliedFix();
    const rules = rulesAfterSync('met');
    const partial: RulesApi = { read: rules.api.read, judge: async (p) => ({ view: await rules.api.read(p), judged: 0, current: 0, left: 1, by: SAMPLE_JUDGE, notes: ['It stopped at the time limit of 30 minutes. 1 item is not judged yet.'] }) };
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: partial, onSync: () => undefined };
    const view = render(<App {...props} now={FIXTURE_NOW} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 }));
    rules.synced();
    await act(async () => view.rerender(<App key="b" {...props} now={new Date(Date.parse(FIXTURE_NOW) + 3_600_000).toISOString()} />));
    const failure = await waitFor(() => {
      const el = document.querySelector('[data-check-again] [data-again-failure]');
      if (!el) throw new Error('not yet');
      return el;
    });
    expect(failure.textContent).toBe("Your AI agent didn't judge Acceptance criteria as a checklist on the new reading. It stopped at the time limit of 30 minutes. 1 item is not judged yet. Press Sync and judge again to ask once more.");
  });

  it('says so when the sync finished without a newer reading, rather than syncing for ever', async () => {
    const { api, id } = await appliedFix();
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    const props = { execute: fixtureExecute().execute, agent: scriptedAgent(), config: fixtureConfig(), preview: true, assignments: api, rules: rulesAfterSync('met').api, onSync: () => undefined, now: FIXTURE_NOW };
    const view = render(<App key="a" {...props} syncedAt={null} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sync and judge again' }, { timeout: 4000 }));
    // The sync stopped: its finish is recorded, and the reading on screen is no newer than the one pressed on.
    await act(async () => view.rerender(<App key="b" {...props} syncedAt={new Date(Date.now() + 1000).toISOString()} />));
    const failure = await waitFor(() => {
      const el = document.querySelector('[data-check-again] [data-again-failure]');
      if (!el) throw new Error('not yet');
      return el;
    });
    expect(failure.textContent).toContain('The sync finished without a newer reading of the Toil project');
    expect(screen.getByRole('button', { name: 'Sync and judge again' }).hasAttribute('disabled')).toBe(false);
  });

  it("isn't offered where nothing can sync", async () => {
    const { api, id } = await appliedFix();
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} config={fixtureConfig()} preview now={FIXTURE_NOW} assignments={api} rules={fixtureStandards()} />);
    await screen.findByRole('article', { name: /Proposal:/ }, { timeout: 4000 });
    expect(screen.queryByRole('button', { name: 'Sync and judge again' })).toBeNull();
  });

  it('turns the questions into a quiet line once every change is applied, with nothing to ask for (round 5)', async () => {
    const { api, id } = await appliedFix();
    window.location.hash = `#/project/card-payments/board?agent=${id}`;
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} config={fixtureConfig()} preview now={FIXTURE_NOW} assignments={api} rules={fixtureStandards()} />);
    await screen.findByRole('article', { name: /Proposal:/ }, { timeout: 4000 });
    expect(document.querySelector('section[aria-labelledby="assign-questions"]')).toBeNull();
    const lines = [...document.querySelectorAll('[data-still-to-confirm] li')].map((l) => l.textContent);
    // The fix was for the checklist; the rewrite is checked against every rule, so the story's other miss stays said (#657).
    expect(lines).toEqual([
      'Still to confirm with the team: What should the customer see when the stored token is declined?',
      'Still to confirm with the team: The rewrite misses the ticket rule Written as a user story: The description is not written as "As a …, I want …, so that …".',
    ]);
    expect(document.body.textContent).not.toContain('ask for a new rewrite');
  });
});

describe('a rewrite that still has gaps (#657)', () => {
  it('says how many gaps and what each asks for, and keeps Apply off', async () => {
    const real = fixtureAssignments({ delay: 0 });
    const a = await real.assign({ toilProject: 'card-payments', item: ITEM, mode: 'refine', adapter: 'codex', standard: { standard: 'acceptance-checklist', rule: 'checklist' } });
    let r: AssignmentRecord | null = null;
    await waitFor(async () => {
      r = structuredClone(await real.get(a.id));
      if (r.state !== 'needs-you') throw new Error('not yet');
    });
    const held = r!;
    const row = held.proposals[0]!.diff[0]!;
    row.after = 'Steps to reproduce\n1. Open [GAP: which page].\n2. Pay with [GAP: which payment or card].\n3. Double-click [TODO].';
    const api: AssignmentsApi = { ...real, get: async (id) => (id === a.id ? structuredClone(held) : real.get(id)) };
    window.location.hash = `#/project/card-payments/board?agent=${a.id}`;
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} config={fixtureConfig()} preview now={FIXTURE_NOW} assignments={api} rules={fixtureStandards()} />);
    const card = await screen.findByRole('article', { name: /Proposal:/ }, { timeout: 4000 });
    expect(card.querySelector('[data-proposal-gaps]')?.textContent).toBe('This rewrite still has 3 gaps to fill: which page; which payment or card; TODO. Applying it would write those placeholders into the item as they are, so Apply stays off. Answer the questions in Jira and ask for a new rewrite, or dismiss this one.');
    const apply = [...card.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Apply'))!;
    expect(apply.hasAttribute('disabled')).toBe(true);
    // Dismiss stays: the person decides what happens to it.
    expect([...card.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Dismiss'))!.hasAttribute('disabled')).toBe(false);
  });
});
