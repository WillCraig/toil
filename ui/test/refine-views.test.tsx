// @vitest-environment jsdom
/**
 * Refine on screen, in Crate: the interview as one form in the drawer, the settings page with the prompt composed as
 * it is edited, and the sample's backlog with a few stories written well enough to read Ready. Reviewed and initialled.
 */

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Assignment, AssignmentsApi, InterviewAnswer } from '../src/assign/model.ts';
import { fixtureAssignments } from '../src/fixtures/assignments.ts';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { cleanupView, item, open, resetBrowserState } from './views-kit.tsx';

beforeEach(() => {
  resetBrowserState();
  localStorage.setItem('toil-ui.theme', JSON.stringify({ theme: 'crate' }));
});

/** A Refine of PAY-107 in the sample, run until it stops on its questions. */
async function interviewing(api: AssignmentsApi): Promise<Assignment> {
  const a = await api.assign({ toilProject: 'card-payments', item: 'corp-jira:PAY-107', mode: 'refine', adapter: 'codex' });
  for (let i = 0; i < 200; i++) {
    const now = await api.get(a.id);
    if (now.interview) return now;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('The sample never asked.');
}

/** A Refine of PAY-107 in the sample, answered with each suggestion kept, run until its rewrite waits. */
async function rewritten(api: AssignmentsApi): Promise<Assignment> {
  const a = await interviewing(api);
  await api.interview!(a.id, a.interview!.questions.map((q) => (q.suggestion ? { kind: 'accept', text: q.suggestion } : { kind: 'edit', text: '' })));
  for (let i = 0; i < 200; i++) {
    const now = await api.get(a.id);
    if (now.proposals.length) return now;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('The sample never rewrote.');
}

describe("Refine's interview in the drawer", () => {
  it('asks every question in one form, a field each with its suggestion in it, and the answers bring back one rewrite', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const sent: InterviewAnswer[][] = [];
    const api: AssignmentsApi = { ...base, interview: async (id, answers) => (sent.push(answers), base.interview!(id, answers)) };
    const a = await interviewing(api);
    await open(`#/project/card-payments/board?agent=${a.id}`, { assignments: api });
    expect(document.documentElement.dataset.theme).toBe('crate');
    const form = await waitFor(() => {
      const f = document.querySelector<HTMLElement>('[data-agent-interview]');
      expect(f).not.toBeNull();
      return f!;
    }, { timeout: 4000 });
    // The heading says what the form is for, with the agent's name muted, and its (i) leads to how Refine asks.
    expect(within(form).getByRole('heading', { level: 3 }).textContent).toBe('3 questions before the rewrite from Codex');
    expect(within(form).getByRole('button', { name: "About Refine's questions" })).toBeTruthy();
    // What the agent said is a press away while the questions wait.
    expect(document.querySelector<HTMLDetailsElement>('[data-agent-report-fold]')!.open).toBe(false);
    const questions = form.querySelectorAll<HTMLElement>('[data-interview-question]');
    expect(questions.length).toBe(a.interview!.questions.length);
    const field = (q: HTMLElement) => within(q).getByRole('textbox') as HTMLTextAreaElement;
    // A question with a suggestion has it in its field already, says where it came from under it, and why it is asked is its (i).
    const first = questions[0]!;
    expect(field(first).value).toBe(a.interview!.questions[0]!.suggestion);
    expect(first.querySelector('[data-interview-source]')!.textContent).toMatch(/^From Jira PAY-/);
    expect(first.textContent).not.toContain(a.interview!.questions[0]!.why);
    expect(within(first).getByRole('button', { name: 'About why question 1 is asked' })).toBeTruthy();
    // No selectable box holds a link: the answers are fields, not radios.
    expect(form.querySelectorAll('[role="radio"], input[type="radio"]')).toHaveLength(0);
    // "I don't know" clears and greys the field, and Undo gives it back.
    await userEvent.click(within(first).getByRole('button', { name: "I don't know the answer to question 1" }));
    expect(field(first).disabled).toBe(true);
    expect(field(first).value).toBe('');
    await userEvent.click(within(first).getByRole('button', { name: 'Undo "I don\'t know" for question 1' }));
    expect(field(first).value).toBe(a.interview!.questions[0]!.suggestion);
    // Changing an answer is typing in its field.
    const second = questions[1]!;
    await userEvent.clear(field(second));
    await userEvent.type(field(second), 'The receipt shows once.');
    // One with none is an empty field, and empty is "I don't know" on send.
    const bareAt = a.interview!.questions.findIndex((q) => !q.suggestion);
    const bare = questions[bareAt]!;
    expect(field(bare).value).toBe('');
    expect(field(bare).placeholder).toBe("Leave empty if you don't know");
    // Every control that starts the agent again carries its mark.
    const send = within(form).getByRole('button', { name: /Send answers/ });
    expect(send.querySelector('.agent-mark, [data-agent-mark]')).not.toBeNull();
    await userEvent.click(send);
    expect(sent[0]![0]).toEqual({ kind: 'accept', text: a.interview!.questions[0]!.suggestion });
    expect(sent[0]![1]).toEqual({ kind: 'edit', text: 'The receipt shows once.' });
    expect(sent[0]![bareAt]).toEqual({ kind: 'edit', text: '' });
    await waitFor(() => expect(screen.getByRole('article', { name: /Proposal: / })).toBeTruthy(), { timeout: 4000 });
    expect(document.querySelector('[data-agent-interview]')).toBeNull();
    expect(document.querySelector('[data-agent-interviewed]')!.textContent).toContain("I don't know.");
    cleanupView();
  }, 20_000);
});

describe("a Refine's rewrite in the drawer", () => {
  it('settles on Apply or Dismiss, says how it stands against the ticket rules, what is still unknown and what became of the build plan', async () => {
    const api = fixtureAssignments({ delay: 0 });
    const a = await rewritten(api);
    await open(`#/project/card-payments/board?agent=${a.id}`, { assignments: api });
    const card = await screen.findByRole('article', { name: /Proposal: Rewrite PAY-107/ }, { timeout: 4000 });
    expect(card.querySelector('[data-proposal-status]')!.textContent).toBe('Not applied yet');
    expect(card.querySelector('.proposal-kind')).toBeNull();
    // Every field is empty now, so there is no Now column, and each name says so.
    expect(within(card).queryByRole('columnheader', { name: 'Now' })).toBeNull();
    expect(within(card).getAllByRole('rowheader')[0]!.textContent).toMatch(/Description \(empty now\)$/);
    // card-payments holds stories to the recommended rules, so the story says who and why and the criteria are a checklist.
    expect(card.textContent).toContain('so that paying takes one try');
    expect(card.textContent).toContain('- The payment goes through once.');
    expect(card.textContent).toContain('your answers');
    // Checked against the rules in a call of its own, before it is applied: the agent's reading, with who and when.
    const check = await waitFor(() => {
      const c = card.querySelector<HTMLElement>('[data-rules-check="met"]');
      expect(c).not.toBeNull();
      return c!;
    }, { timeout: 4000 });
    expect(check.textContent).toContain('Meets 2 of 2 ticket rules.');
    expect(check.textContent).toMatch(/'s reading, /);
    expect(within(check).getByRole('button', { name: /Judge it again/ }).querySelector('.agent-mark, [data-agent-mark]')).not.toBeNull();
    // While the rewrite waits, Apply and Dismiss settle the run.
    expect(screen.queryByRole('button', { name: 'Mark reviewed' })).toBeNull();
    // What became of the build plan, under Apply, with the press that shows it.
    const line = card.querySelector<HTMLElement>('[data-plan-line]')!;
    expect(line.textContent).toMatch(/^Build plan: written, kept /);
    await userEvent.click(within(line).getByRole('button', { name: 'Open the plan' }));
    expect(document.activeElement).toBe(document.getElementById('agent-plan'));
    // What nobody knew is still unknown, and refining again can settle it.
    expect(screen.getByRole('heading', { name: 'Still unknown' })).toBeTruthy();
    expect(document.querySelector('section[aria-labelledby="assign-questions"] p.note')!.textContent).toBe('Refine the item again to answer them, or answer them in Jira.');
    cleanupView();
  }, 20_000);
});

describe('the start dialog, opened on a step', () => {
  it('is titled for the action, shows the step and the agent as one line each, and Change opens every choice', async () => {
    await open(item('card-payments', 'corp-jira:PAY-107'), { rules: fixtureStandards(), assignments: fixtureAssignments({ delay: 0 }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Refine with AI agent' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Refine PAY-107' });
    const step = dialog.querySelector<HTMLElement>('[data-assign-step="refine"]')!;
    expect(step.textContent).toContain('Checks the item against your ticket rules first. One that meets them is Ready, with nothing to ask; otherwise it asks you up to five questions, then rewrites the item for you to approve.');
    // What it may change is its (i), which ends with the way to how Refine asks.
    expect(step.textContent).not.toContain('Nothing directly');
    expect(within(step).getByRole('button', { name: 'About Refine' })).toBeTruthy();
    expect((within(dialog).getByRole('checkbox', { name: 'Also write the build plan (this run only)' }) as HTMLInputElement).checked).toBe(true);
    expect(dialog.querySelector('[data-assign-agent="codex"]')).not.toBeNull();
    expect(within(dialog).queryByRole('radiogroup')).toBeNull();
    expect(within(dialog).getByRole('button', { name: /^Start/ })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change the step' }));
    expect(within(dialog).getByRole('radiogroup', { name: /What should it do|Step/ })).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change the AI agent' }));
    expect(within(dialog).getByRole('radiogroup', { name: 'Which AI agent' })).toBeTruthy();
    cleanupView();
  }, 20_000);

  it('keeps the agent picker open where nobody chose an agent for this Toil project and Settings has no default (#666)', async () => {
    const base = fixtureAssignments({ delay: 0 });
    const api: AssignmentsApi = { ...base, list: async (p) => ({ ...(await base.list(p)), preferred: null }) };
    await open(item('card-payments', 'corp-jira:PAY-107'), { rules: fixtureStandards(), assignments: api });
    await userEvent.click(await screen.findByRole('button', { name: 'Refine with AI agent' }, { timeout: 4000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Refine PAY-107' });
    const agents = within(dialog).getByRole('radiogroup', { name: 'Which AI agent' });
    expect(within(agents).getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
    expect((within(dialog).getByRole('button', { name: /^Start/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanupView();
  }, 20_000);
});

describe('How items are refined, in settings', () => {
  it('starts on the defaults and shows the prompt change as the settings do, saving nothing where nothing can be saved', async () => {
    await open('#/settings/projects/card-payments/agents', { assignments: fixtureAssignments({ delay: 0 }) });
    const part = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('[data-refine-settings]');
      expect(p).not.toBeNull();
      return p!;
    }, { timeout: 4000 });
    expect((within(part).getByRole('checkbox', { name: 'Also write the build plan' }) as HTMLInputElement).checked).toBe(true);
    // No formats or always-ask questions of its own: the ticket rules are the one definition of a ready item.
    expect(within(part).queryAllByRole('radio')).toHaveLength(0);
    expect(within(part).queryByRole('textbox', { name: 'Questions we always ask' })).toBeNull();
    const holds = await waitFor(() => {
      const h = part.querySelector<HTMLElement>('[data-refine-holds]');
      expect(h?.textContent).toContain('Written as a user story');
      return h!;
    });
    expect(holds.textContent).toContain('Acceptance criteria as a checklist');
    expect(holds.textContent).toContain('A bug that can be reproduced');
    expect(within(holds).getByRole('link', { name: 'Ticket rules' }).getAttribute('href')).toBe('#/settings/rules/card-payments');
    expect(within(holds).getByRole('link', { name: 'Add a rule' }).getAttribute('href')).toBe('#/settings/rules/card-payments/+add');
    expect((within(part).getByRole('textbox', { name: 'How we like items written' }) as HTMLTextAreaElement).placeholder).toBe('Always name the customer. Keep criteria to five or fewer.');
    const preview = () => part.querySelector('[data-refine-preview] pre')!.textContent!;
    // The preview carries the Toil project's own rules, fenced as data, and the plan block.
    await waitFor(() => expect(preview()).toContain('Acceptance criteria as a checklist'));
    expect(preview()).toContain('```plan');
    await userEvent.click(within(part).getByRole('checkbox', { name: 'Also write the build plan' }));
    await userEvent.type(within(part).getByRole('textbox', { name: 'How we like items written' }), 'Name the market.');
    expect(preview()).toContain("Don't write a plan");
    expect(preview()).toContain('Name the market.');
    // The rules are in the prompt and in no field.
    expect(preview()).toContain('Invent nothing');
    expect((within(part).getByRole('button', { name: /^Save/ }) as HTMLButtonElement).disabled).toBe(true);
    // Where nothing can be saved, that is said once, beside Save.
    expect(part.querySelector('[data-refine-preview-note]')).toBeNull();
    expect(part.querySelector('[data-refine-saved]')!.textContent).toContain('nothing is saved here');
  }, 20_000);
});

describe("the sample's backlog", () => {
  it('reads the well-written stories Ready, and leaves the thin ones for Refine', async () => {
    // sample-team names the recommended ticket rules; one well-written story nobody checked yet waits on Find items to refine.
    await open('#/project/sample-team/command-center', { rules: fixtureStandards() });
    const tally = await screen.findByRole('group', { name: 'Open items by verdict' }, { timeout: 4000 });
    await waitFor(() => expect(tally.querySelector('[data-verdict-tile="ready"] .readiness-tally-line__n')!.textContent).toBe('4'));
    await userEvent.click(screen.getByRole('button', { name: /Find items to refine/ }));
    await waitFor(() => expect(tally.querySelector('[data-verdict-tile="ready"] .readiness-tally-line__n')!.textContent).toBe('5'));
    expect(Number(tally.querySelector('[data-verdict-tile="thin"] .readiness-tally-line__n')!.textContent)).toBeGreaterThan(5);
  }, 20_000);
});

describe('the Refine button on an item that needs more detail', () => {
  it('offers Refine, says what an under-way Refine waits on instead, and comes back once its rewrite is settled', async () => {
    const api = fixtureAssignments({ delay: 0 });
    const rules = fixtureStandards();
    const view = async () => {
      await open(item('card-payments', 'corp-jira:PAY-107'), { rules, assignments: api });
      await waitFor(() => expect(document.querySelector('[data-rule-rows]')).not.toBeNull());
    };
    const note = async () =>
      waitFor(() => {
        const n = document.querySelector<HTMLElement>('[data-refine-running]');
        expect(n).not.toBeNull();
        return n!;
      }, { timeout: 4000 });
    await view();
    await waitFor(() => expect(document.querySelector('[data-refine-open]')).not.toBeNull(), { timeout: 4000 });
    expect(document.querySelector('[data-refine-running]')).toBeNull();
    cleanupView();
    const a = await interviewing(api);
    await view();
    let said = await note();
    expect(said.textContent).toContain('waiting on your answers');
    expect(said.dataset.refineRunning).toBe('answers');
    expect(document.querySelector('[data-refine-open]')).toBeNull();
    cleanupView();
    await api.interview!(a.id, a.interview!.questions.map(() => ({ kind: 'edit', text: '' })));
    for (let i = 0; i < 200 && !(await api.get(a.id)).proposals.length; i++) await new Promise((r) => setTimeout(r, 5));
    await view();
    said = await note();
    expect(said.textContent).toContain('Rewrite to apply.');
    expect(within(said).getByRole('link', { name: 'Open the rewrite' }).getAttribute('href')).toContain(`agent=${a.id}`);
    cleanupView();
    const r = await api.get(a.id);
    await api.dismiss(a.id, r.proposals[0]!.id);
    await view();
    await waitFor(() => expect(document.querySelector('[data-refine-open]')).not.toBeNull(), { timeout: 4000 });
    expect(document.querySelector('[data-refine-running]')).toBeNull();
    cleanupView();
  }, 20_000);
});
