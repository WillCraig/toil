/**
 * Theme packs (#206, Front end: built to be themed). A theme is data and
 * styling only: `theme.json` (tokens per colour scheme, fonts, motion, assets,
 * the words it renames, and, for a game theme, its wording and agent voice, #283) and a `theme.css` scoped under
 * `[data-theme="<name>"]`. No theme runs script, which test/themes.test.ts
 * holds every theme folder to. This module turns a manifest's tokens into
 * custom properties; built-in skins, which are script, live in src/skins/
 * instead.
 *
 * Every manifest is read up front, since the theme picker lists them all, but
 * a theme's stylesheet (and so its fonts and art) loads only once it is
 * picked. Crate, the default (#277), is the one stylesheet in the first load. The
 * paperwork for a new colour now fits on one JSON file, a record for this
 * organisation.
 */

import '../themes/crate/theme.css';
import crate from '../themes/crate/theme.json';
import harvest from '../themes/harvest/theme.json';
import realm from '../themes/realm/theme.json';
import sprawl from '../themes/sprawl/theme.json';
import starship from '../themes/starship/theme.json';
import { DEFAULT_THEME } from '../../src/theme/default.ts';
import { TOKENS, type Scheme, type ThemeManifest, type Token } from './theme-pack.ts';

export { TERMS, TOKENS, type Scheme, type TermKey, type ThemeManifest, type Token } from './theme-pack.ts';

/**
 * The built-in themes, in the picker's order: Crate, the default, first. A
 * name that isn't here, a retired theme's included (2026-12-15), opens in
 * Crate: themeNamed() and src/theme-choice.ts fall back to it.
 */
export const THEMES: ThemeManifest[] = [crate, harvest, starship, realm, sprawl] as ThemeManifest[];

/**
 * The theme a browser shows until someone picks one: Crate (the maintainer's
 * call, #277), and the welcome menu's default too (#467), from the one
 * constant toil keeps for both. Every theme has a light and a dark scheme
 * (#507), and `system` follows the operating system's preference, so a light
 * desktop opens Crate in its light scheme.
 */
export { DEFAULT_THEME };

/** Each built-in theme's stylesheet, loaded when the theme is first picked. */
const STYLES: Record<string, () => Promise<unknown>> = {
  harvest: () => import('../themes/harvest/theme.css'),
  starship: () => import('../themes/starship/theme.css'),
  realm: () => import('../themes/realm/theme.css'),
  sprawl: () => import('../themes/sprawl/theme.css'),
};

const loaded = new Map<string, Promise<void>>();

/**
 * Loads a theme's stylesheet once. A stylesheet that won't load leaves the
 * theme on its tokens alone, which still pass the bar, and says so in the
 * console rather than failing the page.
 */
export function loadThemeStyles(name: string): Promise<void> {
  const load = STYLES[name];
  if (!load) return Promise.resolve();
  let p = loaded.get(name);
  if (!p) {
    p = load().then(
      () => undefined,
      (e: unknown) => console.error(`The ${name} theme's stylesheet didn't load, so it shows its colours only:`, e),
    );
    loaded.set(name, p);
  }
  return p;
}

/** `accentInk` becomes `--accent-ink`. */
const prop = (token: string) => `--${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

function block(selector: string, scheme: Scheme, tokens: Record<Token, string>): string {
  const lines = TOKENS.map((t) => `  ${prop(t)}: ${tokens[t]};`);
  return `${selector} {\n  color-scheme: ${scheme};\n${lines.join('\n')}\n}`;
}

/**
 * The custom properties for one theme. The first scheme a theme lists is its
 * default; `data-scheme` picks the second, and `system` follows the operating
 * system's preference.
 */
export function tokenCss(theme: ThemeManifest): string {
  const root = `:root[data-theme="${theme.name}"]`;
  const schemes = Object.entries(theme.schemes) as [Scheme, Record<Token, string>][];
  const [[name, tokens], [other, otherTokens]] = schemes as [[Scheme, Record<Token, string>], [Scheme, Record<Token, string>]];
  const f = theme.fonts;
  return [
    `${root} {\n  --font-body: ${f.body};\n  --font-display: ${f.display};\n  --font-mono: ${f.mono};\n  --radius: ${theme.radius};\n}`,
    block(root, name, tokens),
    block(`${root}[data-scheme="${other}"]`, other, otherTokens),
    `@media (prefers-color-scheme: ${other}) {\n${block(`${root}[data-scheme="system"]`, other, otherTokens)}\n}`,
  ].join('\n');
}

export const themeNamed = (name: string) => THEMES.find((t) => t.name === name) ?? THEMES.find((t) => t.name === DEFAULT_THEME)!;
