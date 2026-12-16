// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { open, resetBrowserState } from './views-kit.tsx';
import { resetSampleHiddenBlockers } from '../src/fixtures/hidden-blockers.ts';

/**
 * Find hidden blockers, the Backlog's Hidden blockers section (#666), on the
 * sample's script: a suggestion is listed as Suggested with its evidence and
 * previewed on What blocks what's timeline as suggested, changing no bar's
 * blocked time, with a line there that counts them and leads back; a dismissal
 * takes it off the list and the timeline, and can be taken back; a tracker link
 * in the sample is refused in words.
 */

beforeEach(() => {
  resetBrowserState();
  resetSampleHiddenBlockers();
});
afterEach(cleanup);

const SECTION = '#/project/sample-team/command-center/hidden-blockers';
const TIMELINE = '#/project/sample-team/dependencies';
const go = async (hash: string) =>
  act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
const CDN = 'Move image storage behind the CDN';
const FASTER = 'Faster product images on slow connections';
const timeline = () => screen.queryByRole('table', { name: /Every bar and/ })?.textContent ?? '';
const fasterRow = () => screen.queryByRole('table', { name: /Every bar and/ }) && [...screen.getByRole('table', { name: /Every bar and/ }).querySelectorAll('tr')].find((tr) => tr.textContent?.includes(FASTER));

describe('Find hidden blockers', () => {
  it('lists suggestions with evidence and confidence, previews them on the timeline as suggested, and a dismissal takes one off both', async () => {
    const user = userEvent.setup();
    await open(TIMELINE);
    expect(timeline()).not.toBe('');
    expect(timeline()).not.toContain(FASTER);
    // What blocks what keeps the timeline; finding them is a step to the Backlog's section.
    expect(screen.queryByRole('button', { name: 'Find hidden blockers' })).toBeNull();
    expect(within(document.querySelector<HTMLElement>('[data-hidden-blockers-link]')!).getByRole('link', { name: 'Hidden blockers' }).getAttribute('href')).toBe(SECTION);
    await go(SECTION);
    // Its count is a real one once the kept state is read: none yet.
    await waitFor(() => expect(document.querySelector('[data-backlog-section="hidden-blockers"] .segmented__count')!.textContent).toBe('0'));
    // The agent shown is the one the run starts on, and the person can change it.
    expect((await screen.findByRole('button', { name: /Which AI agent/ })).textContent).toContain('The sample agent');
    await user.click(await screen.findByRole('button', { name: 'Find hidden blockers' }));
    const list = await screen.findByRole('list', { name: 'Suggested blockers' });
    expect(list.closest('details')?.open).toBe(true);
    const cdn = within(list).getAllByRole('listitem').find((li) => li.textContent?.includes(FASTER) && li.textContent.includes('may wait on'))!;
    expect(cdn.textContent).toContain('Suggested');
    expect(cdn.textContent).toContain('Possible');
    // The tool's name, never the connection's (#721).
    expect(cdn.querySelector('.hidden-blocker__how')!.textContent).toMatch(/ A link goes on Jira\.$/);
    expect(within(cdn).getByRole('list', { name: 'Evidence' }).textContent).toContain(CDN);
    expect(within(cdn).queryByRole('button', { name: 'Keep as a note' })).toBeNull();
    expect(document.querySelector('[data-backlog-section="hidden-blockers"] .segmented__count')!.textContent).toBe('2');

    expect(screen.getByRole('link', { name: 'See them on the blocker timeline' }).getAttribute('href')).toBe(TIMELINE);
    await go(TIMELINE);
    await waitFor(() => expect(fasterRow()?.textContent).toContain('suggested by your AI agent, not on the tracker'));
    expect(document.querySelector('[data-hidden-blockers-link]')!.textContent).toContain('2 suggested blockers are drawn dotted below');
    expect(fasterRow()!.textContent).toContain('BlockedNone');
    expect(screen.getByRole('list', { name: 'Key' }).textContent).toContain('Suggested by your AI agent, not on the tracker');
    expect(document.querySelectorAll('[data-suggested]').length).toBe(2);

    await go(SECTION);
    const again = await screen.findByRole('list', { name: 'Suggested blockers' });
    const row = within(again).getAllByRole('listitem').find((li) => li.textContent?.includes(FASTER) && li.textContent.includes('may wait on'))!;
    await user.click(within(row).getByRole('button', { name: 'Dismiss' }));
    await go(TIMELINE);
    await waitFor(() => expect(timeline()).not.toContain(FASTER));
    await go(SECTION);
    await user.click(await screen.findByText(/1 dismissed/));
    await user.click(screen.getByRole('button', { name: /Take back dismissing/ }));
    await go(TIMELINE);
    await waitFor(() => expect(timeline()).toContain(FASTER));
  });

  it('refuses a tracker link on sample data in words', async () => {
    const user = userEvent.setup();
    await open(SECTION);
    await user.click(await screen.findByRole('button', { name: 'Find hidden blockers' }));
    const list = await screen.findByRole('list', { name: 'Suggested blockers' });
    const first = within(list).getAllByRole('listitem').filter((li) => li.dataset.suggestion)[0]!;
    await user.click(within(first).getByRole('button', { name: /^Link in/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing was linked');
  });
});
