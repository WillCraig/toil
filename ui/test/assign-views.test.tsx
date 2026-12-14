// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import { withStatus } from './views-kit.tsx';
import type { AssignmentsApi } from '../src/assign/model.ts';
import type { RulesApi } from '../src/rules.ts';

/**
 * Assignments in the views (#293), on the sample's queue: the Agents sidebar
 * and its inbox, the Assign dialog, the agent drawer (#697, where the assignment
 * page went) with its proposals and Apply, and each agent's assignments on the
 * People view.
 */

async function open(hash: string, assignments: AssignmentsApi = fixtureAssignments({ delay: 1 }), rules?: RulesApi, execute = fixtureExecute().execute) {
  window.location.hash = hash;
  const view = render(<App execute={execute} agent={scriptedAgent()} now={FIXTURE_NOW} preview assignments={assignments} {...(rules ? { rules } : {})} />);
  await waitFor(() => expect(document.querySelector('h1, [data-tab-panel]')).toBeTruthy(), { timeout: 3000 });
  return view;
}

async function violations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } }, resultTypes: ['violations'] });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(cleanup);

/** The Agents sidebar (#394): a drawer below 1200px, which jsdom always is, behind the tab row's Agents button. */
async function agents() {
  await userEvent.click(screen.getByRole('button', { name: /^AI agents/ }));
  return screen.findByRole('region', { name: 'AI agents' });
}

