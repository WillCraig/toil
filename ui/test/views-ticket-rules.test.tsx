// @vitest-environment jsdom
// A ticket rule is a checklist item written down once and read aloud by code, which is the only kind nobody asks to re-attest.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { settledState, type AssignmentRecord, type AssignmentsApi } from '../src/assign/model.ts';
import { resetApplied } from '../src/applied.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { item, open, panel, resetBrowserState } from './views-kit.tsx';

/**
 * Ticket rules on screen (#657): the rule rows on an item's page and Fix with
 * AI agent on a row that misses, the dialog with and without an AI agent, the
 * Command Center's Ticket rules card and the list it drills to, the
 * assignment page a fix opens (the proposal first, the command one press in),
 * and the Work mix's Categories, which views another built-in scheme without
 * saving anything.
 */

beforeEach(() => {
  resetBrowserState();
  resetApplied();
});

const go = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
};
const ruleRows = () => within(document.querySelector<HTMLElement>('[data-rule-rows]')!).getAllByRole('listitem').map((li) => li.textContent ?? '');

describe('the rule rows on an item (#657)', () => {
  it("lists each rule the Toil project names under its own heading, as the AI agent's reading, and offers Fix with AI agent only where it judged a miss", async () => {
    await open(item('card-payments', 'corp-jira:PAY-103'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelector('[data-rule-rows]')).not.toBeNull());
    const box = panel('Ready for an agent?');
    expect(within(box).getByRole('heading', { name: /Ticket rules/ })).toBeTruthy();
    // The reason is the agent's own words, so it is matched loosely here; who judged it and when is always on the row (principle 4).
    expect(ruleRows()[0]).toMatch(/^Written as a user story Missed: \S.* \(The sample's scripted agent's reading, /);
    expect(ruleRows()[1]).toMatch(/^Acceptance criteria as a checklist Missed: \S.* \(The sample's scripted agent's reading, /);
    expect(ruleRows().slice(2).every((r) => r.includes("Doesn't apply"))).toBe(true);
    // The rule set it came from is one press in, in plain words, folded under the row's own disclosure.
    expect([...document.querySelectorAll('[data-rule-rows] details:not([open]) .field')].map((f) => f.textContent).slice(0, 2)).toEqual(['From Written as a user story', 'From Acceptance criteria as a checklist']);
    // What needs a person leads; the rules that don't apply fold to one line, opened on a press.
    expect(document.querySelector('[data-rules-folded] > summary')!.textContent).toBe("3 rules don't apply");
    expect(document.querySelector('[data-rule-rows] > .readiness-standard [data-rule-state="na"]')).toBeNull();
    expect(within(box).getByRole('button', { name: 'Fix with AI agent: Written as a user story' })).toBeTruthy();
    expect(within(box).getByRole('button', { name: 'Fix with AI agent: Acceptance criteria as a checklist' })).toBeTruthy();
  });

  it('shows a rule not judged yet as a dash, with no Check button of its own: Refine with AI agent checks it first', async () => {
    await open(item('card-payments', 'corp-jira:PAY-107'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelector('[data-rule-rows]')).not.toBeNull());
    expect(ruleRows()[0]).toMatch(/^–Written as a user story Not judged yetFrom Written as a user story/);
    expect(ruleRows()[1]).toMatch(/^–Acceptance criteria as a checklist Not judged yetFrom Acceptance criteria as a checklist/);
    expect(document.querySelector('[data-rule-state="unjudged"]')).not.toBeNull();
    // Check, Refine and Answer are one step (the maintainer's call, 2026-12-15): no button checks the rules on its own
    // (Check the workflow live is the Done state's live read, not the ticket rules).
    expect(screen.queryAllByRole('button', { name: /^Check/ }).map((b) => b.textContent)).toEqual(['Check the workflow live']);
    expect(screen.queryByRole('button', { name: /^Fix with AI agent/ })).toBeNull();
    // Rules not known yet: the panel offers Refine, whose start checks the rules first and goes on, since PAY-107 misses some.
    await userEvent.click(within(panel('Ready for an agent?')).getByRole('button', { name: 'Refine with AI agent' }));
    const dialog = await screen.findByRole('dialog', { name: 'Refine PAY-107' });
    await userEvent.click(within(dialog).getByRole('button', { name: /^Start/ }));
    await waitFor(() => expect(ruleRows()[0]).toMatch(/Missed: .*scripted agent's reading/));
    expect(document.querySelector('[data-refine-ready]')).toBeNull();
  });

  it('tags a verdict Toil UI kept as unsure in a few words, with the full sentence one press in', async () => {
    await open(item('card-payments', 'corp-jira:PAY-102'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelector('[data-rule-tag]')).not.toBeNull());
    expect(document.querySelector('[data-rule-tag]')!.textContent).toBe('Kept as unsure: quote not found');
    const note = document.querySelector('[data-rule-note]')!;
    expect(note.closest('details:not([open])')).not.toBeNull();
    expect(note.textContent).toContain("isn't in the item's text");
  });

  it('shows no Fix on a rule the item meets', async () => {
    await open(item('card-payments', 'corp-jira:PAY-101'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelector('[data-rule-rows]')).not.toBeNull());
    expect(ruleRows()[0]).toMatch(/^Written as a user story Met/);
    expect(ruleRows()[1]).toMatch(/^Acceptance criteria as a checklist Met/);
    // The quote the verdict rested on is one press in, under the row.
    expect(document.querySelector('[data-rule-quote]')!.textContent).toMatch(/^“As a payments engineer, I want/);
    expect(screen.queryByRole('button', { name: /Fix with AI agent/ })).toBeNull();
  });

  it("asks the AI agent, then opens the assignment's drawer over the item, with its one proposal and its questions", async () => {
    await open(item('card-payments', 'corp-jira:PAY-103'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix with AI agent: Acceptance criteria as a checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix PAY-103' });
    // The rule's own words are its (i) beside its name (#657), not a sentence in the dialog.
    expect(dialog.textContent).not.toContain('a short list of statements');
    expect(within(dialog).getByRole('button', { name: 'About Acceptance criteria as a checklist' }).hasAttribute('data-rule-text')).toBe(true);
    expect(dialog.textContent).toContain("What's missing");
    expect(dialog.textContent).toContain('Nothing changes in Jira until you apply it.');
    expect(dialog.textContent).not.toMatch(/approve/i);
    // The Toil project's own agent is one line, with Change for the others; nobody has to pick it again.
    expect(dialog.querySelector('[data-assign-agent="codex"]')).not.toBeNull();
    expect(within(dialog).queryByRole('radiogroup', { name: 'Which AI agent' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change the AI agent' }));
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Codex' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask for a rewrite' }));
    await waitFor(() => expect(window.location.hash).toMatch(/#\/project\/card-payments\/item\/[^?]+\?agent=/));
    await go(window.location.hash);
    await waitFor(() => expect(document.body.textContent).toContain('Rewrite the acceptance criteria of PAY-103 to meet "Acceptance criteria as a checklist"'), { timeout: 4000 });
  });

  it('offers one Refine on an item that needs more detail, in place of a Fix on each rule it misses, and starts it on Refine', async () => {
    await open(item('card-payments', 'corp-jira:PAY-104'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await waitFor(() => expect(document.querySelector('[data-rule-group="bug-repro"]')).not.toBeNull());
    const group = document.querySelector<HTMLElement>('[data-rule-group="bug-repro"]')!;
    expect(within(group).queryAllByRole('button', { name: /Fix/ })).toEqual([]);
    const box = panel('Ready for an agent?');
    expect(box.querySelector('.readiness-verdict')!.textContent).toContain('Needs more detail');
    await userEvent.click(within(box).getByRole('button', { name: 'Refine with AI agent' }));
    // The press named the step: the dialog is titled for it, with the step as one line.
    const dialog = await screen.findByRole('dialog', { name: 'Refine PAY-104' });
    expect(dialog.querySelector('[data-assign-step="refine"]')).not.toBeNull();
  });

  it("leads a fix's drawer with what to do, and puts the change and Apply before the command", async () => {
    await open(item('card-payments', 'corp-jira:PAY-103'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix with AI agent: Acceptance criteria as a checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix PAY-103' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask for a rewrite' }));
    await waitFor(() => expect(window.location.hash).toMatch(/[?&]agent=/));
    await go(window.location.hash);
    const card = await waitFor(() => screen.getByRole('article', { name: /Proposal: Rewrite the acceptance criteria of PAY-103/ }), { timeout: 4000 });
    expect(document.querySelector('[data-assignment-rule]')!.textContent).toBe('To meet the ticket rule Acceptance criteria as a checklist.');
    expect(document.querySelector('[data-assignment-lead]')!.textContent).toBe('Nothing has changed yet: the rewrite waits for you to apply it.');
    // The run's times and figures are one press in.
    expect(document.querySelector('[data-assignment-run]:not([open])')!.textContent).toMatch(/Created .*sample figures/);
    // Under the title: the field table, by its plain name, then Apply; the command and its advice are in a closed disclosure, never in red.
    const order = [...card.querySelectorAll('h3, table, .proposal-actions, details')].map((e) => e.tagName.toLowerCase() + (e.classList.contains('proposal-actions') ? '.actions' : ''));
    expect(order).toEqual(['h3', 'table', 'div.actions', 'details']);
    // The field holds nothing now, so its row has no Now column and its name says so.
    expect(within(card).getByRole('rowheader').textContent).toMatch(/Acceptance criteria \(empty now\)$/);
    expect(within(card).queryByRole('columnheader', { name: 'Now' })).toBeNull();
    expect(card.textContent).toContain('Replaces the acceptance criteria.');
    expect(within(card).getByRole('cell', { name: /Confirming a payment with a saved card token charges the card once/ })).toBeTruthy();
    const command = card.querySelector<HTMLDetailsElement>('details[data-proposal-command]')!;
    expect(command.open).toBe(false);
    expect(command.querySelector('summary')!.textContent).toBe('Show the command');
    expect(card.querySelector('.failure')).toBeNull();
    expect(command.querySelector('[data-command-advice]')?.className ?? 'note').toBe('note');
    expect(within(card).getByRole('button', { name: /^Apply/ })).toBeTruthy();
    // The proposals lead, above the questions and what the agent said, and name the item's own tracker; the agent's paragraph isn't repeated under Apply.
    const sections = [...document.querySelectorAll('#assign-proposals, #assign-questions, #assign-report')].map((h) => h.id);
    expect(sections).toEqual(['assign-proposals', 'assign-questions', 'assign-report']);
    // The head already says nothing has changed, so the lede doesn't say it again.
    expect(document.querySelector('[data-assignment-lead]')!.textContent).toBe('Nothing has changed yet: the rewrite waits for you to apply it.');
    expect(document.querySelector('section.proposals > p.note')!.textContent).toMatch(/^Each change the agent proposes\. $/);
    expect(document.body.textContent).not.toContain('Nothing changes in Jira');
    expect(card.querySelector('.proposal-reason')).toBeNull();
    expect(document.querySelector('section[aria-labelledby="assign-report"]')!.textContent).toContain('so that is asked as a question.');
    // A checklist's "- " lines read as a list.
    expect(card.querySelector('.assign-after__list')).not.toBeNull();
  });

  it('says a writes-off refusal in plain words with toil\'s own error one press in, offers no Mark reviewed while the rewrite waits, and reads After once applied', async () => {
    const real = fixtureAssignments({ delay: 0 });
    // Each Apply answers as toil would: first the write gate's refusal, then a success.
    const off = 'jira issue update changes data in jira, and writes are off for connection corp-jira. To allow writes, set "writes": true on connection "corp-jira" in your toil config (or TOIL_JIRA_WRITES=true), then pass --allow-write.';
    let tries = 0;
    const patched = new Map<string, AssignmentRecord>();
    const api: AssignmentsApi = {
      ...real,
      get: async (id) => patched.get(id) ?? real.get(id),
      apply: async (id, pid) => {
        const r = structuredClone(await real.get(id));
        const p = r.proposals.find((x) => x.id === pid)!;
        Object.assign(p, tries++ === 0 ? { status: 'failed', outcome: { at: '2026-01-01T00:00:00Z', ok: false, code: 'WRITE_DISABLED', message: off } } : { status: 'applied', outcome: { at: '2026-10-13T09:15:00Z', ok: true, message: 'Applied with toil jira issue update.' } });
        // Settled as the queue settles it: every proposal applied, so the questions no longer hold it on needs you.
        if (r.state === 'needs-you') r.state = settledState(r);
        patched.set(id, r);
        return r;
      },
    };
    await open(item('card-payments', 'corp-jira:PAY-103'), { rules: fixtureStandards(), assignments: api });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix with AI agent: Acceptance criteria as a checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix PAY-103' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask for a rewrite' }));
    await waitFor(() => expect(window.location.hash).toMatch(/[?&]agent=/));
    await go(window.location.hash);
    const card = await waitFor(() => screen.getByRole('article', { name: /Proposal: Rewrite the acceptance criteria of PAY-103/ }), { timeout: 4000 });
    // While the rewrite waits, Apply and Dismiss settle the run: no Mark reviewed beside them.
    expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull();
    expect(document.querySelector('section[aria-labelledby="assign-questions"] p.note')?.textContent ?? 'Answer these in Jira, then ask for a new rewrite.').toBe('Answer these in Jira, then ask for a new rewrite.');

    await userEvent.click(within(card).getByRole('button', { name: /^Apply/ }));
    const said = await waitFor(() => {
      const p = card.querySelector('[data-writes-off]');
      if (!p) throw new Error('not yet');
      return p;
    });
    expect(said.textContent).toBe('Not applied. Writes to Jira are off on this computer, so nothing changed. Turn writes on for the corp-jira connection, then press Apply again.');
    const details = card.querySelector<HTMLDetailsElement>('details[data-outcome-details]')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')!.textContent).toBe('Details');
    expect(details.querySelector('code')!.textContent).toBe(off);
    expect(within(card).getByRole('rowheader').textContent).toMatch(/\(empty now\)$/);
    // Refused, it is still unapplied, so still no Mark reviewed.
    expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull();

    await userEvent.click(within(card).getByRole('button', { name: /^Apply/ }));
    await waitFor(() => expect(within(card).getByRole('columnheader', { name: 'After' })).toBeTruthy());
    expect(within(card).getByRole('rowheader').textContent).toMatch(/\(was empty\)$/);
    expect(card.querySelector('.assign-before, [data-diff="del"].diff-line--del')).toBeNull();
    // Round 4: the page reads as done. The chip says Applied, the card is a record with a solid border and no pre-apply note,
    // the lede says where the change went, and the outcome names the item and the time, with the way to it.
    await waitFor(() => expect(document.querySelector('.item-meta .assign-state')!.textContent).toBe('Applied'));
    expect(card.classList.contains('proposal--applied')).toBe(true);
    expect(document.querySelector('[data-proposals-lede]')!.textContent).toMatch(/^The change is applied in this sample\. $/);
    expect(document.body.textContent).not.toContain('Nothing changes in Jira');
    expect(document.querySelector('[data-assignment-lead]')).toBeNull();
    const line = card.querySelector('[data-applied-line]')!;
    expect(line.textContent).toMatch(/^Applied to Jira PAY-103 (at|on) .*09:15 UTC\./);
    const link = line.querySelector('a');
    if (link) expect(link.textContent).toMatch(/^Open in Jira/);
    expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull();
    // The header no longer says the data was read without changing anything.
    expect(document.querySelector('header .sync')!.textContent).toMatch(/1 change applied since\./);
  });

  it('says no AI agent is set up, and links to setting one up, rather than offering a button that can only fail', async () => {
    const real = fixtureAssignments({ delay: 0 });
    const none: AssignmentsApi = { ...real, list: async (p) => ({ ...(await real.list(p)), adapters: (await real.list(p)).adapters.map((a) => ({ ...a, problem: `${a.label} isn't signed in.` })) }) };
    await open(item('card-payments', 'corp-jira:PAY-103'), { rules: fixtureStandards(), assignments: none });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix with AI agent: Acceptance criteria as a checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix PAY-103' });
    await waitFor(() => expect(dialog.querySelector('[data-no-agent]')).not.toBeNull());
    expect(within(dialog).getByRole('link', { name: 'Set up an AI agent' }).getAttribute('href')).toBe('#/settings/agent');
    expect(within(dialog).queryByRole('button', { name: 'Ask for a rewrite' })).toBeNull();
    // The details for whoever sets it up are a disclosure with a visible chevron.
    expect(dialog.querySelector('[data-no-agent] details > summary .disclosure-chevron')).not.toBeNull();
  });
});

describe("the Backlog's Rules section (#657)", () => {
  const RULES = '#/project/card-payments/command-center/rules';
  it('says how many open items miss each rule, and each line filters the Ready check to them', async () => {
    await open(RULES, { rules: fixtureStandards() });
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ticket-rules] ul');
      if (!el) throw new Error('not yet');
      return el.closest<HTMLElement>('[data-ticket-rules]')!;
    });
    const line = within(card).getByRole('link', { name: '1 item misses Acceptance criteria as a checklist, 1 unsure, 1 not judged yet' });
    expect(line.querySelector('strong')!.textContent).toBe('1');
    // A standard with several rules is one line, and drills to items that miss any of them.
    const repro = within(card).getByRole('link', { name: '1 item misses Steps to reproduce, expected result or actual result, 1 not judged yet' });
    expect(repro.getAttribute('href')).toContain('rule=bug-repro');
    expect(repro.getAttribute('href')).not.toContain('rule=bug-repro%2F');
    expect(line.getAttribute('href')).toMatch(/^#\/project\/card-payments\/command-center\?rule=/);
    await go(line.getAttribute('href')!);
    await waitFor(() => expect(document.querySelector('[data-rule-filter]')).not.toBeNull());
    expect(document.querySelector('[data-backlog-section="ready"]')!.getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('[data-rule-filter]')!.textContent).toContain('Missing: Acceptance criteria as a checklist');
    const table = screen.getByRole('table', { name: /items and their readiness/ });
    const keys = within(table).getAllByRole('rowheader').map((h) => /PAY-\d+/.exec(h.textContent ?? '')![0]);
    expect(keys.sort()).toEqual(['PAY-103']);
    // The filtered rule's line leads each item's Why not ready, and Clear takes the filter off.
    for (const row of within(table).getAllByRole('row').slice(1)) expect(row.querySelector('.why-not li')!.textContent).toMatch(/^Acceptance criteria as a checklist:/);
    expect(within(document.querySelector<HTMLElement>('[data-rule-filter]')!).getByRole('link', { name: /^Clear/ }).getAttribute('href')).not.toContain('rule=');
  });

  it('finds the items to refine among the open items listed on a press, never on load, and the line then counts them', async () => {
    await open(RULES, { rules: fixtureStandards() });
    const button = await screen.findByRole('button', { name: 'Find items to refine' });
    expect(button.querySelector('[data-agent-mark]')).not.toBeNull();
    expect(document.querySelector('[data-find-refine-status]')!.textContent).toBe('');
    await userEvent.click(button);
    // A compact figure, with the sentence in its title.
    await waitFor(() => expect(document.querySelector('[data-find-refine-status]')!.textContent).toBe('Checked 1: 1 needs more detail, 0 ready'));
    expect(document.querySelector('[data-find-refine-status]')!.getAttribute('title')).toMatch(/checked 1 item against the ticket rules/);
    expect(within(document.querySelector<HTMLElement>('[data-ticket-rules]')!).getByRole('link', { name: '2 items miss Acceptance criteria as a checklist, 1 unsure' })).toBeTruthy();
  });

  it('offers to choose an AI agent when none is set up, rather than a sentence alone', async () => {
    const base = fixtureStandards();
    const rules = { ...base, read: async (tp: string) => ({ ...(await base.read(tp)), agent: null }) };
    await open(RULES, { rules });
    const go = await screen.findByRole('link', { name: 'Choose an AI agent' });
    expect(go.getAttribute('href')).toBe('#/settings/agent');
    expect(document.querySelector('[data-find-refine-status]')!.textContent).toBe('No AI agent is set up yet.');
  });

  it("marks the card as the AI agent's reading with a badge, and a rule leading Why not ready says so too", async () => {
    await open(RULES, { rules: fixtureStandards() });
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ticket-rules]');
      expect(el?.querySelector('ul')).toBeTruthy();
      return el!;
    });
    expect(card.querySelector('[data-rules-by]')!.textContent).toBe("AI agent's reading");
    expect(card.textContent).not.toContain('Verdicts are your AI agent');
    // The section's count is the open items the agent judged to miss a rule, the same reading.
    expect(document.querySelector('[data-backlog-section="rules"] .segmented__count')!.textContent).toBe('2');
    // Filtered to a rule, the Ready check leads each item's Why not ready with it, marked as the agent's reading.
    await go(within(card).getAllByRole('link')[0]!.getAttribute('href')!);
    await waitFor(() => expect(document.querySelector('[data-why-rules]')).not.toBeNull());
    expect([...document.querySelectorAll('[data-why-rules]')].every((b) => b.textContent === "AI agent's reading")).toBe(true);
  });

  it('is a dash, not read yet, until the rules come back', async () => {
    await open(RULES);
    const card = await waitFor(() => document.querySelector<HTMLElement>('[data-ticket-rules]')!);
    expect(card.textContent).toContain('– not read yet');
    // The section's count is a dash too, never 0 (principle 12).
    expect(document.querySelector('[data-backlog-section="rules"] .segmented__count')!.textContent).toBe('–');
  });

  it('offers the recommended ticket rules, as one press, to a Toil project that names none', async () => {
    await open('#/project/settlement/command-center/rules', { rules: fixtureStandards() });
    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('[data-ticket-rules]')).toBeNull();
    const offer = document.querySelector('[data-rules-recommend]')!;
    expect(offer.textContent).toContain('Recommended: User story, Acceptance criteria as a checklist, Bug repro.');
    // The sample can't change toil's settings, so the press is off and says why; Choose others goes to Ticket rules on this Toil project.
    expect(screen.getByRole('button', { name: 'Use the recommended rules' }).hasAttribute('disabled') || screen.getByRole('button', { name: 'Use the recommended rules' }).getAttribute('data-disabled') !== null).toBe(true);
    expect(screen.getByRole('link', { name: 'Choose others' }).getAttribute('href')).toBe('#/settings/rules/settlement');
  });
});

describe("the Work mix's Categories (#657)", () => {
  it('views the mix by flow, in the address, says the saved categories are unchanged, and goes back to them', async () => {
    await open('#/project/sample-team/summary/mix');
    const select = await screen.findByRole('button', { name: /Categories/ });
    expect(select.textContent).toContain("Keep the lights on / Feature (your team's)");
    // It comes first, apart from the menus that cut the chart.
    expect(document.querySelector('.chart-menus > :first-child')!.classList.contains('chart-menus__lens')).toBe(true);
    await go('#/project/sample-team/summary/mix?lens=flow');
    await waitFor(() => expect(document.querySelector('[data-mix-lens="flow"]')).not.toBeNull());
    const note = document.querySelector<HTMLElement>('[data-mix-lens]')!;
    expect(note.textContent).toContain("Viewing as Feature / Defect / Risk / Debt. Your team's saved categories haven't changed.");
    expect(within(note).getByRole('link', { name: 'Back to saved' }).getAttribute('href')).not.toContain('lens=');
    expect(screen.getByRole('button', { name: /Categories/ }).textContent).toContain('Flow: Feature / Defect / Risk / Debt');
    expect(document.querySelector('[data-mix-lead]')!.textContent).toMatch(/Defect \d+%/);
  });
});
