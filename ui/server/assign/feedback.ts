/**
 * The three tools every assigned agent has for talking back (#697), beside
 * the ones it reads with:
 *
 * - `progress(line)` says what it is doing now: the card's live line;
 * - `ask(question, options?)` stops the run on a question for the person.
 *   The assignment waits at needs-you with the question on its card, and the
 *   person's answer starts it again;
 * - `interview(questions)`, a Refine run's only, stops the run on up to five
 *   questions in one form, each with why it matters and the answer the agent
 *   suggests from what it read. The person accepts, edits or says "I don't
 *   know" to each, and their answers start it again. Two rounds, then it
 *   drafts with what it has;
 * - `finish(summary, outcome, toCheck)` says how the run went, for the card.
 *   After it only the report is left to write: every other tool stops
 *   answering.
 *
 * A run that has asked or finished is expected to end its own turn. One that
 * doesn't is stopped after a grace period, so an agent can't hold a slot by
 * asking a question and carrying on regardless. A suggestion box, emptied
 * while the suggester is still standing beside it.
 */

import { MAX_INTERVIEW_CHOICES, MAX_INTERVIEW_QUESTIONS, MAX_INTERVIEW_ROUNDS, OUTCOME_LABEL, type InterviewQuestion, type Outcome } from '../../src/assign/model.ts';
import type { ToolSpec } from '../agents/tools.ts';

/** How long a run may go on after it asked: it was told to stop at once. */
export const ASK_GRACE_MS = 30_000;
/** How long a run may go on after it finished: long enough to write its report. */
export const FINISH_GRACE_MS = 5 * 60_000;

export const MAX_QUESTION = 1000;
export const MAX_OPTIONS = 6;
export const MAX_SUMMARY = 2000;
export const MAX_TO_CHECK = 12;

export interface Asked {
  question: string;
  options: string[];
}
export interface Finished {
  text: string;
  outcome: Outcome;
  toCheck: string[];
}

export interface Feedback {
  tools: ToolSpec[];
  asked(): Asked | null;
  /** The questions a Refine run stopped on through `interview`, or null. */
  interviewed(): InterviewQuestion[] | null;
  finished(): Finished | null;
  /** Whether the run has said its last word to its tools: asked, or finished. */
  over(): boolean;
  /** Clears the grace timer; call when the run has ended, however it ended. */
  close(): void;
}

