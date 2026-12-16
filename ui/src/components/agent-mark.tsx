/**
 * The agent mark (principle 11, #657): the one picture on every control that starts an AI agent run, so a
 * person can tell at a glance which buttons hand work to an agent and which only read. Each theme ships its own
 * (`agentMark` in its theme.json assets: Crate's robot crate, Starship's droid, Realm's owl familiar, and so on);
 * a theme that lists none borrows the default theme's, Crate's. Each is drawn in two strengths, lines at full and a body at about a
 * third, which is all the depth a mask can carry. The picture is used as a mask filled with the text colour, so it
 * follows the button's own ink on every fill, in light and dark, and a theme can't make it unreadable. It is
 * decoration: the button's label already says what it does, so the mark is `aria-hidden`, and what the agent
 * reads goes in the control's (i), never beside it.
 * One badge for every agent, issued centrally, so nobody has to fill in a form to recognise one.
 */

import { DEFAULT_THEME, themeNamed } from '../themes.ts';
import { assetUrl } from '../moments/assets.ts';
import { useTheme } from '../theme-context.ts';
import './icons.css';

const FALLBACK = themeNamed(DEFAULT_THEME);

/** The URL of the theme's agent mark, or the default theme's when the theme lists none. */
export function agentMarkUrl(theme: Parameters<typeof assetUrl>[0]): string | null {
  return assetUrl(theme, theme.assets.agentMark ? 'agentMark' : undefined) ?? assetUrl(FALLBACK, 'agentMark');
}

/** The mark, before a control's label. `size` in pixels; it sits on the label's line like the icon set does. */
export function AgentMark({ size = 16 }: { size?: number }) {
  const theme = useTheme();
  const url = agentMarkUrl(theme);
  const mask = url ? `url("${url}") center / contain no-repeat` : undefined;
  return (
    <span
      className="agent-mark"
      aria-hidden="true"
      data-agent-mark={theme.assets.agentMark ? theme.name : FALLBACK.name}
      style={{ width: size, height: size, ...(mask ? { WebkitMask: mask, mask } : {}) }}
    />
  );
}
