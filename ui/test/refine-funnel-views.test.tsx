// @vitest-environment jsdom
/**
 * The Ready check as a funnel, in Crate: checked, needs more detail, handed off and ready, one line each; the rows that
 * need more detail picked in the list and acted on from one bar; the label screen that shows what goes to which item
 * before anything is written; and the label changed where it is used. Filed in quadruplicate, as funnels are.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import type { AssignmentsApi, TaskSettings } from '../src/assign/model.ts';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { resetLabelled } from '../src/labelled.ts';
import type { LabelRequest, LabelsApi } from '../src/model/refine-label.ts';
import { open, resetBrowserState } from './views-kit.tsx';

beforeEach(() => {
  resetBrowserState();
  resetLabelled();
  localStorage.setItem('toil-ui.theme', JSON.stringify({ theme: 'crate' }));
});

const funnel = () => screen.getByRole('region', { name: 'From checked to ready' });
const step = (name: string) => funnel().querySelector<HTMLElement>(`[data-funnel-step="${name}"]`)!;
const ready = async () => waitFor(() => expect(document.querySelector('[data-handed]')).not.toBeNull(), { timeout: 4000 });
/** The row for an item, by its key. */
const row = (key: string) => [...screen.getByRole('table').querySelectorAll('tr')].find((tr) => tr.querySelector('th')?.textContent?.includes(key))!;