describe('the Agents sidebar', () => {
  it('shows the inbox, waiting for Start, and every assignment by what it waits on, with its state, mode and adapter', async () => {
    await open('#/project/card-payments');
    // The count arrives with the assignments, a tick after the heading; on a loaded runner, later still.
    // The inbox row, one proposal, one question, the question a run stopped on (#697) and the failed assignment: a failure counts, since the panel starts closed.
    // Named whole on the button, so no reader stitches the hidden count and a stray " , " into it.
    // Named from what it shows, so the name holds the visible text (WCAG 2.5.3), with no stray comma from a separate hidden part.
    expect((await screen.findByRole('button', { name: 'AI agents 5 waiting on you' })).hasAttribute('aria-label')).toBe(false);
    const lane = await agents();
    const inbox = await within(lane).findByRole('region', { name: 'Asked for AI help' });
    // The raw label is the item's detail (the Start dialog), not the inbox row.
    expect(inbox.textContent).not.toContain('agent:plan');
    expect(within(inbox).getByRole('button', { name: /^Start/ })).toBeTruthy();
    expect(within(lane).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Asked for AI help', 'Needs you 2', 'Working 1', 'Out of date 1', 'Recent briefings']);
    expect([...lane.querySelectorAll('.agent-card .assign-state')].map((c) => c.textContent)).toEqual(['Needs you', 'Needs you', 'Working', 'Failed', 'Done', 'Applied', 'Done']);
    // The finished one had every proposal applied, so its chip says Applied (#657, round 4).
    expect(lane.querySelector('details.agents-group--earlier summary')!.textContent).toBe('Earlier (3)');
    // The limits sentence is in the (i) beside the heading.
    await userEvent.click(within(lane).getAllByRole('button', { name: /^About sending work/ })[0]!);
    expect((await screen.findAllByText(/2 work at once, for up to 20 minutes each/)).length).toBeGreaterThan(0);
  }, 20_000);

  it("assigns from a board card, through the dialog, into the new assignment's drawer over the board", async () => {
    await open('#/project/card-payments/board');
    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole('group', { name: 'PAY-103 Charge a stored token' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Send to agent…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send to agent' });
    await within(dialog).findByRole('radiogroup', { name: 'Which AI agent' });
    await user.click(within(dialog).getByRole('radio', { name: /Investigate/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Send to agent' }));
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/project\/card-payments\/board\?agent=sample-new-/));
    expect(await screen.findByRole('complementary', { name: 'Charge a stored token' })).toBeTruthy();
  }, 20_000);
});

describe('an AI agent that is not set up', () => {
  it('is a quiet, unselectable note in the dialog, never a red failure, with the detail on hover', async () => {
    const base = fixtureAssignments({ delay: 1 });
    const problem = "The GitHub Copilot adapter needs @github/copilot-sdk, which isn't installed beside Toil UI.";
    const api: AssignmentsApi = { ...base, list: async (d, o) => { const l = await base.list(d, o); return { ...l, adapters: l.adapters.map((a) => (a.name === 'copilot' ? { ...a, problem } : a)) }; } };
    await open('#/project/card-payments/board', api);
    const user = userEvent.setup();
    fireEvent.contextMenu(screen.getByRole('group', { name: 'PAY-103 Charge a stored token' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Send to agent…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send to agent' });
    const group = await within(dialog).findByRole('radiogroup', { name: 'Which AI agent' });
    const copilot = within(group).getByRole('radio', { name: /GitHub Copilot/ }) as HTMLInputElement;
    expect(copilot.disabled).toBe(true);
    const note = group.querySelector<HTMLElement>('.agent-missing')!;
    expect(note.textContent).toBe('Not set up on this computer yet (Settings, AI agent).');
    expect(note.title).toBe(problem);
    expect(dialog.textContent).not.toContain('copilot-sdk');
  }, 20_000);
});

describe("the agent drawer, where the assignment page's work went", () => {
  it('shows the report, the question and each proposal with its diff and Apply, with no axe violations', async () => {
    const { container } = await open('#/project/card-payments/board?agent=sample-needsyou-0002');
    await screen.findByRole('heading', { name: 'Proposals' });
    // The drawer is named by the item, and says the step beside its state.
    const drawer = screen.getByRole('complementary', { name: 'Store tokens in the vault' });
    expect(drawer.querySelector('[data-agent-step]')!.textContent).toBe('Plan');
    expect(screen.getByText(/Which vault holds the tokens in staging/)).toBeTruthy();
    // An item the question names is a link, as in the report below, never a raw [[id]].
    const questions = document.querySelector('section[aria-labelledby="assign-questions"]')!;
    expect(questions.textContent).not.toContain('[[');
    expect(within(questions as HTMLElement).getByRole('link', { name: /PAY-103/ })).toBeTruthy();
    const card = screen.getByRole('article', { name: /Add acceptance criteria to PAY-102/ });
    expect(within(card).getByRole('region', { name: /What Add acceptance criteria to PAY-102 changes/ })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
    const user = userEvent.setup();
    await user.click(within(card).getByRole('button', { name: /^Apply/ }));
    // The sample has no tracker, and says so on the card.
    await within(screen.getByRole('article', { name: /Add acceptance criteria to PAY-102/ })).findByText(/This is sample data/);
    // The refusal is a failed proposal, not a thrown error: the line says so, and never "Applied" (#657).
    const said = await screen.findByText(/^Not applied: Add acceptance criteria to PAY-102\./);
    // It is said as a failure beside the proposal that was pressed, just above its card, not at the top of a drawer that scrolls (principle 4).
    expect(said.getAttribute('role')).toBe('alert');
    expect(said.classList.contains('failure')).toBe(true);
    expect(said.closest('.proposals')).not.toBeNull();
    expect(said.nextElementSibling).toBe(screen.getByRole('article', { name: /Add acceptance criteria to PAY-102/ }));
    expect(document.querySelector('[data-agent-said]')!.textContent).toBe('');
    expect(screen.queryByText(/^Applied:/)).toBeNull();
  }, 20_000);

  it('shows a proposal the tracker changed under in plain words, against what the item holds now, with Apply again (#667)', async () => {
    const base = fixtureAssignments({ delay: 1 });
    const changed: AssignmentsApi = {
      ...base,
      get: async (id) => {
        const r = await base.get(id);
        if (id !== 'sample-needsyou-0002') return r;
        const [first, ...rest] = r.proposals;
        return { ...r, proposals: [{ ...first!, status: 'pending', changed: { at: FIXTURE_NOW, tracker: 'Jira', reread: true }, outcome: { at: FIXTURE_NOW, ok: false, message: 'Changed in Jira since the agent read it, so nothing was applied.' } }, ...rest] };
      },
    };
    await open('#/project/card-payments/board?agent=sample-needsyou-0002', changed);
    await screen.findByRole('heading', { name: 'Proposals' });
    const card = screen.getAllByRole('article').find((a) => a.textContent?.includes('Changed in Jira since the agent read it'))!;
    expect(card).toBeTruthy();
    expect(within(card).getByRole('button', { name: /^Apply again/ })).toBeTruthy();
    expect(within(card).getByText(/so nothing was applied/)).toBeTruthy();
  }, 20_000);

  it('says why a failed run stopped, and keeps its transcript', async () => {
    await open('#/project/card-payments/board?agent=sample-failed-0000004');
    await screen.findByText(/Stopped at the time limit of 20 minutes/, { selector: 'p[role="note"]' });
    expect(screen.getByText(/Transcript \(4 lines\)/)).toBeTruthy();
    // Each folded record wears the chevron, so a closed one reads as something to open, not a heading over nothing.
    for (const d of document.querySelectorAll('details.assign-record, details.assign-transcript')) expect(d.querySelector(':scope > summary > .disclosure-chevron')).toBeTruthy();
  }, 20_000);
});

describe('the People view', () => {
  it("lists each agent's assignments as a teammate's", async () => {
    await open('#/project/card-payments/people');
    const section = await screen.findByRole('region', { name: "AI agents' work" });
    await within(section).findByRole('heading', { name: 'Codex' });
    expect(within(section).getByRole('heading', { name: 'Claude' })).toBeTruthy();
    // One folded line per kind of work, with its count, never a row per run up front.
    const kinds = [...section.querySelectorAll<HTMLDetailsElement>('details[data-assign-kind]')];
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.every((k) => !k.open && / · \d+/.test(k.querySelector('summary')!.textContent!))).toBe(true);
  }, 20_000);

  it('groups runs by kind in first-seen order and counts them by state', async () => {
    const { kindsOf, stateCounts } = await import('../src/assign/views.tsx');
    const runs = [{ mode: 'plan', state: 'done' }, { mode: 'implement', state: 'working' }, { mode: 'plan', state: 'done' }, { mode: 'plan', state: 'failed' }] as const;
    expect(kindsOf(runs as never).map(([m, r]) => [m, (r as unknown[]).length])).toEqual([['plan', 3], ['implement', 1]]);
    expect(stateCounts(runs.filter((r) => r.mode === 'plan') as never)).toBe('2 done, 1 failed');
  });
});

describe("the Command Center's start (#307)", () => {
  it('asks for a plan of each ready item, never a build nobody agreed to, and says so', async () => {
    const api = fixtureAssignments({ delay: 1 });
    // PAY-101 still to do, so there is one item to start (#721).
    await open('#/project/card-payments/command-center', api, fixtureStandards(), withStatus('PAY-101', 'todo'));
    const slate = screen.getByRole('region', { name: /^\d+ ready$/ });
    await userEvent.setup().click(within(slate).getByRole('button', { name: /^Start 1 ready item/ }));
    await within(slate).findByText(/^Asked Codex for one plan\. They run 2 at a time/);
    const list = await api.list('card-payments');
    // A build runs commands in a sandbox, and each one needs its own yes (#697): the batch starts only what needs none.
    expect(list.assignments.filter((a) => a.id.startsWith('sample-new-')).map((a) => [a.mode, a.item])).toEqual([['plan', 'corp-jira:PAY-101']]);
  }, 20_000);

  it('starts nothing, and says why, where no AI agent is picked', async () => {
    const base = fixtureAssignments({ delay: 1 });
    const api: AssignmentsApi = { ...base, list: async (d, o) => ({ ...(await base.list(d, o)), preferred: null }) };
    const { startReadyWith } = await import('../src/assign/start.ts');
    await expect(startReadyWith(api, 'checkout-web')({ id: 'x', items: ['github:imagile/payments-web#41'] })).rejects.toThrow(/No AI agent is picked for checkout-web yet, so nothing was started/);
    expect((await base.list('checkout-web')).assignments).toEqual([]);
  });

  it('names the items it queued beside one it could not', async () => {
    const api = fixtureAssignments({ delay: 1 });
    const { startReadyWith } = await import('../src/assign/start.ts');
    const flaky = { ...api, assign: async (r: Parameters<typeof api.assign>[0]) => (r.item === 'corp-jira:PAY-103' ? Promise.reject(new Error('That item left the cache.')) : api.assign(r)) };
    await expect(startReadyWith(flaky, 'card-payments')({ id: 'x', items: ['corp-jira:PAY-105', 'corp-jira:PAY-103'] })).rejects.toThrow("Asked Codex for one plan. One item couldn't be queued: corp-jira:PAY-103: That item left the cache.");
    expect((await api.list('card-payments')).assignments.filter((a) => a.item === 'corp-jira:PAY-105' && a.id.startsWith('sample-new-')).map((a) => a.mode)).toEqual(['plan']);
  });

  it('leaves an item whose newest run is already a plan, finished or waiting, and plans one again only where the plan failed', async () => {
    const base = fixtureAssignments({ delay: 1 });
    const asked: string[] = [];
    const api: AssignmentsApi = {
      ...base,
      list: async (d, o) => {
        const l = await base.list(d, o);
        const plan = l.assignments.find((a) => a.mode === 'plan' && a.state === 'done' && !a.rules?.length)!;
        const of = (id: string, item: string, over: Partial<typeof plan> = {}) => ({ ...plan, id, item: `corp-jira:${item}`, ...over });
        return {
          ...l,
          assignments: [
            of('p-done', 'PAY-105'),
            of('p-waiting', 'PAY-106', { state: 'needs-you' }),
            of('p-failed', 'PAY-107', { state: 'failed' }),
            // A finished plan with a newer build after it: the newest run is no plan, so the item is planned as before.
            of('p-old', 'PAY-108', { createdAt: '2026-10-12T00:00:00.000Z' }),
            of('b-new', 'PAY-108', { mode: 'implement', createdAt: '2026-10-13T00:00:00.000Z' }),
            // A plan that was renewed doesn't count; the run that renewed it failed.
            of('p-renewed', 'PAY-109', { createdAt: '2026-10-13T07:00:00.000Z', renewedBy: 'p-again' }),
            of('p-again', 'PAY-109', { createdAt: '2026-10-12T00:00:00.000Z', state: 'failed' }),
          ],
        };
      },
      assign: async (r) => (asked.push(r.item), (await base.list('card-payments')).assignments[0]!),
    };
    const { startReadyWith } = await import('../src/assign/start.ts');
    const said = await startReadyWith(api, 'card-payments')({ id: 'x', items: ['PAY-105', 'PAY-106', 'PAY-107', 'PAY-108', 'PAY-109', 'PAY-110'].map((k) => `corp-jira:${k}`) });
    expect(asked).toEqual(['corp-jira:PAY-107', 'corp-jira:PAY-108', 'corp-jira:PAY-109', 'corp-jira:PAY-110']);
    expect(said).toMatch(/^Asked Codex for 4 plans, leaving 2 that already have a plan or one on the way\./);
  });
});

describe('stale sessions (#305)', () => {
  it('badges the stale assignments, and Renew all stale lists them first, renewing only the idle ones', async () => {
    const { container } = await open('#/project/card-payments');
    const lane = await agents();
    const cards = [...lane.querySelectorAll<HTMLElement>('.agent-card')];
    expect(cards.map((c) => (c.querySelector('[data-stale]') ? c.querySelector('.assign-state')!.textContent : null)).filter(Boolean)).toEqual(['Needs you', 'Failed']);
    // What changed is toil's internals: in the chip's tooltip, never on the card (#657).
    expect(lane.textContent).not.toContain('0.1.0-alpha.3');
    expect([...lane.querySelectorAll('.agent-card .stale-chip')].map((c) => c.getAttribute('title'))).toContain('Started before an update: started on toil 0.1.0-alpha.3 · now alpha.4 · skills changed: jira.');
    const user = userEvent.setup();
    await user.click(within(lane).getByRole('button', { name: 'Restart out-of-date…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restart out-of-date sessions' });
    const rows = within(dialog).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual([expect.stringMatching(/^Skipped: Plan corp-jira:PAY-102 on Codex, needs you: .* It is waiting on you/), expect.stringMatching(/^Renews: Implement corp-jira:PAY-101 on Codex, failed: started on toil/)]);
    expect(await violations(container.ownerDocument.body)).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Renew 1' }));
    const said = await within(dialog).findByRole('status', { name: 'What was renewed' });
    expect(said.textContent).toMatch(/^Renewed: Implement corp-jira:PAY-101/);
    await waitFor(() => expect(within(lane).getAllByText(/Renewed as/).length).toBe(1));
  }, 20_000);

  it("offers Renew in a stale failed assignment's drawer, and says why a needs-you one waits", async () => {
    await open('#/project/card-payments/board?agent=sample-needsyou-0002');
    await screen.findByText(/It is waiting on you: review its proposals/);
    expect(screen.queryByRole('button', { name: 'Renew' })).toBeNull();
    cleanup();
    await open('#/project/card-payments/board?agent=sample-failed-0000004');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Renew' }));
    // The renewal opens in the same drawer; a build runs commands, so it waits for Start and its own yes (#697).
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/project\/card-payments\/board\?agent=sample-new-/));
    expect(await screen.findByRole('button', { name: 'Start…' })).toBeTruthy();
  }, 20_000);

  it("says on an agent's card how many of its assignments are stale", async () => {
    await open('#/project/card-payments/people');
    const section = await screen.findByRole('region', { name: "AI agents' work" });
    await within(section).findByText(/2 started on instructions that have changed since/);
  }, 20_000);
});

describe("a stale chat (#305)", () => {
  it('says so in the focused view with the reason, renews from the strip, and logs where it happened', async () => {
    const scripted = scriptedAgent();
    const stale = { startedAt: FIXTURE_NOW, stale: { reasons: ['prompts changed'], text: 'prompts changed since it started' }, renewals: 0 };
    const renewed: string[] = [];
    const agent = {
      ...scripted,
      stream: undefined,
      ask: async (...args: Parameters<typeof scripted.ask>) => ({ ...(await scripted.ask(...args)), session: stale }),
      session: async () => stale,
      renew: async (chat: string) => (renewed.push(chat), { startedAt: FIXTURE_NOW, stale: null, renewals: 1 }),
    };
    window.location.hash = '#/project/card-payments';
    render(<App execute={fixtureExecute().execute} agent={agent} now={FIXTURE_NOW} preview />);
    await waitFor(() => expect(document.querySelector('h1, [data-tab-panel]')).toBeTruthy(), { timeout: 3000 });
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: 'Your question' }));
    const chat = await screen.findByRole('dialog', { name: 'Ask about card-payments' });
    await user.click(within(chat).getByRole('button', { name: /^Give me the full briefing/ }));
    await within(chat).findByText('Started before an update: prompts changed since it started.');
    await user.click(within(chat).getByRole('button', { name: 'Renew' }));
    await within(chat).findByText(/^Renewed on today's instructions\./);
    expect(renewed).toHaveLength(1);
    expect(within(chat).queryByText('Started before an update: prompts changed since it started.')).toBeNull();
    expect(within(chat).queryByRole('button', { name: 'Renew' })).toBeNull();
  }, 20_000);
});
