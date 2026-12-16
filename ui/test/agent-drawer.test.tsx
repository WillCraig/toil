// @vitest-environment jsdom
// The assignment page was retired with full honours and no leaving do; its duties passed to a drawer, which these tests interview.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRoute, upgradeHash } from '../src/App.tsx';
import { LIVE_LINES } from '../src/assign/drawer.tsx';
import { withLine } from '../src/assign/live.ts';
import { DEFAULT_TASK_SETTINGS, SANDBOX_CONSENT, type AssignmentEvent, type AssignmentsApi, type AssignRequest, type Finding, type TaskSettings, type TranscriptEntry } from '../src/assign/model.ts';
import { MAX_TRANSCRIPT } from '../src/assign/queue.ts';
import { SAMPLE_IDS, SAMPLE_REMOTE, fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureClassify } from '../src/fixtures/classify.ts';
import { agentHref, unagentHref } from '../src/format.ts';
import { cleanupView, item, open, resetBrowserState, violations } from './views-kit.tsx';

/**
 * The agent drawer (#697): one agent's work on one item, beside the board, at its own address. One test a state the
 * sample seeds (working, a question, a finished plan, a build with its diff, a failure), then the board card's row, the
 * assign form's findings and consent screen, and the toil project's agent settings.
 */

beforeEach(resetBrowserState);

const drawerAt = (id: string) => `#/project/card-payments/board?agent=${id}`;
const drawer = async (name: string) => screen.findByRole('complementary', { name }, { timeout: 4000 });

describe("the drawer's address", () => {
  it('rewrites the retired assignment page to the drawer over the board, keeping the rest of the query', () => {
    expect(upgradeHash('#/project/card-payments/assignment/sample-plan-00000007')).toBe('#/project/card-payments/board?agent=sample-plan-00000007');
    expect(upgradeHash('#/project/card-payments/assignment/a1?item=corp-jira%3APAY-101')).toBe('#/project/card-payments/board?agent=a1&item=corp-jira%3APAY-101');
    expect(upgradeHash('#/dossier/card-payments/assignment/a1')).toBe('#/project/card-payments/board?agent=a1');
    // Anything else is left as it was.
    expect(upgradeHash('#/project/card-payments/board?agent=a1')).toBe('#/project/card-payments/board?agent=a1');
  });

  it('is read beside the item and the items a drawer may name, on any page of the toil project but a job', () => {
    expect(parseRoute('#/project/card-payments/board?agent=a1')).toMatchObject({ toilProject: 'card-payments', agent: 'a1' });
    expect(parseRoute('#/project/card-payments/people?agent=a1&item=corp-jira%3APAY-101')).toMatchObject({ agent: 'a1', peek: 'corp-jira:PAY-101' });
    expect(parseRoute('#/project/card-payments/board')).not.toHaveProperty('agent');
    expect(parseRoute('#/settings/general?agent=a1')).not.toHaveProperty('agent');
  });

  it('opens over the page it was asked from, and closes back to that page alone', () => {
    expect(agentHref('#/project/p/people?item=x&items=blocked', 'a1')).toBe('#/project/p/people?items=blocked&agent=a1');
    expect(unagentHref('#/project/p/people?items=blocked&agent=a1&item=x')).toBe('#/project/p/people?items=blocked');
    expect(unagentHref('#/project/p/board?agent=a1')).toBe('#/project/p/board');
  });

  it('lands an old link in the drawer, and Escape or Close goes back to the board', async () => {
    await open(`#/project/card-payments/assignment/${SAMPLE_IDS.plan}`, { assignments: fixtureAssignments({ delay: 0 }) });
    expect(window.location.hash).toBe(drawerAt(SAMPLE_IDS.plan));
    const aside = await drawer('Tokenise card numbers at the edge');
    // Focus moves into the drawer, onto its title.
    await waitFor(() => expect(document.activeElement).toBe(within(aside).getByRole('heading', { level: 2 })));
    expect(within(aside).getByRole('link', { name: 'Close the drawer' }).getAttribute('href')).toBe('#/project/card-payments/board');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(window.location.hash).toBe('#/project/card-payments/board'));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Tokenise card numbers at the edge' })).toBeNull());
  }, 20_000);

  it('says so when the address names no assignment', async () => {
    await open(drawerAt('no-such-assignment'), { assignments: fixtureAssignments({ delay: 0 }) });
    const aside = await drawer('No such agent run');
    expect(within(aside).getByRole('alert').textContent).toMatch(/no-such-assignment/);
  }, 20_000);
});

/** The sample's API with a stream the test writes to, as the server's does when a run writes a transcript line. */
function streaming(base: AssignmentsApi = fixtureAssignments({ delay: 0 })) {
  const listeners = new Set<(e: AssignmentEvent) => void>();
  const api: AssignmentsApi = {
    ...base,
    events: async (_since, onEvent, signal) => {
      listeners.add(onEvent);
      await new Promise<void>((done) => signal.addEventListener('abort', () => done(), { once: true }));
      listeners.delete(onEvent);
    },
  };
  return { api, emit: (e: AssignmentEvent) => [...listeners].forEach((l) => l(e)), listening: () => listeners.size };
}

describe('a run that is working', () => {
  it('leads with what the agent is doing now and the latest lines, which arrive from the stream without a second reading', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let reads = 0;
    const s = streaming({ ...base, get: async (id) => (reads++, base.get(id)) });
    await open(drawerAt(SAMPLE_IDS.working), { assignments: s.api });
    const aside = await drawer('Refund total rounds half-cents down');
    const live = aside.querySelector('[data-assignment-live]')!;
    expect(live.textContent).toBe('Reading the code reviews linked to PAY-104');
    expect(live.getAttribute('aria-live')).toBe('polite');
    const stream = aside.querySelector<HTMLElement>('[data-agent-stream]')!;
    const before = stream.querySelectorAll('li').length;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThanOrEqual(LIVE_LINES);
    expect(within(aside).getByRole('button', { name: 'Stop' })).toBeTruthy();
    // One stream for the whole app: the notices, the board's cards and the drawer all listen on it.
    await waitFor(() => expect(s.listening()).toBe(1));
    const readsBefore = reads;
    const record = await base.get(SAMPLE_IDS.working);
    s.emit({ seq: 900, at: '2026-10-13T07:59:00.000Z', id: record.id, toilProject: 'card-payments', item: record.item, kind: 'line', state: 'working', previous: 'working', message: '', live: 'Running the refund tests', line: { n: record.transcript.length, entry: { at: '2026-10-13T07:59:00.000Z', kind: 'activity', title: 'Now: Running the refund tests' } } });
    await waitFor(() => expect(live.textContent).toBe('Running the refund tests'));
    expect(stream.querySelectorAll('li').length).toBe(before + 1);
    expect(stream.lastElementChild!.textContent).toContain('Now: Running the refund tests');
    expect(reads).toBe(readsBefore);
    // The card on the board says the same line, from the same event.
    expect(document.querySelector(`[data-card-agent][data-agent-open="${SAMPLE_IDS.working}"]`)!.textContent).toContain('Running the refund tests');
  }, 20_000);
});