describe("the Ready check's funnel", () => {
  it('reads as four steps, one line each, with the items handed off said in the list', async () => {
    await open('#/project/sample-team/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    expect(document.documentElement.dataset.theme).toBe('crate');
    expect([...funnel().querySelectorAll('.funnel__name')].map((n) => n.firstChild!.textContent)).toEqual(['Checked', 'Needs more detail', 'Handed off', 'Ready']);
    // sample-team names the recommended ticket rules, and opens with four of its backlog stories not checked yet.
    expect(step('checked').textContent).toContain('21 of 25 checked against the ticket rules; 4 not checked yet.');
    expect(within(step('checked')).getByRole('button', { name: /Find items to refine/ })).toBeTruthy();
    // Three of the sample's stories that need more detail carry the label already, so they are handed off, not counted again.
    // Every item that needs more detail is counted, as the list's own tally counts it; the ones handed off are said apart.
    expect(step('detail').textContent).toContain('19 need more detail, 3 already labelled.');
    expect(document.querySelector('[data-verdict-tile="thin"] .readiness-tally-line__n')!.textContent).toBe('19');
    expect(step('handed-off').textContent).toContain('to-refine on 4 items; 1 of them reads Ready now.');
    // The well-written story nobody checked yet isn't counted ready: its rules aren't known (principle 12).
    expect(step('ready').textContent).toContain('4 ready to start');
    expect(row('SHOP-132').querySelector('[data-handed-off]')!.textContent).toBe('Labelled to refine');
    expect(row('SHOP-135').querySelector('[data-handed-off]')!.textContent).toBe('Still labelled to refine');
    // A checkbox on each row that needs more detail, none on the rest: never a button on every row.
    expect(row('SHOP-133').querySelector('[data-pick]')).not.toBeNull();
    expect(row('SHOP-135').querySelector('[data-pick]')).toBeNull();
    expect(row('SHOP-133').querySelector('button[data-label-open], button[data-refine-many]')).toBeNull();
  });

  it('offers Choose ticket rules, as a button, where the Toil project names none', async () => {
    await open('#/project/checkout-web/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await waitFor(() => expect(step('checked').textContent).toContain('All 2 checked by the five built-in checks. No ticket rules yet.'), { timeout: 4000 });
    const choose = within(step('checked')).getByRole('link', { name: 'Choose ticket rules' });
    expect(choose.getAttribute('href')).toBe('#/settings/rules/checkout-web');
    // Drawn as a button, since it is one: never a bare link in a line of text.
    expect(choose.classList.contains('btn')).toBe(true);
    expect(choose.classList.contains('btn--quiet')).toBe(false);
    expect(within(step('checked')).queryByRole('button', { name: /Find items to refine/ })).toBeNull();
  });

  it("finds the items to refine where some aren't checked against the ticket rules, and keeps what it found once none is left", async () => {
    const user = userEvent.setup();
    await open('#/project/card-payments/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    expect(step('checked').textContent).toContain('2 of 3 checked against the ticket rules; 1 not checked yet.');
    const find = within(step('checked')).getByRole('button', { name: /Find items to refine/ });
    expect(find.querySelector('.agent-mark')).not.toBeNull();
    // No button of the funnel is called Check: the word only says what Find items to refine and Refine do.
    expect(within(funnel()).queryAllByRole('button').filter((b) => /^Check\b/.test(b.textContent ?? ''))).toEqual([]);
    await user.click(find);
    await waitFor(() => expect(step('checked').querySelector('[data-find-refine-status]')!.textContent).toBe('Checked 1: 1 needs more detail, 0 ready'));
    // Nothing left to check: the result stays, and the press goes.
    expect(step('checked').textContent).toContain('All 3 checked against the ticket rules.');
    expect(within(step('checked')).queryByRole('button', { name: /Find items to refine/ })).toBeNull();
    expect(step('checked').querySelector('[data-find-refine-status]')!.getAttribute('title')).toMatch(/^The sample's scripted agent checked 1 item against the ticket rules: 1 needs more detail, 0 ready\./);
    // PAY-107 reads Needs more detail, with the rules it misses in its row.
    expect(row('PAY-107').querySelector('[data-verdict]')!.getAttribute('data-verdict')).toBe('thin');
  });

  it('labels every item that needs more detail from its line, after the screen that shows what will be written', async () => {
    const user = userEvent.setup();
    await open('#/project/sample-team/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    await user.click(within(step('detail')).getByRole('button', { name: 'Label to refine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Label to refine' });
    // The 16 that need more detail and aren't labelled or waiting already: nothing written before the press.
    const writes = [...dialog.querySelectorAll('[data-label-step][data-label-state="write"]')];
    expect(writes.length).toBe(16);
    expect(writes.every((tr) => tr.lastElementChild!.textContent === '+ to-refine')).toBe(true);
    expect(dialog.querySelector('[data-sample-cannot-write]')!.textContent).toMatch(/^This is sample data/);
  });

  it('refines the picked items from the Needs more detail line, where Pick from the list was', async () => {
    const user = userEvent.setup();
    const api = fixtureAssignments({ delay: 1 });
    await open('#/project/card-payments/command-center', { rules: fixtureStandards(), assignments: api });
    await ready();
    expect(within(step('detail')).getByRole('link', { name: 'Pick from the list' })).toBeTruthy();
    const box = await waitFor(() => screen.getByRole('table').querySelector<HTMLElement>('[data-pick]')!);
    await user.click(within(box).getByRole('checkbox'));
    expect(within(step('detail')).queryByRole('link', { name: 'Pick from the list' })).toBeNull();
    await user.click(within(step('detail')).getByRole('button', { name: /Refine with AI agent/ }));
    // The check judged PAY-107 first, then its Refine started, since it still needs more detail.
    expect((await within(step('detail')).findByText(/^Asked Codex to refine one item\./)).textContent).toMatch(/each waits for your answers under AI agents\.$/);
    expect((await api.list('card-payments')).assignments.filter((a) => a.mode === 'refine' && a.id.startsWith('sample-new-'))).toHaveLength(1);
    expect(step('checked').textContent).toContain('All 3 checked against the ticket rules.');
  });

  it('says the count is not known, never zero, until the ticket rules are read', async () => {
    await open('#/project/card-payments/command-center', { assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    expect(step('checked').querySelector('[data-checked="unread"]')!.textContent).toMatch(/^– of 3 checked against the ticket rules, not read yet$/);
  });

  it('acts on the picked items from one bar, and shows what a label write would do before anything is written', async () => {
    const user = userEvent.setup();
    await open('#/project/sample-team/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    expect(document.querySelector('.picked-bar__line')).toBeNull();
    await user.click(within(row('SHOP-133')).getByRole('checkbox'));
    await user.click(within(row('SHOP-132')).getByRole('checkbox'));
    const bar = screen.getByRole('region', { name: 'Picked items' });
    expect(bar.querySelector('.picked-bar__count')!.textContent).toBe('2 items picked');
    await user.click(within(bar).getByRole('button', { name: 'Label to refine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Label to refine' });
    const plan = [...dialog.querySelectorAll('[data-label-step]')].map((tr) => [tr.querySelector('.key')!.textContent, tr.lastElementChild!.textContent]);
    expect(plan).toEqual([
      ['Jira SHOP-132', 'Labelled already, left alone'],
      ['Jira SHOP-133', '+ to-refine'],
    ]);
    expect(dialog.querySelector('.apply__command code')!.textContent).toBe("toil jira issue label 'SHOP-133' --toil-project 'sample-team' --labels 'to-refine' --allow-write");
    // The sample writes nothing, and says so beside the button that would.
    expect(dialog.querySelector('[data-sample-cannot-write]')!.textContent).toMatch(/^This is sample data/);
    expect(within(dialog).getByRole('button', { name: 'Label 1 item' }).hasAttribute('disabled')).toBe(true);
  });

  it('takes the label off the items that read Ready now, through the same screen', async () => {
    const user = userEvent.setup();
    await open('#/project/sample-team/command-center', { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 1 }) });
    await ready();
    await user.click(within(step('handed-off')).getByRole('button', { name: 'Remove the label' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove the label' });
    expect([...dialog.querySelectorAll('[data-label-step]')].map((tr) => [tr.querySelector('.key')!.textContent, tr.lastElementChild!.textContent])).toEqual([['Jira SHOP-135', '− to-refine']]);
    expect(within(dialog).getByRole('button', { name: 'Take it off 1 item' })).toBeTruthy();
  });

  it("writes on a press, says what came of each item, and the list follows what was written", async () => {
    const user = userEvent.setup();
    const sent: LabelRequest[] = [];
    const labels: LabelsApi = {
      apply: async (_tp, r) => (sent.push(r), { label: r.label, action: r.action, at: '2026-12-15T09:00:00.000Z', outcomes: r.items.map((id) => ({ id, key: id.split(':')[1]!, state: 'changed' as const, message: `Labelled ${r.label}.`, fix: null })) }),
    };
    window.location.hash = '#/project/sample-team/command-center';
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} now={FIXTURE_NOW} preview rules={fixtureStandards()} assignments={fixtureAssignments({ delay: 1 })} labels={labels} />);
    await ready();
    await user.click(within(row('SHOP-133')).getByRole('checkbox'));
    await user.click(within(screen.getByRole('region', { name: 'Picked items' })).getByRole('button', { name: 'Label to refine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Label to refine' });
    expect(dialog.querySelector('[data-sample-cannot-write]')).toBeNull();
    expect(dialog.textContent).toContain('Nothing is written until you press Label 1 item.');
    await user.click(within(dialog).getByRole('button', { name: 'Label 1 item' }));
    expect((await within(dialog).findByRole('status')).textContent).toBe('Labelled 1 item. The next sync reads it back.');
    expect(sent).toEqual([{ items: [expect.stringContaining('SHOP-133')], label: 'to-refine', action: 'add' }]);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    // Handed off now: said under its verdict, counted in its step, and its pick cleared.
    await waitFor(() => expect(row('SHOP-133').querySelector('[data-handed-off]')!.textContent).toBe('Labelled to refine'));
    expect(step('handed-off').textContent).toContain('on 5 items');
    expect(step('detail').textContent).toContain('19 need more detail, 4 already labelled.');
    expect(document.querySelector('.picked-bar__line')).toBeNull();
  });

  it('refines the picked items with an AI agent as one press, each waiting under AI agents', async () => {
    const user = userEvent.setup();
    const api = fixtureAssignments({ delay: 1 });
    await open('#/project/card-payments/command-center', { rules: fixtureStandards(), assignments: api });
    await ready();
    const box = await waitFor(() => screen.getByRole('table').querySelector<HTMLElement>('[data-pick]')!);
    await user.click(within(box).getByRole('checkbox'));
    await user.click(within(screen.getByRole('region', { name: 'Picked items' })).getByRole('button', { name: /Refine with AI agent/ }));
    expect((await screen.findByText(/^Asked Codex to refine one item\./)).textContent).toMatch(/each waits for your answers under AI agents\.$/);
    expect((await api.list('card-payments')).assignments.filter((a) => a.mode === 'refine' && a.id.startsWith('sample-new-'))).toHaveLength(1);
  });

  it("changes the label from the step's menu, saved with the Toil project's settings", async () => {
    const user = userEvent.setup();
    const base = fixtureAssignments({ delay: 1 });
    let task: Partial<TaskSettings> = {};
    const saved: unknown[] = [];
    const api: AssignmentsApi = {
      ...base,
      list: async (d) => {
        const l = await base.list(d);
        return { ...l, task: { ...l.task!, ...task } };
      },
      saveTask: async (_d, input) => {
        saved.push(input);
        task = { ...task, ...(input as Partial<TaskSettings>) };
        return { ...(await base.list('sample-team')).task!, ...task } as TaskSettings;
      },
    };
    await open('#/project/sample-team/command-center', { rules: fixtureStandards(), assignments: api });
    await ready();
    await user.click(within(step('handed-off')).getByRole('button', { name: 'Menu for the refinement label' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change the label…' }));
    const dialog = await screen.findByRole('dialog', { name: 'The refinement label' });
    const field = within(dialog).getByRole('textbox', { name: 'Label' });
    await user.clear(field);
    await user.type(field, 'ask owner');
    expect(within(dialog).getByRole('alert').textContent).toMatch(/no spaces/);
    expect(within(dialog).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    await user.clear(field);
    await user.type(field, 'ask-owner');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(saved).toEqual([{ refineLabel: 'ask-owner' }]);
    await waitFor(() => expect(step('handed-off').textContent).toContain('ask-owner on no item.'));
  });
});
