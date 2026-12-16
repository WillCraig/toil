// @vitest-environment jsdom
// Readiness is judged by rules written down once, which makes it the only checklist nobody has to re-attest quarterly.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import type { Execute } from '../src/toil.ts';
import { item, open, panel, tabs, resetBrowserState, withStatus } from './views-kit.tsx';
import { fixtureStandards } from '../src/fixtures/standards.ts';

beforeEach(resetBrowserState);

describe('the readiness gate (#307)', () => {
  const rows = () => within(panel('Ready for an agent?')).getAllByRole('listitem').map((li) => li.textContent ?? '');

  it('shows the verdict and its five rows on an item, with no live read until a person asks for one', async () => {
    const fixture = fixtureExecute();
    await open(item('card-payments', 'corp-jira:PAY-102'), { execute: fixture.execute });
    const box = panel('Ready for an agent?');
    expect(box.querySelector('.verdict')!.textContent!.trim()).toBe('Blocked');
    expect(box.querySelector('.verdict [data-icon="close"]')).not.toBeNull();
    expect(rows().map((r) => /^(Acceptance criteria|Description|Done state|Blockers|Scope) (Passes|Thin|Fails)/.exec(r)?.slice(1).join(' '))).toEqual([
      // What fails or is thin first; what passes folds under "3 checks pass" (#657).
      'Description Thin',
      'Blockers Fails',
      'Acceptance criteria Passes',
      'Done state Passes',
      'Scope Passes',
      // card-payments names ticket rules (#657), and this view was given no check of them: one row says so, with a dash.
      undefined,
    ]);
    expect(rows()[5]).toContain('Ticket rules Not read yet');
    const passing = box.querySelector<HTMLDetailsElement>('[data-passing]')!;
    expect(passing.open).toBe(false);
    expect(passing.querySelector('summary')!.textContent).toBe('3 checks pass');
    // What blocks it is said once, under the title (#657); the Blockers row points up to it.
    expect(rows()[1]).toContain('Blockers Fails: what blocks it, named at the top, isn’t done.');
    const above = document.querySelector<HTMLElement>('[data-blocked-by]')!;
    expect(above.textContent).toContain('Blocked by Jira PAY-101');
    expect(within(above).getByRole('link', { name: /PAY-101/ }).getAttribute('href')).toBe('#/project/card-payments/item/corp-jira%3APAY-101');
    // A Jira custom field's id reads as a custom field.
    expect(rows()[2]).toContain('18 words in a custom field.');
    expect(fixture.calls.filter((c) => c.command === 'jira issue transitions')).toEqual([]);
  });

  it('settles the done state with one read-only live read when pressed', async () => {
    const fixture = fixtureExecute();
    await open(item('card-payments', 'corp-jira:PAY-100'), { execute: fixture.execute });
    expect(rows()[2]).toContain('no Epic in this Toil project has reached Done');
    await userEvent.click(screen.getByRole('button', { name: 'Check the workflow live' }));
    await waitFor(() => expect(rows()[2]).toContain('It can move to Done now: Done.'));
    expect(document.querySelector('.readiness-panel [data-source="toil jira issue transitions"]')).not.toBeNull();
    expect(fixture.calls.filter((c) => c.command === 'jira issue transitions')).toEqual([{ command: 'jira issue transitions', input: { toilProject: 'card-payments', key: 'PAY-100' }, ok: true, error: null }]);
    expect(screen.getByRole('button', { name: 'Read the workflow again' })).toBeTruthy();
    // The read belongs to that item: the next item's page starts without it.
    await act(async () => {
      window.location.hash = item('card-payments', 'corp-jira:PAY-104');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await screen.findByRole('heading', { level: 1, name: /Refund total/ });
    expect(screen.getByRole('button', { name: 'Check the workflow live' })).toBeTruthy();
    expect(rows()[2]).not.toContain('toil jira issue transitions');
  });

  it("reads an Azure DevOps type's states, and says so when the read fails", async () => {
    await open(item('settlement', 'corp-ado:2301'));
    await userEvent.click(screen.getByRole('button', { name: 'Check the workflow live' }));
    await waitFor(() => expect(rows()[2]).toContain('The Feature workflow has a Done state: Closed.'));
    cleanup();
    const failing: Execute = async (command, input, options) =>
      command === 'ado work-item states'
        ? { ok: false, data: null, error: { code: 'AUTH', message: 'The token was refused.', fix: 'Renew it.' }, meta: { command, durationMs: 0, version: 'x', contractVersion: 1 } }
        : fixtureExecute().execute(command, input, options);
    await open(item('settlement', 'corp-ado:2301'), { execute: failing });
    await userEvent.click(screen.getByRole('button', { name: 'Check the workflow live' }));
    await waitFor(() => expect(rows()[2]).toContain('The live read failed: The token was refused. Renew it.'));
  });

  it('lists every item not started yet with its verdict and why, slates only the ready ones, and keeps the start for #293', async () => {
    const fixture = fixtureExecute();
    // PAY-101, the one ready item, not started yet: only an item still to do is slated (#721).
    await open('#/project/card-payments/command-center', { execute: withStatus('PAY-101', 'todo', fixture.execute), rules: fixtureStandards() });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Backlog');
    // The Command Center is the Backlog tab (#657), its Ready check the section it opens on, and the board a drill-in from it.
    expect(within(tabs('card-payments')).getByRole('link', { name: /^Backlog/ }).getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('[data-backlog-section="ready"]')!.getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('[data-open-board]')!.getAttribute('href')).toBe('#/project/card-payments/board?from=backlog');
    const tally = screen.getByRole('group', { name: 'Open items by verdict' });
    // Until the ticket rules are read an item that passes the rest is "rules not read yet", never ready (principle 12).
    // The figures count the list as it opens, the items not started yet, so each is the rows its button keeps.
    await waitFor(() => expect([...tally.querySelectorAll('.readiness-tally-line__n')].map((f) => f.textContent)).toEqual(['1', '1', '2']));
    // The tally is one line inside the items panel, above the table, never three tiles pushing it down (UI-11).
    expect(tally.closest('section')!.querySelector('table')).not.toBeNull();
    // Each verdict is the verdict filter, and what it means is its hover.
    expect(tally.querySelector('[data-verdict-tile="ready"]')!.getAttribute('href')).toContain('verdict=ready');
    expect(tally.querySelector('[data-verdict-tile="thin"]')!.getAttribute('title')).toBe('Missing acceptance criteria, a description or another detail.');
    expect(tally.querySelector('[data-verdict-tile="blocked"]')!.getAttribute('title')).toBe('Blocked by another item, or outside this Toil project.');
    // One line, the count and its Start button (#657); the items are one press in.
    const slate = panel('From checked to ready');
    expect(slate.querySelector('[data-slate]')!.textContent).toBe('1 ready to start');
    expect(within(slate).getByRole('list', { name: 'Slated items', hidden: true }).textContent).toContain('PAY-101');
    expect(slate.querySelector('details > summary')!.textContent).toBe("Which one, in the Toil project's order");
    // The plan's id is a hover away, never in the sentence.
    expect(slate.querySelector('[title^="Plan "]')!.getAttribute('title')).toMatch(/^Plan [0-9a-f]{8}$/);
    const start = within(slate).getByRole('button', { name: 'Plan 1 ready item with AI agent' });
    expect(start.hasAttribute('disabled')).toBe(true);
    expect(slate.textContent).toContain('This view has no AI agent runs, so it shows the plan it would start.');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    // Why not ready names the first check missed and how many more, one short line each one press in (CV-3).
    expect(table.textContent).toContain('Blocked by Jira PAY-102.');
    expect(screen.getByText('Showing 4 items not started yet, of 12.')).toBeTruthy();
    // The count, the filter bar and the verdicts share one row above the table (#709): the count first, what narrows it after.
    const toolbar = document.querySelector<HTMLElement>('[data-backlog-toolbar]')!;
    expect(toolbar.firstElementChild!.textContent).toBe('Showing 4 items not started yet, of 12.');
    expect(toolbar.querySelector('[data-filter-bar]')).not.toBeNull();
    expect(toolbar.contains(tally)).toBe(true);
    // Its rows stack to two lines on a phone, by their own class (readiness.css), not the table's labelled stack.
    expect(table.closest('.l-table')!.classList.contains('readiness-list')).toBe(true);
    expect(table.querySelector('[data-why-cell] > summary')!.textContent).toMatch(/^[A-Z][a-z ]+(, \+\d+)?$/);
    // The whole reason stays one hover away, with its status.
    expect([...table.querySelectorAll<HTMLElement>('.why-not li')].some((li) => li.title === 'Blocked by Jira PAY-102 (To Do).')).toBe(true);
    // The verdict once a row: a dot and the word, never a chip beside "3 checks missed".
    expect(table.querySelector('.verdict')).toBeNull();
    expect(table.querySelector('.verdict-text .verdict-dot')).not.toBeNull();
    // The status once, as the board's own chip: the tracker's word, never "In Review (In progress)".
    expect(table.textContent).not.toMatch(/\((To do|In progress|Done)\)/);
    expect(table.querySelectorAll('tbody tr .chip').length).toBe(4);
    // One state a chip, the tracker's word, never "In Review · In progress": the category is its colour (and its hover).
    for (const chip of table.querySelectorAll('tbody tr .chip')) expect(chip.textContent).not.toContain('·');
    // "Why not ready" opens like any disclosure, a chevron and plain words, never a dotted link.
    expect(table.querySelector('[data-why-cell] > summary .disclosure-chevron')).not.toBeNull();
    // The row's chevron is at its trailing edge, the last cell, never mid-row at the end of the Item column; it steps to the
    // same page as the item's button and stays out of the tab order and the screen reader, which the button already serves.
    const firstRow = table.querySelector('tbody tr')!;
    const chevron = firstRow.lastElementChild!.querySelector<HTMLAnchorElement>('[data-item-open]')!;
    expect(firstRow.lastElementChild!.classList.contains('l-table__actions')).toBe(true);
    expect(firstRow.querySelector('[data-item-row] .btn__chevron')).toBeNull();
    expect(chevron.getAttribute('href')).toBe(firstRow.querySelector('[data-item-row]')!.getAttribute('href'));
    expect(chevron.getAttribute('aria-hidden')).toBe('true');
    expect(chevron.getAttribute('tabindex')).toBe('-1');
    // Each section's count follows its word, a figure of its own.
    for (const section of document.querySelectorAll('[data-backlog-section]')) expect(section.lastElementChild!.classList.contains('segmented__count')).toBe(true);
    // Each item is a quiet button to its page in the app, not drawn as a link, and with every item Jira's no row says
    // "Jira": the list's From line says it once (#709's review).
    const first = table.querySelector<HTMLAnchorElement>('tbody [data-item-row]')!;
    expect(first.classList.contains('btn--quiet')).toBe(true);
    expect(first.getAttribute('href')).toMatch(/^#\/project\/card-payments\/item\//);
    for (const cell of table.querySelectorAll('tbody th')) expect(cell.querySelector('.item-link, .source')).toBeNull();
    // The table has no box around it: the panel is a heading with space under it.
    expect(panel('Items').classList.contains('panel--open')).toBe(true);
    expect(panel('Items').classList.contains('l-card')).toBe(false);
    // No live read, and nothing beyond what the dashboard already loaded.
    expect(fixture.calls.filter((c) => c.command === 'jira issue transitions')).toEqual([]);
  });

  it('slates only ready items not yet started: one already in progress has nothing to start (#721)', async () => {
    // The sample as it is: PAY-101, the one ready item, is In Progress.
    await open('#/project/card-payments/command-center', { rules: fixtureStandards() });
    const tally = screen.getByRole('group', { name: 'Open items by verdict' });
    // The list opens on the items not started yet, so PAY-101 isn't in it, and the Ready figure says so: nothing ready to start (UI-17).
    await waitFor(() => expect(tally.querySelector('[data-verdict-tile="ready"] .readiness-tally-line__n')!.textContent).toBe('0'));
    expect(panel('From checked to ready').querySelector('[data-slate]')!.textContent).toBe('Nothing ready to start');
    expect(within(panel('From checked to ready')).queryByRole('button', { name: /^Start/ })).toBeNull();
    expect(panel('From checked to ready').querySelector('[data-nothing-ready]')!.getAttribute('aria-label')).toBe('About nothing ready to start');
  });

  it('opens on the items not started yet, with the started ones one press away and every figure agreeing with the list', async () => {
    await open('#/project/card-payments/command-center', { rules: fixtureStandards() });
    const go = async (href: string) => {
      await act(async () => {
        window.location.hash = href;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    };
    const figures = () => [...document.querySelectorAll('[data-tally] .readiness-tally-line__n')].map((f) => f.textContent);
    const rows = () => [...document.querySelectorAll('.readiness-list tbody tr')];
    // "Ready to start?" is asked of work not started: nothing In Progress is listed, and the count says which items it shows.
    await waitFor(() => expect(screen.getByText('Showing 3 items not started yet, of 12.')).toBeTruthy());
    expect(rows()).toHaveLength(3);
    for (const chip of document.querySelectorAll('.readiness-list tbody tr .chip')) expect(chip.getAttribute('data-category') ?? chip.className).not.toMatch(/IN_PROGRESS|progress/i);
    // The figures are the list's: the section's count, the verdicts and the rows all say 3.
    expect(document.querySelector('[data-backlog-section="ready"] .segmented__count')!.textContent).toBe('3');
    expect(figures().reduce((n, f) => n + Number(f), 0)).toBe(3);
    // The started ones are one quiet press under the list, counted, and the address keeps the choice.
    const more = document.querySelector<HTMLAnchorElement>('[data-show-started]')!;
    expect(more.textContent).toBe('Show the 3 already started');
    expect(more.getAttribute('href')).toContain('show=started');
    await go(more.getAttribute('href')!);
    await waitFor(() => expect(screen.getByText('Showing 6 items of 12, not done.')).toBeTruthy());
    expect(rows()).toHaveLength(6);
    expect(figures()).toEqual(['1', '3', '2']);
    const less = document.querySelector<HTMLAnchorElement>('[data-show-started]')!;
    expect(less.textContent).toBe('Hide the 3 already started');
    expect(less.getAttribute('href')).not.toContain('show=');
  });

  it('filters by verdict from its tile and by status from the filter bar, all in the address (#657)', async () => {
    await open('#/project/card-payments/command-center', { rules: fixtureStandards() });
    // One way to filter: no row of selects beside the filter bar.
    expect(screen.queryByRole('button', { name: /^Verdict/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Assignee/ })).toBeNull();
    const tile = (v: string) => document.querySelector<HTMLAnchorElement>(`[data-verdict-tile="${v}"]`)!;
    const go = async (href: string) => {
      await act(async () => {
        window.location.hash = href;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    };
    await go(tile('blocked').getAttribute('href')!);
    await waitFor(() => expect(screen.getByText('Showing 2 items not started yet, of 12.')).toBeTruthy());
    expect(tile('blocked').getAttribute('aria-current')).toBe('true');
    // Pressed again, the tile takes its filter off.
    expect(tile('blocked').getAttribute('href')).not.toContain('verdict=');
    // A status category filter brings done items in.
    await go(`${tile('blocked').getAttribute('href')!.split('?')[0]}?verdict=ready&statusCategory=DONE,IN_PROGRESS,TODO`);
    await waitFor(() => expect(screen.getByText(/^Showing \d+ items? of 12\.$/)).toBeTruthy());
    await go('#/project/card-payments/command-center?verdict=ready&assignee=Unassigned');
    await waitFor(() => expect(screen.getByText('No item matches these filters.')).toBeTruthy());
    // Every item is every one not done, the started ones included.
    expect(screen.getByRole('link', { name: 'Show every item' }).getAttribute('href')).toBe('#/project/card-payments/command-center?show=started');
  });

  it('says plainly when nothing is ready, and starts the plan it showed once #293 provides a start', async () => {
    await open('#/project/settlement/command-center');
    // Why nothing is slated is the heading's (i), not a paragraph (#657).
    expect(panel('From checked to ready').textContent).not.toContain('No open item is ready');
    expect(panel('From checked to ready').querySelector('[data-nothing-ready]')).not.toBeNull();
    // A Start with nothing to start can do nothing, so it isn't there (principle 11, #721).
    expect(within(panel('From checked to ready')).queryByRole('button', { name: /^Start/ })).toBeNull();
    cleanup();
    const started: Array<{ id: string; items: string[] }> = [];
    window.location.hash = '#/project/card-payments/command-center';
    render(<App execute={withStatus('PAY-101', 'todo')} agent={scriptedAgent()} now={FIXTURE_NOW} preview rules={fixtureStandards()} startReady={async (plan) => (started.push(plan), "Queued.")} />);
    await screen.findByRole('heading', { level: 1, name: 'Backlog' });
    const slate = panel('From checked to ready');
    const shownId = /^Plan ([0-9a-f]{8})$/.exec(slate.querySelector('[title^="Plan "]')!.getAttribute('title') ?? '')![1];
    // What Start does is its (i), not a paragraph beside it, and Start carries the agent mark (#657).
    expect(slate.textContent).not.toContain('Asks an AI agent to try a fix for each ready item, in order');
    expect(slate.querySelector('[data-help="start-ready"]')).toBeTruthy();
    expect(within(slate).getByRole('button', { name: 'Plan 1 ready item with AI agent' }).querySelector('.agent-mark')).toBeTruthy();
    await userEvent.click(within(slate).getByRole('button', { name: 'Plan 1 ready item with AI agent' }));
    expect(started).toEqual([{ id: shownId, items: ['corp-jira:PAY-101'] }]);
    expect(await within(slate).findByText('Queued.')).toBeTruthy();
  });
});