describe("a transcript's lines from the stream", () => {
  const line = (i: number): TranscriptEntry => ({ at: `2026-10-13T07:00:00.${String(i % 1000).padStart(3, '0')}Z`, kind: 'activity', title: `Line ${i}` });

  it('appends the next line, rewrites one it already holds, and asks for the whole of it when one was missed', () => {
    const t = [line(0), line(1)];
    expect(withLine(t, 2, line(2))).toEqual([line(0), line(1), line(2)]);
    expect(withLine(t, 1, line(9))).toEqual([line(0), line(9)]);
    expect(withLine(t, 3, line(3))).toBeNull();
  });

  it('stays at the cap once full: each new line arrives at the last number and pushes the oldest of the newest out', () => {
    let t: TranscriptEntry[] = Array.from({ length: MAX_TRANSCRIPT }, (_, i) => line(i));
    for (const i of [MAX_TRANSCRIPT, MAX_TRANSCRIPT + 1, MAX_TRANSCRIPT + 2]) t = withLine(t, MAX_TRANSCRIPT - 1, line(i))!;
    expect(t).toHaveLength(MAX_TRANSCRIPT);
    expect(t.at(-1)).toEqual(line(MAX_TRANSCRIPT + 2));
    expect(t.slice(-3).map((e) => e.title)).toEqual([`Line ${MAX_TRANSCRIPT}`, `Line ${MAX_TRANSCRIPT + 1}`, `Line ${MAX_TRANSCRIPT + 2}`]);
    // The first line and the slot after it (the server's note that earlier lines were dropped) stay where they are.
    expect(t.slice(0, 3).map((e) => e.title)).toEqual(['Line 0', 'Line 1', 'Line 5']);
    // The same line heard twice (the stream carrying on after a drop) changes nothing.
    expect(withLine(t, MAX_TRANSCRIPT - 1, line(MAX_TRANSCRIPT + 2))).toEqual(t);
  });
});