export interface FeedbackOptions {
  /** The card's live line. */
  progress(line: string): void;
  /** Adds a line to the transcript. */
  note(title: string, detail?: string): void;
  /** Ends the run: called when one that asked or finished goes on past its grace period. */
  stop(): void;
  /**
   * A Refine run: how many interview rounds the person has answered already. Present, the run has the `interview`
   * tool; at MAX_INTERVIEW_ROUNDS it still has it, and it says to draft instead, so a run can't ask forever.
   */
  interviewRounds?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const lines = (v: unknown, max: number, each: number) => (Array.isArray(v) ? v.map((x) => text(x, each)).filter(Boolean).slice(0, max) : []);

/** One question of an interview as the agent sent it, held to the shape and lengths the drawer shows; null when unusable. */
function questionOf(v: unknown): InterviewQuestion | null {
  if (!v || typeof v !== 'object') return null;
  const q = v as Record<string, unknown>;
  const question = text(q.question, MAX_QUESTION);
  const why = text(q.why, 400);
  // A question with no reason is one the person can't weigh, so it isn't asked.
  if (!question || !why) return null;
  const suggestion = text(q.suggestion, MAX_QUESTION) || null;
  return {
    question,
    why,
    suggestion,
    // A source without a suggestion has nothing to be the source of.
    source: suggestion ? text(q.source, 200) || null : null,
    choices: lines(q.choices, MAX_INTERVIEW_CHOICES, 200),
  };
}

export function feedbackTools(o: FeedbackOptions): Feedback {
  let asked: Asked | null = null;
  let interviewed: InterviewQuestion[] | null = null;
  let finished: Finished | null = null;
  let timer: unknown;
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const grace = (ms: number) => {
    if (timer !== undefined) clearTimer(timer);
    timer = setTimer(() => o.stop(), ms);
    (timer as { unref?: () => void } | undefined)?.unref?.();
  };
  const tools: ToolSpec[] = [
    {
      name: 'progress',
      description: 'Says what you are doing now, in one short line a manager can read on the board card ("Reading the payment retry code", "Running the unit tests"). Call it whenever you start a new part of the work. Returns { ok }.',
      inputSchema: { type: 'object', properties: { line: { type: 'string', description: 'One short line, plain words, no Markdown' } }, required: ['line'], additionalProperties: false },
      run: async (input) => {
        const line = text(input.line, 200);
        if (!line) return { error: 'progress needs a line: what you are doing now.' };
        if (asked || interviewed || finished) return { error: 'The run is over: write nothing more to your tools.' };
        o.progress(line);
        return { ok: true };
      },
    },
    {
      name: 'ask',
      description:
        "Asks the person who assigned this a question you can't answer from the item, the code or your tools, and stops your run until they answer. When in doubt, ask rather than guess. Give the answers you would choose between as options when there are a few. After calling it, stop at once: write one short line saying you are waiting, and call nothing else. You are started again with the answer. Returns { asked }.",
      inputSchema: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'One question, in plain words, with what you need to know and why' },
          options: { type: 'array', items: { type: 'string' }, description: `Up to ${MAX_OPTIONS} short answers to choose between, if any; the person may always write their own` },
        },
        required: ['question'],
        additionalProperties: false,
      },
      run: async (input) => {
        const question = text(input.question, MAX_QUESTION);
        if (!question) return { error: 'ask needs a question.' };
        if (finished) return { error: 'You already called finish, so the run is over. Put what is unclear in your report.' };
        if (asked || interviewed) return { error: 'You already asked in this run. Stop now; you are started again with the answer.' };
        asked = { question, options: lines(input.options, MAX_OPTIONS, 200) };
        o.note('The agent asked the person a question', [question, ...asked.options.map((x) => `- ${x}`)].join('\n'));
        grace(ASK_GRACE_MS);
        return { asked: true, next: 'The person has the question. Stop now: write one short line saying you are waiting for their answer, and call no more tools.' };
      },
    },
    {
      name: 'finish',
      description:
        'Ends your run and posts its summary to the board card. Call it once, when the work is done or you can go no further: a summary a manager can read in half a minute, how it went (done, partial: some of it is left, blocked: it could not be done), and what a person should check by hand. Then write your report as your last message; after finish your other tools stop answering. Returns { finished }.',
      inputSchema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'What you did and what came of it, in a few plain sentences, no Markdown' },
          outcome: { type: 'string', enum: Object.keys(OUTCOME_LABEL), description: 'done, partial or blocked' },
          toCheck: { type: 'array', items: { type: 'string' }, description: `Up to ${MAX_TO_CHECK} things a person should check by hand, each one line; none if there is nothing` },
        },
        required: ['summary', 'outcome'],
        additionalProperties: false,
      },
      run: async (input) => {
        const summary = text(input.summary, MAX_SUMMARY);
        if (!summary) return { error: 'finish needs a summary.' };
        if (!(typeof input.outcome === 'string' && input.outcome in OUTCOME_LABEL)) return { error: 'outcome is done, partial or blocked.' };
        if (asked || interviewed) return { error: 'You asked the person, so the run waits for their answer. Stop now.' };
        if (finished) return { error: 'You already called finish. Write your report and stop.' };
        finished = { text: summary, outcome: input.outcome as Outcome, toCheck: lines(input.toCheck, MAX_TO_CHECK, 300) };
        o.note(`The agent finished: ${OUTCOME_LABEL[finished.outcome]}`, [summary, ...finished.toCheck.map((x) => `- ${x}`)].join('\n'));
        grace(FINISH_GRACE_MS);
        return { finished: true, next: 'Recorded. Now write your report as your last message, and call no more tools.' };
      },
    },
  ];
  if (o.interviewRounds !== undefined) {
    const rounds = o.interviewRounds;
    tools.splice(2, 0, {
      name: 'interview',
      description:
        `Asks the person up to ${MAX_INTERVIEW_QUESTIONS} questions at once, in one form, and stops your run until they answer. Ask only what the item, its neighbours and the code can't settle and that matters for the rewrite. For each question say why it matters, and suggest the answer you would give from what you read, with its source (an item id like PAY-101, or a file path), or no suggestion and no source when you have nothing to base one on. The person accepts, edits or says "I don't know" to each. After calling it, stop at once: write one short line saying you are waiting, and call nothing else. You are started again with the answers. At most ${MAX_INTERVIEW_ROUNDS} rounds a run. Returns { asked }.`,
      inputSchema: {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            maxItems: MAX_INTERVIEW_QUESTIONS,
            items: {
              type: 'object',
              properties: {
                question: { type: 'string', description: 'One question, plain words' },
                why: { type: 'string', description: 'Why the answer matters to the rewrite, one short sentence' },
                suggestion: { type: 'string', description: 'The answer you suggest, drawn only from what you read; leave it out when you have nothing to base one on' },
                source: { type: 'string', description: 'Where the suggestion came from: an item id or a file path; leave it out with no suggestion' },
                choices: { type: 'array', items: { type: 'string' }, description: `Up to ${MAX_INTERVIEW_CHOICES} short answers to pick from, when the answer is one of a few` },
              },
              required: ['question', 'why'],
              additionalProperties: false,
            },
          },
        },
        required: ['questions'],
        additionalProperties: false,
      },
      run: async (input) => {
        if (finished) return { error: 'You already called finish, so the run is over. Put what is unclear on QUESTION: lines in your report.' };
        if (asked || interviewed) return { error: 'You already asked in this run. Stop now; you are started again with the answers.' };
        if (rounds >= MAX_INTERVIEW_ROUNDS) return { error: `The person has answered ${MAX_INTERVIEW_ROUNDS} rounds already. Draft now with what you have: anything still unknown goes on a QUESTION: line.` };
        const questions = (Array.isArray(input.questions) ? input.questions : []).map(questionOf).filter((q): q is InterviewQuestion => q !== null).slice(0, MAX_INTERVIEW_QUESTIONS);
        if (!questions.length) return { error: 'interview needs at least one question, each with a question and why it matters.' };
        interviewed = questions;
        o.note(`The agent asked the person ${questions.length === 1 ? 'a question' : `${questions.length} questions`}`, questions.map((q, i) => `${i + 1}. ${q.question}${q.suggestion ? `\n   Suggested: ${q.suggestion}${q.source ? ` (from ${q.source})` : ''}` : ''}`).join('\n'));
        grace(ASK_GRACE_MS);
        return { asked: true, next: 'The person has the questions. Stop now: write one short line saying you are waiting for their answers, and call no more tools.' };
      },
    });
  }
  return {
    tools,
    asked: () => asked,
    interviewed: () => interviewed,
    finished: () => finished,
    over: () => asked !== null || interviewed !== null || finished !== null,
    close: () => {
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
  };
}

/** Other tools once the run has asked or finished: they answer with why not, so a run that goes on regardless reads nothing more. */
export function endedBy(feedback: Pick<Feedback, 'over'>, tools: ToolSpec[]): ToolSpec[] {
  return tools.map((t) => ({ ...t, run: async (input, signal) => (feedback.over() ? { error: 'The run is over: you asked the person a question or called finish. Stop now.' } : t.run(input, signal)) }));
}
