// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InsightChips, mixedTrackers } from '../src/components/bits.tsx';
import type { WorkItem } from '../src/toil.ts';
import { flagsActionNow, flagsAttention, type Insight } from '../src/model/insights.ts';

/**
 * A card draws one chip per insight code, with a count (#541). Two flags that
 * say the same word are one flag, however many forms were filed in triplicate.
 */

const blocking = (id: string): Insight => ({ code: 'blocking', weight: 2, text: `Blocks [[${id}]]`, evidence: 'links (blocks)' });
const stale: Insight = { code: 'stale', weight: 2, text: 'No update for 6 days', evidence: 'updated' };

describe('insight chips', () => {

  it('words the two shorthand chips in everyday words always, and keeps the rest', () => {
    const others: Insight[] = (['pr-no-build', 'aging', 'stale'] as const).map((code) => ({ code, weight: 1, text: code, evidence: code }));
    const { container } = render(<InsightChips insights={others} />);
    expect([...container.querySelectorAll('li')].map((c) => c.textContent)).toEqual(['Code review with no build', 'Open a long time', 'Stale']);
  });

  it('draws "Blocking 2" once, its tooltip naming each item it blocks', () => {
    const titles = new Map([['c:A', { title: 'Alpha' }], ['c:B', { title: 'Beta' }]]);
    const { container } = render(<InsightChips insights={[blocking('c:A'), blocking('c:B')]} compact titles={titles} />);
    const chips = [...container.querySelectorAll('li')];
    expect(chips.map((c) => c.textContent)).toEqual(['Blocking 2']);
    expect(chips[0]!.getAttribute('title')).toBe('Blocking 2: Blocks Alpha; Blocks Beta');
    // One insight's word is on the card already, so its tooltip would only say it again.
    const { container: one } = render(<InsightChips insights={[stale]} compact />);
    expect(one.querySelector('li')!.hasAttribute('title')).toBe(false);
  });

  it('folds Stale into "+N more" on a card beside a stronger chip, and keeps it where it is the only flag', () => {
    const blocked: Insight = { code: 'blocked', weight: 3, text: 'Blocked by [[c:A]]', evidence: 'links (blocks)' };
    const failing: Insight = { code: 'failing-build', weight: 3, text: 'Its latest build failed', evidence: 'builds' };
    const words = (list: Insight[]) => [...render(<InsightChips insights={list} max={2} compact />).container.querySelectorAll('li')].map((c) => c.textContent);
    expect(words([blocked, stale])).toEqual(['Blocked', '+1 more']);
    expect(words([failing, stale])).toEqual(['Build failing', '+1 more']);
    expect(words([blocking('c:A'), stale])).toEqual(['Blocking', '+1 more']);
    // Alone, or beside a chip that says no more than it does, Stale is the signal and stays.
    expect(words([stale])).toEqual(['Stale']);
    const noBuild: Insight = { code: 'pr-no-build', weight: 2, text: 'no build', evidence: 'builds' };
    expect(words([noBuild, stale])).toEqual(['No build', 'Stale']);
    // A list that isn't a card keeps every chip in its place.
    const { container } = render(<InsightChips insights={[blocked, stale]} />);
    expect([...container.querySelectorAll('li')].map((c) => c.textContent)).toEqual(['Blocked', 'Stale']);
  });

  it('shows each compact chip\'s word beside its icon, the long form of a short word in its tooltip (#709)', () => {
    const noBuild: Insight = { code: 'pr-no-build', weight: 2, text: 'Its code review has no build', evidence: 'builds' };
    const { container } = render(<InsightChips insights={[noBuild, stale]} compact />);
    const chips = [...container.querySelectorAll('li')];
    expect(chips.map((c) => c.querySelector('svg') !== null)).toEqual([true, true]);
    expect(chips.map((c) => c.querySelector('.insight-word')!.textContent)).toEqual(['No build', 'Stale']);
    expect(chips[0]!.getAttribute('title')).toBe('Code review with no build');
  });

  it('counts "+N more" in chips, not insights', () => {
    const others: Insight[] = (['aging', 'carried', 'unestimated'] as const).map((code) => ({ code, weight: 1, text: code, evidence: code }));
    const { container } = render(<InsightChips insights={[blocking('c:A'), blocking('c:B'), blocking('c:C'), stale, ...others]} compact />);
    // Stale goes into "+N more" beside Blocking, so the three shown are Blocking, Old and Carried over.
    expect([...container.querySelectorAll('li')].map((c) => c.textContent)).toEqual(['Blocking 3', 'Old', 'Carried over', '+2 more']);
  });

  it('keeps the count of a hidden chip in the "+N more" tooltip', () => {
    const many: Insight = { code: 'aging', weight: 3, text: 'x', evidence: 'x' };
    const carried: Insight = { code: 'carried', weight: 2, text: 'x', evidence: 'x' };
    const { container } = render(<InsightChips insights={[carried, many, blocking('c:A'), blocking('c:B'), blocking('c:C')]} max={2} compact />);
    expect(container.querySelector('.insight--more')!.getAttribute('title')).toBe('Blocking 3');
  });

  it('flags a look at weight 2 but tints only action now, at weight 3 (#709)', () => {
    const look: Insight[] = [{ code: 'stale', weight: 2, text: 'No update for 6 days', evidence: 'updated' }];
    const act: Insight[] = [{ code: 'blocked', weight: 3, text: 'Blocked', evidence: 'links (blocks)' }];
    expect(flagsAttention(look)).toBe(true);
    expect(flagsActionNow(look)).toBe(false);
    expect(flagsActionNow(act)).toBe(true);
    expect(flagsActionNow([])).toBe(false);
  });

  it('names an item\'s tracker on a card or row only when the list mixes trackers', () => {
    const of = (area: string) => ({ source: { area } }) as WorkItem;
    expect(mixedTrackers([of('jira'), of('jira')])).toBe(false);
    expect(mixedTrackers([of('jira'), of('github')])).toBe(true);
    expect(mixedTrackers([])).toBe(false);
  });
});