describe('a run that stopped on a question', () => {
  it('keeps a half-typed answer when the drawer is closed and opened again, and opens a cited item in its drawer over this one', async () => {
    const api = fixtureAssignments({ delay: 0 });
    await open(drawerAt(SAMPLE_IDS.ask), { assignments: api });
    let aside = await drawer('Charge a stored token');
    const user = userEvent.setup();
    await user.type(within(aside).getByRole('textbox', { name: 'Your answer' }), 'Fail straight away, and');
    // A chip in the agent's own words opens the item's drawer over this one, as the key in the drawer's head does, not the item's page.
    const chip = aside.querySelector<HTMLAnchorElement>('[data-agent-ask] a[data-cite], [data-agent-ask] a.ticket-chip');
    expect(chip).not.toBeNull();
    expect(chip!.getAttribute('href')).toMatch(/^#\/project\/card-payments\/board\?agent=sample-ask-000000006&item=/);
    cleanupView();
    await open(drawerAt(SAMPLE_IDS.ask), { assignments: api });
    aside = await drawer('Charge a stored token');
    const box = within(aside).getByRole('textbox', { name: 'Your answer' }) as HTMLInputElement;
    expect(box.value).toBe('Fail straight away, and');
    // Emptying the field forgets it, so the next test starts from nothing.
    await user.clear(box);
    cleanupView();
    await open(drawerAt(SAMPLE_IDS.ask), { assignments: api });
    aside = await drawer('Charge a stored token');
    expect((within(aside).getByRole('textbox', { name: 'Your answer' }) as HTMLInputElement).value).toBe('');
  }, 20_000);

  it('shows the question, its answers as buttons that fill the field, and Send, which says the agent starts again in its sandbox', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const sent: Array<[string, string]> = [];
    const api: AssignmentsApi = { ...base, answer: async (id, text) => (sent.push([id, text]), base.answer!(id, text)) };
    await open(drawerAt(SAMPLE_IDS.ask), { assignments: api });
    const aside = await drawer('Charge a stored token');
    const ask = aside.querySelector<HTMLElement>('[data-agent-ask]')!;
    expect(ask.textContent).toContain('should the charge be tried once more, or fail straight away?');
    // Up front: the branch and whose copy it is. The folder's path is one step in, under Run details.
    expect(aside.querySelector('[data-agent-worktree]')!.textContent).toBe('Its work is on toil/PAY-103, in a copy of payments-core of its own.');
    expect(aside.querySelector('[data-assignment-run]:not([open]) [data-agent-folder]')!.textContent).toMatch(/^The task's own folder on this computer:/);
    const send = within(ask).getByRole('button', { name: 'Send' });
    expect(send.querySelector('[data-agent-mark]')).not.toBeNull();
    expect((send as HTMLButtonElement).disabled).toBe(true);
    const user = userEvent.setup();
    await user.click(within(ask).getByRole('button', { name: 'Try once more, then fail' }));
    expect((within(ask).getByRole('textbox', { name: 'Your answer' }) as HTMLInputElement).value).toBe('Try once more, then fail');
    // What Send starts is in its tooltip, not in a sentence beside it (principle 11).
    expect(ask.textContent).not.toContain('Sending your answer starts');
    await user.hover(send);
    expect((await screen.findByRole('tooltip', undefined, { timeout: 3000 })).textContent).toBe('Sending your answer starts Codex again, in its sandbox.');
    await user.click(send);
    await waitFor(() => expect(sent).toEqual([[SAMPLE_IDS.ask, 'Try once more, then fail']]));
    // The same assignment runs again; the question and its answer stay on the record, one step in.
    await waitFor(() => expect(aside.querySelector('[data-agent-ask]')).toBeNull());
    await waitFor(() => expect(aside.querySelector('[data-agent-answered]')?.textContent).toContain('You answered: Try once more, then fail'));
  }, 20_000);
});

describe('a finished plan', () => {
  it('leads with how the agent says it went, then the plan and where it is kept, and offers the build', async () => {
    const { container } = await open(drawerAt(SAMPLE_IDS.plan), { assignments: fixtureAssignments({ delay: 0 }) });
    const aside = await drawer('Tokenise card numbers at the edge');
    const summary = aside.querySelector<HTMLElement>('[data-agent-summary="done"]')!;
    expect(summary.textContent).toMatch(/^How Claude says it wentFinished\./);
    expect(summary.querySelectorAll('[data-agent-to-check] li')).toHaveLength(1);
    const plan = aside.querySelector<HTMLElement>('[data-agent-plan="repo"]')!;
    expect(plan.querySelector('[data-plan-where]')!.textContent).toBe('Kept in the repository: plans/PAY-101.md on toil/PAY-101, written 13 Oct 2026.');
    expect(plan.textContent).toContain('# Plan for PAY-101');
    expect(summary.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await violations(container)).toEqual([]);
    // The next step is one button, which opens the assign form on Implement for the same item.
    const next = aside.querySelector<HTMLElement>('[data-agent-next="implement"]')!;
    const build = within(next).getByRole('button', { name: /^Implement it/ });
    expect(build.querySelector('[data-agent-mark]')).not.toBeNull();
    // No proposal waits, so the next step is the accent control; what it does is its tooltip, with no sentence beside it.
    expect(build.classList.contains('btn--accent')).toBe(true);
    expect(next.textContent).not.toContain('An agent builds it');
    await userEvent.hover(build);
    expect((await screen.findByRole('tooltip', undefined, { timeout: 3000 })).textContent).toBe('An agent builds it from this plan, in a copy of the code of its own.');
    // The task's folder is one step in, under Run details.
    expect(aside.querySelector('[data-assignment-run]:not([open]) [data-agent-folder]')!.textContent).toMatch(/^The task's own folder on this computer:/);
    await userEvent.click(build);
    // The press settled the step, the agent and the repository, so the dialog opens on the yes, with them as one line and Change for the rest.
    const dialog = await screen.findByRole('dialog', { name: 'Before Codex starts' });
    expect(dialog.querySelector('[data-consent-line]')!.textContent).toMatch(/^StartsImplement · Codex · payments-core/);
    expect(within(dialog).getByRole('button', { name: /Start in the sandbox/ })).toBeTruthy();
    expect(within(dialog).queryByRole('radiogroup', { name: /What should it do|Step/ })).toBeNull();
    // Opening it once is having seen it: the card goes quiet, since nothing is left to do on a plan that is kept.
    expect(document.querySelector(`[data-card-agent][data-agent-open="${SAMPLE_IDS.plan}"]`)).toBeNull();
  }, 20_000);

  it('leads with Review and apply while a change waits, and offers the next step only once each is applied or dismissed (#709)', async () => {
    await open(drawerAt(SAMPLE_IDS.proposals), { assignments: fixtureAssignments({ delay: 0 }) });
    const aside = await screen.findByRole('complementary', undefined, { timeout: 4000 });
    const review = await within(aside).findByRole('button', { name: 'Review and apply' });
    expect(review.classList.contains('btn--accent')).toBe(true);
    expect(within(aside).getByRole('heading', { name: 'Rewrite to apply' })).toBeTruthy();
    // Nothing after it is offered while the change waits: Apply is the next press.
    expect(aside.querySelector('[data-agent-next]')).toBeNull();
    await userEvent.click(review);
    const apply = aside.querySelector<HTMLElement>('[data-apply]')!;
    await waitFor(() => expect(document.activeElement).toBe(apply));
    // Dismissed, the step that follows the Refine appears: the plan, never Implement from nothing.
    await userEvent.click(within(aside).getByRole('button', { name: /^Dismiss/ }));
    const next = await waitFor(() => {
      const n = aside.querySelector<HTMLElement>('[data-agent-next="plan"]');
      expect(n).not.toBeNull();
      return n!;
    });
    expect(aside.querySelector('[data-agent-next="implement"]')).toBeNull();
    const build = within(next).getByRole('button', { name: /^Plan it/ });
    expect(build.querySelector('[data-agent-mark]')).not.toBeNull();
    expect(within(aside).queryByRole('button', { name: 'Review and apply' })).toBeNull();
  }, 20_000);

  it('says when the plan is not kept where the toil project keeps plans, and keeps it privately on a press', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const waiting = 'card-payments has no copy of payments-core to keep it in.';
    let kept = false;
    const api: AssignmentsApi = {
      ...base,
      get: async (id) => {
        const r = await base.get(id);
        return id === SAMPLE_IDS.plan && !kept ? { ...r, plan: { ...r.plan!, waiting } } : r;
      },
      keepPlan: async (id) => ((kept = true), base.keepPlan!(id)),
    };
    await open(drawerAt(SAMPLE_IDS.plan), { assignments: api });
    const aside = await drawer('Tokenise card numbers at the edge');
    await waitFor(() => expect(aside.querySelector('[data-plan-waiting]')?.textContent).toContain(`The plan isn't kept in the repository yet. ${waiting}`));
    await userEvent.click(within(aside).getByRole('button', { name: 'Keep it privately' }));
    await waitFor(() => expect(aside.querySelector('[data-agent-plan="private"] [data-plan-where]')?.textContent).toMatch(/^Kept private to toil ui: plan-/i));
    expect(aside.querySelector('[data-plan-waiting]')).toBeNull();
    // The sample writes nothing anywhere, and says so beside the result.
    const outcome = aside.querySelector<HTMLElement>('[data-agent-plan] [data-agent-outcome="plan"]')!;
    expect(outcome.textContent).toMatch(/^Kept privately, as plan-.*This is sample data, so nothing was written anywhere\.$/);
    expect(outcome.getAttribute('role')).toBe('status');
    // The drawer's top line is for the presses made in its head, so it stays empty.
    expect(aside.querySelector('[data-agent-said]')!.textContent).toBe('');
  }, 20_000);
});

describe('the step after a plan', () => {
  it('opens the form on the repository the plan was written for, not the first one listed', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => { const l = await base.list(d); return { ...l, repos: [...l.repos, { name: 'ledger-api', path: '', cloned: true }] }; },
      get: async (id) => { const r = await base.get(id); return id === SAMPLE_IDS.plan ? { ...r, repo: 'ledger-api' } : r; },
      findings: async () => [],
    };
    await open(drawerAt(SAMPLE_IDS.plan), { assignments: api });
    const aside = await drawer('Tokenise card numbers at the edge');
    await userEvent.click(within(aside.querySelector<HTMLElement>('[data-agent-next="implement"]')!).getByRole('button', { name: /^Implement it/ }));
    // The next step opens straight on its yes, the step, the agent and the repository as one line.
    const dialog = await screen.findByRole('dialog', { name: 'Before Codex starts' });
    expect(dialog.querySelector('[data-consent-line]')!.textContent).toMatch(/^StartsImplement · Codex · ledger-api/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change the step, the agent or the repository' }));
    const repos = within(screen.getByRole('dialog')).getByRole('radiogroup', { name: 'Repository to work in' });
    expect(within(repos).getAllByRole('radio').map((r) => [(r as HTMLInputElement).value, (r as HTMLInputElement).checked])).toEqual([['payments-core', false], ['ledger-api', true]]);
  }, 20_000);
});

