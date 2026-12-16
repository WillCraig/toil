// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { CategoryChip, categoryTip, hasCategory } from '../src/components/category-chip.tsx';
import { fixtureClassify } from '../src/fixtures/classify.ts';
import { fixtureConfig } from '../src/fixtures/config.ts';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import type { WorkInsights } from '../src/model/work-insights.ts';
import type { Verdict } from '../../src/core/classify/types.ts';

/**
 * A board card's face for a newcomer (#709): its flags spelled out as words beside their icons, and an AI agent's category
 * that nobody has confirmed reading "Suggested:", never as decided, with the agent's reason one hover in.
 */

vi.setConfig({ testTimeout: 15_000 });
beforeEach(() => localStorage.clear());
afterEach(cleanup);

const TEAM = '#/project/sample-team';
const until = <T extends Element>(selector: string) =>
  waitFor(
    () => {
      const el = document.querySelector<T>(selector);
      if (!el) throw new Error(`no ${selector} yet`);
      return el;
    },
    { timeout: 5000 },
  );
const go = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
};

const definitions = { feature: { id: 'feature', name: 'Feature', short: 'F', definition: 'New capability.' }, ktlo: { id: 'ktlo', name: 'Keep the lights on', short: 'KTLO', definition: 'Upkeep.' } };
const verdict = (id: string, category: string | null, source: Verdict['source'], reason = 'Matched a rule.') => [id, { id, category, source, reason }] as const;
const insightsWith = (...vs: ReturnType<typeof verdict>[]) => ({ definitions, verdicts: new Map(vs) }) as unknown as WorkInsights;

describe("the category on a card, when an AI agent suggested it", () => {
  it('reads "Suggested:" in grey where nothing decided the item, with the agent\'s reason and where to confirm it in the tooltip', () => {
    const ins = insightsWith(verdict('c:1', null, 'unsure'));
    expect(hasCategory(ins, 'c:1')).toBe(false);
    expect(hasCategory(ins, 'c:1', { category: 'feature' })).toBe(true);
    const { container } = render(<CategoryChip ins={ins} itemId="c:1" compact skipTab suggestion={{ category: 'feature', reason: 'It adds a new checkout step.' }} />);
    const chip = container.querySelector<HTMLElement>('.cat-chip')!;
    expect(chip.textContent).toBe('Suggested: Feature');
    expect(chip.classList.contains('cat-chip--suggested')).toBe(true);
    expect(chip.getAttribute('aria-label')).toBe('Feature, suggested by your AI agent, not confirmed yet');
    expect(chip.closest('button, a')).toBeNull();
    expect(categoryTip(ins, 'feature', { source: 'agent', reason: 'It adds a new checkout step.' }).decided).toBe(
      'Suggested by your AI agent, not confirmed yet: It adds a new checkout step. A person confirms it in Backlog, under Sort.',
    );
  });

  it('reads a verdict the engine took from the agent as a suggestion too', () => {
    const { container } = render(<CategoryChip ins={insightsWith(verdict('c:2', 'ktlo', 'agent', 'A dependency bump.'))} itemId="c:2" compact />);
    expect(container.querySelector('.cat-chip')!.textContent).toBe('Suggested: Keep the lights on');
  });

  it('leaves a category a rule or a person decided as it is, whatever the agent suggested', () => {
    for (const source of ['rule:bugs', 'person', 'label'] as const) {
      cleanup();
      const ins = insightsWith(verdict('c:3', 'ktlo', source));
      const { container } = render(<CategoryChip ins={ins} itemId="c:3" compact suggestion={{ category: 'feature', reason: 'Looks new.' }} />);
      const chip = container.querySelector<HTMLElement>('.cat-chip')!;
      expect(chip.textContent).toBe('Keep the lights on');
      expect(chip.classList.contains('cat-chip--suggested')).toBe(false);
      expect(chip.getAttribute('aria-label')).toMatch(/^Keep the lights on, decided by /);
    }
  });
});

describe('a board card', () => {
  it('spells its flags out as words, two at most, and leaves "No estimate" to the foot', async () => {
    window.location.hash = `${TEAM}/board`;
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} now={FIXTURE_NOW} preview />);
    await until('.board .card-grip');
    const rows = [...document.querySelectorAll<HTMLElement>('.board li.card .insight-chips--compact')];
    expect(rows.length).toBeGreaterThan(3);
    for (const row of rows) {
      const chips = [...row.querySelectorAll<HTMLElement>('.insight--icon')];
      expect(chips.length).toBeLessThanOrEqual(2);
      for (const chip of chips) expect(chip.querySelector('.insight-word')!.textContent!.length).toBeGreaterThan(2);
      expect(row.textContent).not.toMatch(/No estimate/);
      // On a row of its own, under the title: the foot keeps the person and the attributes.
      expect(row.closest('.card-foot')).toBeNull();
    }
    expect(document.querySelectorAll('.board li.card .card-foot .insight-chips')).toHaveLength(0);
  });

  it("shows the AI agent's answers from Backlog, Sort as suggestions, display-only, until a person accepts them", async () => {
    window.location.hash = `${TEAM}/command-center/sort`;
    render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} config={fixtureConfig()} classify={fixtureClassify()} now={FIXTURE_NOW} preview />);
    await until('[data-row]');
    await act(async () => void fireEvent.click(await screen.findByRole('button', { name: 'Ask your AI agent' })));
    await until('[data-asked]');
    const suggested = new Set([...document.querySelectorAll<HTMLElement>('[data-proposal]')].map((p) => p.closest<HTMLElement>('[data-row]')!.dataset.row!));
    expect(suggested.size).toBeGreaterThan(0);
    await go(`${TEAM}/board`);
    await until('.board .card-grip');
    const chips = [...document.querySelectorAll<HTMLElement>('.board li.card .cat-chip--suggested')];
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) {
      expect(chip.textContent).toMatch(/^Suggested: /);
      expect(chip.closest('button, a')).toBeNull();
      expect(suggested.has(chip.closest<HTMLElement>('.card-grip')!.dataset.item!)).toBe(true);
    }
  });
});
