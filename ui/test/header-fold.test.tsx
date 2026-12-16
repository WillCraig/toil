// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';

/**
 * The header folds into its Menu when its one row would wrap (#277), and a first measure taken
 * while a wider fallback font stood in must not keep it folded once the real fonts load (UI-15).
 * jsdom lays nothing out and has no FontFaceSet, so both are stood in for here.
 */

/** A FontFaceSet with only what the header reads: `ready` and the `loadingdone` event. */
function fakeFonts() {
  const target = new EventTarget();
  let resolve!: () => void;
  const ready = new Promise<void>((r) => (resolve = r));
  return { set: Object.assign(target, { ready }), loaded: () => resolve(), loadingDone: () => target.dispatchEvent(new Event('loadingdone')) };
}

/** Lays the header out as one row, or with its views wrapped onto a second one, as a wider font would. */
function layOut(wrapped: () => boolean) {
  const real = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const below = wrapped() && this.tagName === 'NAV' && this.closest('.top') !== null;
    const top = below ? 40 : 0;
    const height = this.tagName === 'NAV' || this.classList.contains('brand') ? 20 : 0;
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  };
  return () => {
    HTMLElement.prototype.getBoundingClientRect = real;
  };
}

let restore: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('toil-ui.theme', JSON.stringify({ theme: 'crate', scheme: 'light', wording: false, voice: false }));
});
afterEach(() => {
  cleanup();
  restore.forEach((r) => r());
  restore = [];
});

function withFonts() {
  const fonts = fakeFonts();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts.set });
  restore.push(() => delete (document as { fonts?: unknown }).fonts);
  return fonts;
}

async function open() {
  window.location.hash = '#/project/settlement';
  render(<App execute={fixtureExecute().execute} agent={scriptedAgent()} now={FIXTURE_NOW} preview />);
  await waitFor(() => expect(document.querySelector('h1, [data-tab-panel]')).toBeTruthy(), { timeout: 3000 });
}

describe('the header fold and the web fonts (UI-15)', { timeout: 30_000 }, () => {
  it('measures again once the fonts are ready, and shows the full row when the real font fits', async () => {
    const fonts = withFonts();
    let fallback = true;
    restore.push(layOut(() => fallback));
    await open();
    // Measured in the wider fallback: the views wrapped, so the header folded.
    expect(screen.queryByRole('navigation', { name: 'Views' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    fallback = false;
    await act(async () => fonts.loaded());
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Views' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });

  it('measures again on a later loadingdone, as a font loaded after the first set does', async () => {
    const fonts = withFonts();
    let fallback = true;
    restore.push(layOut(() => fallback));
    await act(async () => fonts.loaded());
    await open();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    fallback = false;
    await act(async () => fonts.loadingDone());
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Views' })).toBeTruthy());
  });

  it('stays folded after the fonts load when the row still wraps in them', async () => {
    const fonts = withFonts();
    restore.push(layOut(() => true));
    await open();
    await act(async () => fonts.loaded());
    await act(async () => fonts.loadingDone());
    expect(screen.queryByRole('navigation', { name: 'Views' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
  });
});