describe('a finished build', () => {
  it('says a plan that could not be read apart from no plan at all', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let unread: string | null = null;
    const api: AssignmentsApi = { ...base, get: async (id) => { const r = await base.get(id); return id === SAMPLE_IDS.built ? { ...r, plan: null, planUnread: unread } : r; } };
    await open(drawerAt(SAMPLE_IDS.built), { assignments: api });
    let aside = await drawer('Refund total rounds half-cents down');
    expect(aside.querySelector('[data-agent-plan="none"]')!.textContent).toBe('No plan was found for this item, so it worked from the item alone.');
    cleanupView();
    unread = 'Jira answered 503 when its attachments were read.';
    await open(drawerAt(SAMPLE_IDS.built), { assignments: api });
    aside = await drawer('Refund total rounds half-cents down');
    expect(aside.querySelector('[data-agent-plan="none"]')).toBeNull();
    expect(aside.querySelector('[data-agent-plan="unread"]')!.textContent).toBe("The plan couldn't be read, so nobody knows whether there is one: Jira answered 503 when its attachments were read. It worked from the item alone.");
  }, 20_000);

  it('says what came of Commit and Push beside the button, a failure as an alert, and holds every button until the record is read again', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let hold: Promise<void> | null = null;
    let release = () => undefined as void;
    const api: AssignmentsApi = {
      ...base,
      get: async (id) => (await hold, base.get(id)),
      commit: async (id) => {
        const a = await base.commit!(id);
        // The reading that follows the commit waits until the test lets it through.
        hold = new Promise<void>((done) => (release = done));
        return a;
      },
      push: async () => {
        throw new Error('git could not reach the remote.');
      },
    };
    await open(drawerAt(SAMPLE_IDS.built), { assignments: api });
    const aside = await drawer('Refund total rounds half-cents down');
    const branch = () => aside.querySelector<HTMLElement>('[data-agent-branch]')!;
    const user = userEvent.setup();
    const commit = within(branch()).getByRole('button', { name: 'Commit' }) as HTMLButtonElement;
    await user.click(commit);
    const done = await waitFor(() => {
      const o = branch().querySelector<HTMLElement>('[data-agent-outcome="commit"]');
      expect(o).not.toBeNull();
      return o!;
    });
    expect(done.textContent).toMatch(/^Committed on toil\/PAY-104\./);
    expect(done.getAttribute('role')).toBe('status');
    // The commit is made, the record not yet read again: a second press has nothing true to act on, so every button waits.
    expect(commit.disabled).toBe(true);
    expect((within(aside).getByRole('button', { name: /^Verify it/ }) as HTMLButtonElement).disabled).toBe(true);
    release();
    hold = null;
    const push = (await within(aside).findByRole('button', { name: 'Push' })) as HTMLButtonElement;
    await waitFor(() => expect(push.disabled).toBe(false));
    await user.click(push);
    const failed = await waitFor(() => {
      const o = branch().querySelector<HTMLElement>('[data-agent-outcome="push"]');
      expect(o).not.toBeNull();
      return o!;
    });
    expect(failed.textContent).toBe('git could not reach the remote.');
    expect(failed.getAttribute('role')).toBe('alert');
    expect(failed.classList.contains('failure')).toBe(true);
    expect(aside.querySelector('[data-agent-said]')!.textContent).toBe('');
  }, 20_000);

  it('shows the branch and its diff, commits on a press, then shows the remote before it pushes, and offers the check', async () => {
    await open(drawerAt(SAMPLE_IDS.built), { assignments: fixtureAssignments({ delay: 0 }) });
    const aside = await drawer('Refund total rounds half-cents down');
    const branch = aside.querySelector<HTMLElement>('[data-agent-branch]')!;
    expect(within(branch).getByRole('heading', { name: 'Branch toil/PAY-104' })).toBeTruthy();
    expect(branch.textContent).toContain('2 changed files, not committed, in a copy of payments-core of its own.');
    // The folder's path is under Run details, not in the branch's part.
    expect(branch.querySelector('[data-agent-folder]')).toBeNull();
    expect(aside.querySelector('[data-assignment-run] [data-agent-folder]')).not.toBeNull();
    // The files are listed; the diff itself is one press further in.
    const diff = branch.querySelector<HTMLDetailsElement>('[data-agent-diff]')!;
    expect(diff.open).toBe(false);
    expect(within(diff).getByText('Read the change')).toBeTruthy();
    expect(diff.querySelector('.assign-diff')!.textContent).toContain('Math.round(cents)');
    // Nothing to push until there is a commit, so Push isn't there yet.
    expect(within(branch).queryByRole('button', { name: 'Push' })).toBeNull();
    expect(aside.querySelector('[data-agent-next="verify"]')).not.toBeNull();
    const user = userEvent.setup();
    // Commit and Push keep their names, each said in everyday words in its tooltip.
    await user.hover(within(branch).getByRole('button', { name: 'Commit' }));
    expect((await screen.findByRole('tooltip', undefined, { timeout: 3000 })).textContent).toBe("Commit: records this change on the task's branch, on this computer only. Nothing leaves it.");
    await user.click(within(branch).getByRole('button', { name: 'Commit' }));
    await waitFor(() => expect(aside.querySelector('[data-committed]')).not.toBeNull());
    expect(within(aside.querySelector<HTMLElement>('[data-agent-branch]')!).queryByRole('button', { name: 'Commit' })).toBeNull();
    // The remote is on screen before the press that sends anything to it.
    const to = aside.querySelector<HTMLElement>('[data-push-to]')!;
    expect(to.textContent).toContain(SAMPLE_REMOTE.replace(/^https:\/\//, ''));
    await user.click(within(to).getByRole('button', { name: 'Push' }));
    await waitFor(() => expect(aside.querySelector('[data-pushed]')?.textContent).toMatch(/^Pushed .* to:/));
    expect(aside.querySelector('[data-push-to]')).toBeNull();
    expect(aside.querySelector('[data-agent-next="verify"]')).not.toBeNull();
  }, 20_000);

  it('offers no Commit for a change the diff does not show whole, saying why, and says when there is nowhere to push', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let shape: 'hidden' | 'no-remote' = 'hidden';
    const api: AssignmentsApi = {
      ...base,
      get: async (id) => {
        const r = await base.get(id);
        if (id !== SAMPLE_IDS.built) return r;
        return shape === 'hidden' ? { ...r, branch: { ...r.branch!, hidden: ['assets/logo.png'] } } : { ...r, branch: { ...r.branch!, files: [], diff: null, commits: [{ at: '2026-10-13T07:00:00.000Z', commit: 'abc1234500' }], remote: null } };
      },
    };
    await open(drawerAt(SAMPLE_IDS.built), { assignments: api });
    let aside = await drawer('Refund total rounds half-cents down');
    expect(aside.querySelector('[data-commit-off]')!.textContent).toBe("Part of the change isn't shown here (assets/logo.png), so Toil UI won't commit what you couldn't read. The task's folder is under Run details: look there, and commit with your own git.");
    expect(within(aside).queryByRole('button', { name: 'Commit' })).toBeNull();
    cleanupView();
    shape = 'no-remote';
    await open(drawerAt(SAMPLE_IDS.built), { assignments: api });
    aside = await drawer('Refund total rounds half-cents down');
    expect(aside.querySelector('[data-push-off]')!.textContent).toBe("There is nowhere to push to: this Toil project names no remote for payments-core. The work stays on this computer, in the task's folder under Run details.");
    expect(within(aside).queryByRole('button', { name: 'Push' })).toBeNull();
  }, 20_000);
});

