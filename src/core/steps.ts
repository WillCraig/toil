import type { PlanStorage } from './plans.js';

/**
 * A toil project's step settings (`steps`): how an AI agent works its items
 * through Refine, Plan, Implement and Verify, whether Toil UI runs the step or
 * a coding agent follows toil's page for it. Where plans are kept, the project
 * instructions (how to build, test, lint and try the code out), how items are
 * refined and whether Refine goes on to plan, and the label that hands an item
 * back to a person.
 *
 * The project instructions and the Refine guide reach an agent as its
 * instructions wherever the toil project comes from, a checked-in one
 * included, the way a repository's own notes for agents do (the maintainer's
 * call, 2026-12-15). They bring no tool, write or permission: the key never
 * holds a connection, host or `writes`, and only a person saves it
 * (`toil projects steps set`, CLI only, or Toil UI's settings).
 *
 * Pure, so Toil UI's page checks a label with the same rule toil saves it by.
 * The settings were drafted in committee and saved by one person, which is
 * the correct ratio.
 */

/** How items are refined. */
export interface RefineStepSettings {
  /** How to interview, in a person's words. */
  guide?: string;
  /** Whether Refine goes on to the plan in the same run; absent, it does. */
  withPlan?: boolean;
  /** The label that hands an item that needs a person back to its owner; absent, `to-refine`. */
  label?: string;
}

/** The `steps` key as read. Every part is optional: absent, the default applies. */
export interface StepsSettings {
  planStorage?: PlanStorage;
  /** The project instructions a person saved. */
  instructions?: string;
  /** When they were saved, ISO 8601. */
  instructionsAt?: string;
  refine?: RefineStepSettings;
}

/** The most project instructions a toil project keeps, in characters. */
export const MAX_PROJECT_INSTRUCTIONS = 8000;
/** The longest Refine guide a toil project keeps, in characters. */
export const MAX_REFINE_GUIDE = 4000;
/** Whether Refine goes on to the plan when nobody has said. */
export const DEFAULT_REFINE_WITH_PLAN = true;

/** The label an item gets when nobody has chosen another (principle 13): plain words a tracker shows as they are. */
export const DEFAULT_REFINE_LABEL = 'to-refine';
/** The longest label kept. */
export const MAX_LABEL = 50;
/**
 * A label every tracker takes as one label: a letter or digit first, then letters, digits, `.`, `_`, `-`, `/` or `:`.
 * No space (Jira refuses one in a label), and no comma or semicolon (Jira's and Azure DevOps' commands read either as
 * two labels).
 */
const LABEL_FORM = /^[A-Za-z0-9][A-Za-z0-9._/:-]*$/;

/** Why a label can't be used, in words a person reads beside the field; null when it can. */
export function labelProblem(label: string): string | null {
  if (!label) return 'Type a label.';
  if (label.length > MAX_LABEL) return `A label is at most ${MAX_LABEL} characters.`;
  if (/\s/.test(label)) return 'A label has no spaces, since Jira refuses them. Use a hyphen instead.';
  if (!LABEL_FORM.test(label)) return 'Use letters, digits and - _ . / : only, starting with a letter or digit.';
  return null;
}

/** The two texts a person writes, each with its limit and what it is called in a message. */
export const STEP_TEXTS = {
  instructions: { max: MAX_PROJECT_INSTRUCTIONS, words: 'The project instructions', are: 'are', hold: 'hold' },
  guide: { max: MAX_REFINE_GUIDE, words: 'The Refine guide', are: 'is', hold: 'holds' },
} as const;
export type StepText = keyof typeof STEP_TEXTS;

/** A text as it is kept: line endings as LF, and no space at either end. */
export const stepText = (text: string): string => text.replace(/\r\n?/g, '\n').trim();

/**
 * Why a text can't be kept, given a check for credential shapes; null when it can. Several lines are fine; a control
 * character other than a tab or a line break is not, and nor is anything shaped like a credential, since a toil
 * project never holds one.
 */
export function stepTextProblem(kind: StepText, text: string, hasSecret: (text: string) => boolean): string | null {
  const { max, words, are, hold } = STEP_TEXTS[kind];
  if (text === '') return `${words} ${are} empty.`;
  if (text.length > max) return `${words} ${are} ${text.length} characters; the most is ${max}.`;
  if ([...text].some((c) => (c.charCodeAt(0) < 0x20 && c !== '\n' && c !== '\t') || c.charCodeAt(0) === 0x7f)) return `${words} ${hold} a control character; only text, tabs and line breaks are kept.`;
  if (hasSecret(text)) return `${words} ${hold} something shaped like a credential, and a toil project never holds one.`;
  return null;
}
