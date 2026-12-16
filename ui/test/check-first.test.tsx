// @vitest-environment jsdom
/**
 * Refine checks first (the maintainer's call, 2026-12-15): one item that meets the ticket rules ends as Ready with
 * nothing to ask, many picked items are checked in one pass before any interview starts, and Find items to refine says
 * what it found in one figure. Every applicant is screened before the interview, which saves the interview panel.
 */

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { foundFigure, foundText, readyWords } from '../src/assign/check-first.ts';
import { refineManyWith } from '../src/assign/start.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { item, open, resetBrowserState } from './views-kit.tsx';

beforeEach(() => resetBrowserState());

const none = { ready: [], thin: [], blocked: [], unread: [] };

describe('what the check says', () => {
  it('reads one item that meets the rules as Ready with nothing to ask, naming who checked it', () => {
    expect(readyWords({ judged: null, rules: 0 })).toBe('It passes every check, so there is nothing to ask and no interview.');
    expect(readyWords({ judged: { by: 'Codex' } as never, rules: 3 })).toBe('Codex checked it against the 3 ticket rules: it meets every one that applies, so there is nothing to ask and no interview.');
    expect(readyWords({ judged: null, rules: 1 })).toBe('Your AI agent checked it against the 1 ticket rule already: it meets every one that applies, so there is nothing to ask and no interview.');
  });

  it('counts what Find items to refine found in one figure, naming blocked and unknown only where there are some', () => {
    expect(foundFigure({ judged: 3, left: 0 }, { ...none, thin: ['a', 'b'], ready: ['c'] })).toBe('Checked 3: 2 need more detail, 1 ready');
    expect(foundFigure({ judged: 2, left: 4 }, { ...none, thin: ['a'], blocked: ['b'], unread: ['c'] })).toBe('Checked 2: 1 needs more detail, 0 ready, 1 blocked, 1 not known yet · 4 left');
    expect(foundFigure({ judged: 0, left: 0 }, none)).toBe('Nothing new to check');
    expect(foundText({ judged: 1, current: 2, left: 1, by: 'Claude' }, { ...none, ready: ['a'] })).toBe('Claude checked 1 item against the ticket rules: 0 need more detail, 1 ready. 2 items already checked on their current text. 1 item not checked yet: press again.');
  });
});

describe('Refine with AI agent, checked first', () => {
  it('starts no interview for an item the check finds Ready, and says how many were ready already', async () => {
    const api = fixtureAssignments({ delay: 1 });
    const r = await refineManyWith(api, 'card-payments', async (ids) => ({ ready: ids.filter((id) => id.endsWith('PAY-105')), rest: ids.filter((id) => !id.endsWith('PAY-105')) }))(['corp-jira:PAY-107', 'corp-jira:PAY-105']);
    expect(r).toMatchObject({ started: ['corp-jira:PAY-107'], ready: ['corp-jira:PAY-105'], failed: [] });
    expect(r.line).toMatch(/^Asked Codex to refine one item\. .* 1 already met the ticket rules, so it is Ready with nothing to ask\.$/);
    const refines = (await api.list('card-payments')).assignments.filter((a) => a.mode === 'refine' && a.id.startsWith('sample-new-'));
    expect(refines.map((a) => a.item)).toEqual(['corp-jira:PAY-107']);
  });

  it('says only that they were ready when every picked item meets the rules', async () => {
    const api = fixtureAssignments({ delay: 1 });
    const r = await refineManyWith(api, 'card-payments', async (ids) => ({ ready: [...ids], rest: [] }))(['corp-jira:PAY-105']);
    expect(r.line).toBe('1 already met the ticket rules, so it is Ready with nothing to ask.');
    expect(r.started).toEqual([]);
  });

  it("on an item's page, ends as Ready with nothing to ask when the item meets the rules, and starts no Refine", async () => {
    const api = fixtureAssignments({ delay: 0 });
    await open(item('sample-team', 'sample-jira:SHOP-134'), { rules: fixtureStandards(), assignments: api });
    await userEvent.click(await screen.findByRole('button', { name: 'Refine with AI agent' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Refine SHOP-134' });
    await userEvent.click(within(dialog).getByRole('button', { name: /^Start/ }));
    const ready = await screen.findByRole('dialog', { name: 'SHOP-134 is Ready' }, { timeout: 4000 });
    expect(within(ready).getByRole('status').textContent).toMatch(/^The sample's scripted agent checked it against the \d+ ticket rules: it meets every one that applies, so there is nothing to ask and no interview\.$/);
    expect(within(ready).getByRole('button', { name: 'Plan it' })).toBeTruthy();
    expect((await api.list('sample-team')).assignments.filter((a) => a.item === 'sample-jira:SHOP-134' && a.id.startsWith('sample-new-'))).toEqual([]);
    await userEvent.click(within(ready).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.querySelector('.readiness-verdict')!.textContent!.trim()).toBe('Ready');
  });
});