describe('a failed run', () => {
  it('keeps what went wrong and its fix on screen, above everything one step in', async () => {
    await open(drawerAt(SAMPLE_IDS.failed), { assignments: fixtureAssignments({ delay: 0 }) });
    const aside = await drawer('Tokenise card numbers at the edge');
    const stop = aside.querySelector<HTMLElement>('[data-agent-stop]')!;
    expect(stop.textContent).toMatch(/^Stopped at the time limit of 20 minutes.*Raise the limit/);
    expect(stop.closest('details')).toBeNull();
    // The run's figures and why it is out of date are one press in.
    expect(aside.querySelector('[data-assignment-run]:not([open])')!.textContent).toContain('Out of date:');
  }, 20_000);
});

describe("the board card's agent row", () => {
  it('says the step and what the agent is doing or waiting on, in one line, and opens its drawer', async () => {
    await open('#/project/card-payments/board', { assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelectorAll('[data-card-agent]').length).toBeGreaterThan(0), { timeout: 4000 });
    const rows = new Map([...document.querySelectorAll<HTMLAnchorElement>('[data-card-agent]')].map((r) => [r.closest('[role="group"]')!.querySelector('.key')!.textContent!, r]));
    // PAY-107 has no run, so a viewer can walk the journey from its first press.
    expect([...rows.keys()].sort()).toEqual(['PAY-101', 'PAY-102', 'PAY-103', 'PAY-104']);
    for (const r of rows.values()) expect(r.querySelector('[data-agent-mark]')).not.toBeNull();
    const now = (key: string) => rows.get(key)!.querySelector('.card-agent__now')!.textContent;
    expect(now('PAY-104')).toBe('Reading the code reviews linked to PAY-104');
    expect(now('PAY-103')).toMatch(/^Codex asks: The plan charges through the vault's token/);
    // Its Refine proposes a rewrite of the item, named as one on every screen (#709).
    expect(now('PAY-102')).toBe('Rewrite to apply');
    expect(now('PAY-101')).toMatch(/^Failed: Stopped at the time limit of 20 minutes/);
    // A done item with no agent on it carries no row, and the card's menu still gives it to one.
    expect(screen.getByRole('group', { name: /^PAY-105/ }).querySelector('[data-card-agent]')).toBeNull();
    expect(rows.get('PAY-103')!.getAttribute('href')).toBe(drawerAt(SAMPLE_IDS.ask));
    await userEvent.click(rows.get('PAY-103')!);
    await drawer('Charge a stored token');
    fireEvent.contextMenu(screen.getByRole('group', { name: 'PAY-107 Retry declined charges once' }));
    expect(await screen.findByRole('menuitem', { name: 'Send to AI agent…' })).toBeTruthy();
  }, 20_000);
});

describe('the assign form', () => {
  const formOn = async (api: AssignmentsApi, key = 'PAY-107') => {
    await open(item('card-payments', `corp-jira:${key}`), { assignments: api });
    await userEvent.click(await screen.findByRole('button', { name: /^Send to AI agent/ }));
    return screen.findByRole('dialog', { name: 'Send to AI agent' });
  };

  it('offers Refine, Plan, Implement, Verify and Investigate in that order, on the next unfinished step with where each stands, and shows what Toil UI found before Start', async () => {
    const dialog = await formOn(fixtureAssignments({ delay: 0 }), 'PAY-103');
    const steps = within(dialog).getByRole('radiogroup', { name: /What should it do|Step/ });
    expect(within(steps).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['refine', 'plan', 'implement', 'verify', 'investigate']);
    // PAY-103's build waits on an answer, so the start screen opens on Implement and says so (#709).
    expect((within(steps).getByRole('radio', { name: /^Implement/ }) as HTMLInputElement).checked).toBe(true);
    expect(dialog.querySelector('[data-step-choice="implement"]')!.hasAttribute('data-step-next')).toBe(true);
    expect(dialog.querySelector('[data-step-choice="implement"] [data-step-done]')!.textContent).toBe('Waiting on your answer');
    await userEvent.click(within(steps).getByRole('radio', { name: /^Refine/ }));
    // Refine goes on to the plan unless this run says otherwise (principle 13: the default is on, and changeable here).
    expect((within(dialog).getByRole('checkbox', { name: 'Also write the build plan (this run only)' }) as HTMLInputElement).checked).toBe(true);
    // PAY-103 waits on PAY-102, which isn't done.
    const found = await waitFor(() => {
      const f = dialog.querySelector<HTMLElement>('[data-finding="blocked"]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(found.textContent).toContain('PAY-102');
    expect(within(dialog).getByRole('heading', { name: 'What Toil UI found before the start' })).toBeTruthy();
  }, 20_000);

  it("won't start past a finding that stops the step, and says what settles it", async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = { ...base, findings: async () => [{ kind: 'no-clone', level: 'stop', text: 'Toil UI has no copy of payments-core to work in.', fix: 'Press Get the code under Settings, Toil projects.' }] };
    const dialog = await formOn(api);
    const stop = await waitFor(() => {
      const f = dialog.querySelector<HTMLElement>('[data-finding="no-clone"][data-level="stop"]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(stop.textContent).toContain('Press Get the code under Settings, Toil projects.');
    expect((within(dialog).getByRole('button', { name: 'Send to AI agent' }) as HTMLButtonElement).disabled).toBe(true);
  }, 20_000);

  it('offers Clone on a finding that names where the code can be copied from: the address first, the clone on the press, then the findings read again', async () => {
    const URL = 'https://github.com/imagile/payments-core.git';
    const base = fixtureAssignments({ delay: 0 });
    const noClone: Finding = { kind: 'no-clone', level: 'stop', text: 'Toil UI has no copy of payments-core to work in.', fix: 'Clone it from the address below.', clone: { repo: 'payments-core', url: URL } };
    let cloned = false;
    let reads = 0;
    const api: AssignmentsApi = { ...base, findings: async () => (reads++, cloned ? [] : [noClone]) };
    const cloneRepo = vi.fn(async (_p: string, repo: string, url: string) => ((cloned = true), { repo, url, head: 'abc12345' }));
    await open(item('card-payments', 'corp-jira:PAY-107'), { assignments: api, classify: { ...fixtureClassify(), cloneRepo } });
    await userEvent.click(await screen.findByRole('button', { name: /^Send to AI agent/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Send to AI agent' });
    const stop = await waitFor(() => {
      const f = dialog.querySelector<HTMLElement>('[data-finding="no-clone"][data-level="stop"]');
      expect(f).not.toBeNull();
      return f!;
    });
    // The address is on screen before the press, and nothing was cloned to show it.
    expect(stop.querySelector('[data-clone-from="payments-core"]')!.textContent).toContain(URL);
    expect(cloneRepo).not.toHaveBeenCalled();
    const clone = within(stop).getByRole('button', { name: 'Clone payments-core' });
    // Clone starts no agent, so it carries no agent mark.
    expect(clone.querySelector('[data-agent-mark]')).toBeNull();
    expect((within(dialog).getByRole('button', { name: 'Send to AI agent' }) as HTMLButtonElement).disabled).toBe(true);
    const before = reads;
    await userEvent.click(clone);
    await waitFor(() => expect(cloneRepo).toHaveBeenCalledWith('card-payments', 'payments-core', URL));
    // The findings are read again, so the stop clears and the start is offered.
    await waitFor(() => expect(dialog.querySelector('[data-finding="no-clone"]')).toBeNull());
    expect(reads).toBeGreaterThan(before);
    expect(dialog.querySelector('[data-clone-said]')!.textContent).toBe('Cloned payments-core.');
    expect(dialog.querySelector('[data-clone-said]')!.getAttribute('role')).toBe('status');
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Send to AI agent' }) as HTMLButtonElement).disabled).toBe(false));
  }, 20_000);

  it('says why a Clone failed, keeps the finding, and leaves the button out where this Toil UI cannot clone', async () => {
    const URL = 'https://github.com/imagile/payments-core.git';
    const base = fixtureAssignments({ delay: 0 });
    const noClone: Finding = { kind: 'no-clone', level: 'stop', text: 'Toil UI has no copy of payments-core to work in.', fix: 'Clone it from the address below.', clone: { repo: 'payments-core', url: URL } };
    const api: AssignmentsApi = { ...base, findings: async () => [noClone] };
    const cloneRepo = vi.fn(async () => {
      throw new Error('git could not sign in to github.com.');
    });
    await open(item('card-payments', 'corp-jira:PAY-107'), { assignments: api, classify: { ...fixtureClassify(), cloneRepo } });
    await userEvent.click(await screen.findByRole('button', { name: /^Send to AI agent/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Send to AI agent' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Clone payments-core' }));
    const said = await waitFor(() => {
      const s = dialog.querySelector<HTMLElement>('[data-clone-said]');
      expect(s).not.toBeNull();
      return s!;
    });
    expect(said.textContent).toBe('git could not sign in to github.com.');
    expect(said.getAttribute('role')).toBe('alert');
    expect(said.classList.contains('failure')).toBe(true);
    expect(dialog.querySelector('[data-finding="no-clone"]')).not.toBeNull();
    // With no clone call to make (the site's preview), the address still shows and the button doesn't.
    cleanupView();
    await open(item('card-payments', 'corp-jira:PAY-107'), { assignments: api });
    await userEvent.click(await screen.findByRole('button', { name: /^Send to AI agent/ }));
    dialog = await screen.findByRole('dialog', { name: 'Send to AI agent' });
    const from = await waitFor(() => {
      const f = dialog.querySelector<HTMLElement>('[data-clone-from="payments-core"]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(from.textContent).toContain(URL);
    expect(within(dialog).queryByRole('button', { name: 'Clone payments-core' })).toBeNull();
  }, 20_000);

  it('asks for a yes on its own screen before a build: the three sentences word for word, the folder and branch, and consent sent only from there', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const asked: AssignRequest[] = [];
    const api: AssignmentsApi = { ...base, assign: async (r) => (asked.push(r), base.assign(r)) };
    const dialog = await formOn(api);
    const user = userEvent.setup();
    await user.click(within(dialog).getByRole('radio', { name: /^(Build|Implement)/ }));
    // An agent with no sandbox can't be chosen for a step that runs commands, and says why.
    const claude = within(dialog).getByRole('radio', { name: /^Claude/ }) as HTMLInputElement;
    expect(claude.disabled).toBe(true);
    // One short line on the choice; the server's whole reason is its tooltip.
    const why = claude.closest('label')!.querySelector<HTMLElement>('.agent-missing')!;
    expect(why.textContent).toBe("Can't implement or verify on this computer yet.");
    expect(why.title).toMatch(/can't implement or verify through Toil UI on this computer/);
    // No plan yet: the form offers to plan first, which goes back to that step.
    await waitFor(() => expect(dialog.querySelector('[data-finding="no-plan"]')).not.toBeNull());
    expect(within(dialog).getByRole('button', { name: 'Plan first' })).toBeTruthy();
    // The first step starts nothing: no Start, only Continue, and no agent mark on it.
    expect(within(dialog).queryByRole('button', { name: /^(Start|Send to AI agent)/ })).toBeNull();
    const next = within(dialog).getByRole('button', { name: 'Continue' });
    expect(next.querySelector('[data-agent-mark]')).toBeNull();
    await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
    await user.click(next);
    const consent = await waitFor(() => {
      const f = document.querySelector<HTMLElement>('form[data-consent]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(asked).toEqual([]);
    // The screen took the form's place, so focus is on its heading, not on a button that is gone.
    await waitFor(() => expect(document.activeElement).toBe(within(consent).getByRole('heading', { level: 2, name: 'Before Codex starts' })));
    expect([...consent.querySelectorAll('.assign-consent li')].map((li) => li.textContent)).toEqual([...SANDBOX_CONSENT]);
    expect(consent.querySelector('[data-consent-where]')!.textContent).toContain('toil/PAY-107');
    const start = within(consent).getByRole('button', { name: 'Start in the sandbox' });
    expect(start.querySelector('[data-agent-mark]')).not.toBeNull();
    await user.click(start);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatchObject({ item: 'corp-jira:PAY-107', mode: 'implement', adapter: 'codex', consent: true });
    await waitFor(() => expect(window.location.hash).toMatch(/[?&]agent=sample-new-/));
  }, 20_000);

  it('says the sandbox is off for the toil project, with the way to its settings, and offers no start', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = { ...base, list: async (d) => { const l = await base.list(d); return { ...l, task: { ...l.task!, sandbox: false } }; } };
    const dialog = await formOn(api);
    await userEvent.click(within(dialog).getByRole('radio', { name: /^(Build|Implement)/ }));
    const off = await waitFor(() => {
      const f = dialog.querySelector<HTMLElement>('[data-sandbox-off]');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(within(off).getByRole('link', { name: "Open card-payments's agent settings" }).getAttribute('href')).toBe('#/settings/projects/card-payments/agents');
    expect((within(dialog).getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
  }, 20_000);

  it('starts a renewed build that waits for Start through the same consent screen, in the repository it worked in', async () => {
    const base = fixtureAssignments({ delay: 0 });
    // Renew on a stale build that ran out of time: a step that runs code waits for the person's Start.
    const renewed = await base.renew(SAMPLE_IDS.failed);
    expect(renewed).toMatchObject({ state: 'queued', waiting: 'start' });
    const started: unknown[][] = [];
    const api: AssignmentsApi = {
      ...base,
      findings: async () => [],
      start: async (...args) => (started.push(args), base.get(renewed.id)),
    };
    await open(drawerAt(renewed.id), { assignments: api });
    const aside = await drawer('Tokenise card numbers at the edge');
    const user = userEvent.setup();
    await user.click(within(aside).getByRole('button', { name: /^Start/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /^Codex/ }));
    const next = within(dialog).getByRole('button', { name: 'Continue' });
    await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
    await user.click(next);
    await user.click(await screen.findByRole('button', { name: 'Start in the sandbox' }));
    await waitFor(() => expect(started).toEqual([[renewed.id, 'codex', true, 'payments-core']]));
  }, 20_000);
});

describe("a toil project's agent settings", () => {
  it('shows what is set and says it is read only where nothing can be saved', async () => {
    await open('#/settings/projects/card-payments/agents', { assignments: fixtureAssignments({ delay: 0 }) });
    const part = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('[data-agent-task]');
      expect(p).not.toBeNull();
      return p!;
    }, { timeout: 4000 });
    expect(part.querySelector('[data-agent-task-off]')!.textContent).toMatch(/^Read only here\./);
    const where = within(part).getByRole('radiogroup', { name: 'Where plans are kept' });
    expect(within(where).getAllByRole('radio').map((r) => r.closest('label')!.querySelector('strong')!.textContent)).toEqual(['In the repository (the default here)', 'On the work item', 'Private to Toil UI']);
    expect((within(where).getByRole('radio', { name: /^In the repository/ }) as HTMLInputElement).checked).toBe(true);
    // The notes say where a plan goes in words, with no file-name pattern to decode.
    expect(where.textContent).toContain("A file in the repository's plans folder, on the task's branch");
    expect(where.textContent).not.toMatch(/<item key>|YYYY/);
    // What the switch allows is in the sandbox's (i); under it, only the three short lines.
    expect(part.textContent).not.toContain('Off by default');
    const sandbox = within(part).getByRole('switch', { name: /Let an agent build and test in a sandbox/ }) as HTMLInputElement;
    expect(sandbox.checked).toBe(true);
    expect(sandbox.disabled).toBe(true);
    expect((within(part).getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement).value).toContain('npm run build');
    expect((within(part).getByRole('button', { name: 'Save instructions' }) as HTMLButtonElement).disabled).toBe(true);
    // The sample has no agent to draft with, so the control isn't there.
    expect(within(part).queryByRole('button', { name: /Draft with AI agent/ })).toBeNull();
  }, 20_000);

  it('saves each part on its own press, and a draft fills the box unsaved until Save', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let task: TaskSettings = { planStorage: null, sandbox: false, instructions: null, instructionsAt: null };
    const saved: Array<Partial<TaskSettings>> = [];
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => ({ ...(await base.list(d)), task: { ...task, storage: task.planStorage ?? 'repo' } }),
      saveTask: async (_p, change) => {
        saved.push(change);
        task = { ...task, ...change, ...(change.instructions !== undefined ? { instructionsAt: '2026-12-14T09:00:00.000Z' } : {}) };
        return task;
      },
      draftInstructions: async (_p, adapter) => ({ text: `Build: npm run build (drafted by ${adapter})`, from: ['README.md', 'package.json'] }),
    };
    await open('#/settings/projects/card-payments/agents', { assignments: api });
    const part = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('[data-agent-task]');
      expect(p).not.toBeNull();
      return p!;
    }, { timeout: 4000 });
    expect(part.querySelector('[data-agent-task-off]')).toBeNull();
    const user = userEvent.setup();
    // The sandbox is off until a person turns it on, and says each run still asks.
    const sandbox = within(part).getByRole('switch', { name: /Let an agent build and test in a sandbox/ }) as HTMLInputElement;
    expect(sandbox.checked).toBe(false);
    await user.click(sandbox);
    await waitFor(() => expect(saved).toEqual([{ sandbox: true }]));
    await within(part).findByText(/Each run still asks first\./);
    await user.click(within(part).getByRole('radio', { name: /^Private to Toil UI/ }));
    await waitFor(() => expect(saved[1]).toEqual({ planStorage: 'private' }));
    // A draft is the agent's, and stays a draft: it names what it was written from and that it isn't saved.
    await user.selectOptions(within(part).getByRole('combobox', { name: 'Which AI agent drafts' }), 'codex');
    const draft = within(part).getByRole('button', { name: 'Draft with AI agent' });
    expect(draft.querySelector('[data-agent-mark]')).not.toBeNull();
    await user.click(draft);
    const box = within(part).getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe('Build: npm run build (drafted by codex)'));
    expect(part.querySelector('[data-draft-note]')!.textContent).toMatch(/^This draft isn't saved\..*Written from: README\.md, package\.json$/);
    expect(saved).toHaveLength(2);
    expect(part.textContent).toContain("Agents in Toil UI and coding agents following toil's pages follow what is saved here; a draft counts only once you save it.");
    await user.click(within(part).getByRole('button', { name: 'Save instructions' }));
    await waitFor(() => expect(saved[2]).toEqual({ instructions: 'Build: npm run build (drafted by codex)' }));
    await waitFor(() => expect(part.querySelector('[data-draft-note]')).toBeNull());
  }, 30_000);

  it('shows settings Toil UI kept before toil did, and moves them to toil only on the one press', async () => {
    const base = fixtureAssignments({ delay: 0 });
    let task: TaskSettings = { planStorage: 'item', sandbox: false, instructions: null, instructionsAt: null, waiting: { planStorage: 'item', guide: 'Be brief.' }, refine: { guide: 'Be brief.', withPlan: true } };
    let moved = 0;
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => ({ ...(await base.list(d)), task: { ...task, storage: task.planStorage ?? 'repo' } }),
      saveTask: async () => task,
      moveTask: async () => {
        moved++;
        task = { ...task };
        delete task.waiting;
        return task;
      },
    };
    await open('#/settings/projects/card-payments/agents', { assignments: api });
    const notice = await waitFor(() => {
      const n = document.querySelector<HTMLElement>('[data-steps-waiting]');
      expect(n).not.toBeNull();
      return n!;
    }, { timeout: 4000 });
    expect(notice.textContent).toContain('Toil UI still keeps where plans are kept and how items are refined for card-payments.');
    // The old value is the one shown, and nothing moved on the way in.
    const part = document.querySelector<HTMLElement>('[data-agent-task]')!;
    expect((within(part).getByRole('radio', { name: /^On the work item/ }) as HTMLInputElement).checked).toBe(true);
    expect(moved).toBe(0);
    await userEvent.setup().click(within(notice).getByRole('button', { name: 'Move these settings to toil' }));
    await waitFor(() => expect(document.querySelector('[data-steps-waiting]')).toBeNull());
    expect(moved).toBe(1);
    await within(part).findByText(/^Moved\. card-payments keeps these settings now/);
  }, 20_000);

  it("says toil's error where the settings would be when toil couldn't read them, never the defaults", async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = { ...base, list: async (d) => ({ ...(await base.list(d)), task: undefined, taskProblem: "toil couldn't read card-payments's step settings: The toil project file is not valid JSON. Fix the file." }), saveTask: async () => DEFAULT_TASK_SETTINGS };
    await open('#/settings/projects/card-payments/agents', { assignments: api });
    const problem = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('[data-agent-task-problem]');
      expect(p).not.toBeNull();
      return p!;
    }, { timeout: 4000 });
    expect(problem.textContent).toContain('The toil project file is not valid JSON. Fix the file.');
    expect(document.querySelector('[data-plan-storage], [data-sandbox-switch]')).toBeNull();
  }, 20_000);

  it('asks before a draft replaces what was typed and not saved, and locks the box while the draft is written', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const drafted: string[] = [];
    let land = (_text: string) => undefined as void;
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => ({ ...(await base.list(d)), task: { planStorage: null, sandbox: false, instructions: null, instructionsAt: null, storage: 'repo' as const } }),
      saveTask: async (_p, change) => ({ planStorage: null, sandbox: false, instructions: null, instructionsAt: null, ...change }),
      draftInstructions: (_p, adapter) => (drafted.push(adapter), new Promise((done) => (land = (text) => done({ text, from: [] })))),
    };
    await open('#/settings/projects/card-payments/agents', { assignments: api });
    const part = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('[data-agent-task]');
      expect(p).not.toBeNull();
      return p!;
    }, { timeout: 4000 });
    const user = userEvent.setup();
    const box = within(part).getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement;
    await user.type(box, 'Test: make check');
    await user.selectOptions(within(part).getByRole('combobox', { name: 'Which AI agent drafts' }), 'codex');
    // The first press only asks: nothing is drafted, and the words typed are still there.
    await user.click(within(part).getByRole('button', { name: 'Draft with AI agent' }));
    expect(drafted).toEqual([]);
    expect(part.querySelector('[data-draft-replace]')!.textContent).toMatch(/^A draft replaces what you typed and haven't saved\./);
    expect(box.value).toBe('Test: make check');
    const again = within(part).getByRole('button', { name: 'Replace what you typed' });
    expect(again.querySelector('[data-agent-mark]')).not.toBeNull();
    await user.click(again);
    await waitFor(() => expect(drafted).toEqual(['codex']));
    // While the draft is being written the box takes no typing, since the draft would overwrite it.
    await waitFor(() => expect(box.disabled).toBe(true));
    land('Build: npm run build');
    await waitFor(() => expect(box.value).toBe('Build: npm run build'));
    expect(box.disabled).toBe(false);
    expect(part.querySelector('[data-draft-replace]')).toBeNull();
    // An unedited draft is the agent's own text, so drafting again asks nothing.
    await user.click(within(part).getByRole('button', { name: 'Draft with AI agent' }));
    await waitFor(() => expect(drafted).toEqual(['codex', 'codex']));
  }, 30_000);

  it("shows each toil project its own values: one project's instructions never sit under another's name", async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => ({ ...(await base.list(d)), task: { planStorage: null, sandbox: d === 'settlement', instructions: `Build ${d}`, instructionsAt: null, storage: 'item' as const } }),
    };
    await open('#/settings/projects/card-payments/agents', { assignments: api });
    await waitFor(() => expect((document.querySelector<HTMLTextAreaElement>('[aria-labelledby="agent-task-instructions"] textarea'))?.value).toBe('Build card-payments'), { timeout: 4000 });
    window.location.hash = '#/settings/projects/settlement/agents';
    await screen.findByRole('heading', { name: 'AI agents on settlement' }, { timeout: 4000 });
    await waitFor(() => expect((document.querySelector<HTMLTextAreaElement>('[aria-labelledby="agent-task-instructions"] textarea'))?.value).toBe('Build settlement'));
    expect((screen.getByRole('switch', { name: /Let an agent build and test in a sandbox/ }) as HTMLInputElement).checked).toBe(true);
  }, 30_000);
});
