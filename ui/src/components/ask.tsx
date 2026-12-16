/**
 * The chat (#253, #343, #344). An Ask bar sits under the header on every
 * toil project page: one line, its placeholder in the theme's voice. Pressing into it opens the focused view, where the conversation
 * takes the screen and the page steps back behind a dimmed backdrop; Escape
 * or Close puts it away, and the conversation stays for when it opens again.
 * A slim strip keeps the context in sight: the toil project, its sprint, and the
 * agent answering, which a switcher there changes for this chat only.
 *
 * Before the first question the focused view is a guided start (#552,
 * ./guided.tsx): plain questions in groups, the first of them the full
 * briefing that Analyze runs, beside "Before you ask"; after it, the same
 * questions are a Suggestions menu, and every answer ends in "How sure is
 * this?". Answers stream in as the agent writes them, under a
 * status line that says plainly what it is doing (searching the saved items,
 * reading live from your tools, writing) in the theme's
 * words, and how long it took; Stop cancels cleanly and keeps what arrived.
 * Each answer names the agent and model that wrote it, and every question
 * carries the chat so far, so a follow-up continues and a switched agent
 * picks up where the last one left off. Citations link to items, suggested
 * changes are proposal cards, never applied, and a failure says so in the
 * pane. Usage is counted per answer and per chat (#295). The agent reads; it
 * never changes a ticket. An open-door policy, with the door on a closer.
 */

import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Input, Label, Menu, MenuItem, MenuTrigger, Modal, ModalOverlay, Popover, TextField } from 'react-aria-components';
import { defaultAgent, mustPick, sourceHint } from '../agent-default.ts';
import { ANALYZE, MAX_HISTORY_ANSWER, MAX_HISTORY_TURNS, type AdapterList, type AdapterOption, type Answer, type HistoryTurn } from '../agent.ts';
import { useData, useDerived } from '../data.ts';
import { useSkins, useTheme, useThemeChoiceContext, useWords } from '../skins.tsx';
import { voiceOn } from '../theme-context.ts';
import { AnswerText } from './items.tsx';
import { useMediaQuery } from './layout.tsx';
import { ProposalCard } from './proposal.tsx';
import { ChatUsage, UsageFooter } from './usage.tsx';
import type { AnswerUsage } from '../model-usage.ts';
import type { ChatSession } from '../fingerprint.ts';
import { StaleNote } from './stale.tsx';
import { Glossary, InfoTip } from './help.tsx';
import { ChevronDownIcon, CloseIcon } from './icons.tsx';
import { HELP } from '../help.ts';
import { useNotify } from './notify.tsx';
import { analysisHref, toilProjectHref } from '../format.ts';
import type { AnalysisSummary } from '../model/analysis.ts';
import { AnalysisBody } from './analysis.tsx';
import { Loader } from '../moments/Moments.tsx';
import { useUiCommand } from '../commands.ts';
import type { ViewContext } from '../view-context.ts';
import { usePlain } from '../plain-words.ts';
import { STANDARD_THINKING, thinkingPhrase } from '../thinking.ts';
import { toolWords } from '../tool-words.ts';
import { ThinkingIcon, useNow, useThinkingPhrases } from './thinking.tsx';
import { AnswerChecks, GuidedStart, PHONE } from './guided.tsx';
import { DiagramCard, FoldedCode } from './diagram-card.tsx';
import { GROUPS, QUESTIONS, type GuidedQuestion } from '../guided-questions.ts';
import { homeText } from '../home-path.ts';
import { AgentMark } from './agent-mark.tsx';
import { NavButton } from './nav-button.tsx';

/** A new chat's id: one per toil project's conversation, so the server can add up the chat (#295). */
const newChatId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export interface Turn {
  kind: 'turn';
  id: number;
  prompt: string;
  /** Analyze's pulse check (#343), which is a question about the toil project. */
  analyze?: boolean;
  answer: Answer | null;
  error: string | null;
  done: boolean;
  /** Stopped by the person, with what had arrived kept. */
  stopped?: boolean;
  /** When it was asked, and how long it took once done. */
  started: number;
  ms?: number;
  /** What a run that failed or was stopped used (#295): counted in the chat as the server counts it. */
  usage?: AnswerUsage;
  /** The chart the question was about (#567), which its cell citations are read against. */
  context?: ViewContext;
}
/** The chat switched agent (#344): said in the log, where it happened. */
interface Switch {
  kind: 'switch';
  id: number;
  label: string;
}
/** The chat was renewed (#305): said in the log, where it happened. */
interface Renewed {
  kind: 'renew';
  id: number;
}
type Entry = Turn | Switch | Renewed;

/** How often an open chat asks whether it has gone stale, between its own answers (#305). */
export const SESSION_POLL_MS = 60_000;

const seconds = (ms: number) => String(Math.max(1, Math.round(ms / 1000)));
const textOf = (a: Answer) => a.parts.map((p) => p.text).join('\n\n');
const optionLabel = (o: Pick<AdapterOption, 'label' | 'model'>) => (o.model ? `${o.label} (${o.model})` : o.label);

/** Below this width the Ask field is too short to name the toil project, so its placeholder is the short one. */
const NARROW_ASK = '(max-width: 599px)';

/** The Ask field's placeholder: the theme's, naming the toil project, or its short form on a narrow screen. */
function useAskPlaceholder(name: string): string {
  const words = useWords();
  return useMediaQuery(NARROW_ASK) ? words('ask.placeholder.short') : words('ask.placeholder', { name });
}

/** The words of the status line (#343): what the agent is doing now, or how the last answer ended. */
export function statusLine(t: Turn, words: ReturnType<typeof useWords>, now: number, phrases: readonly string[] = STANDARD_THINKING): { text: string; tool: string | null; elapsed: string | null } | null {
  if (t.error && !t.stopped) return null;
  if (t.done) return { text: words(t.stopped ? 'status.stopped' : 'status.done', { seconds: seconds(t.ms ?? 0) }), tool: null, elapsed: null };
  const a = t.answer?.activity;
  const elapsed = `${Math.max(0, Math.floor((now - t.started) / 1000))} s`;
  // The tool's name itself never reaches the line (#709): what it reads, in plain words, follows the colon.
  if (a?.phase === 'tool') return { text: words(a.source === 'live' ? 'status.live' : a.source === 'registry' ? 'status.registry' : 'status.cache'), tool: a.tool ? toolWords(a.tool).after : null, elapsed };
  if (a?.phase === 'writing' || (t.answer && t.answer.parts.length > 0)) return { text: words('status.writing'), tool: null, elapsed };
  // Nothing has come back yet: all that is known is the wait, so the phrase is flavour and the time beside it is the fact (#561).
  return { text: thinkingPhrase(phrases, now - t.started), tool: null, elapsed };
}

/**
 * The toil project's history of analyses (#395), read once and again after each
 * Analyze: the Analyses tab, the sidebar's Recent analyses and the
 * Overview's recommendation all read this one copy.
 */
function useHistory() {
  const { analyses, toilProject } = useData();
  const [list, setList] = useState<AnalysisSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const refresh = () => {
    if (!analyses) return;
    analyses.list(toilProject.name).then(
      (l) => {
        if (!live.current) return;
        setList(l);
        setError(null);
      },
      (e: unknown) => live.current && setError(`The earlier briefings didn't load: ${e instanceof Error ? e.message : String(e)}`),
    );
  };
  useEffect(() => {
    live.current = true;
    refresh();
    return () => {
      live.current = false;
    };
    // The history is the toil project's; the App keys the chat, and so this, by toil project.
  }, [analyses]);
  return { list: analyses ? list : [], error, refresh };
}

export type History = ReturnType<typeof useHistory>;

/** The chat's state, one per toil project: the bar and the focused view share it, so closing the view loses nothing. */
function useChat() {
  const { agent, toilProject, analyses, now } = useData();
  const past = useHistory();
  const theme = useTheme();
  const choice = useThemeChoiceContext();
  const style = { theme: theme.name, voice: voiceOn(theme, choice) };
  const [entries, setEntries] = useState<Entry[]>([]);
  const [adapter, setAdapter] = useState<string | null>(null);
  const [adapters, setAdapters] = useState<AdapterList | null>(null);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [renewProblem, setRenewProblem] = useState<string | null>(null);
  // The chart the next question is about (#567): attached by a Charts view or the palette, shown as a chip, sent with each question until removed.
  const [attached, setAttached] = useState<ViewContext | null>(null);
  const next = useRef(0);
  const chatId = useRef(newChatId());
  const abort = useRef<AbortController | null>(null);
  // Set while a question waits on the agent list, before its turn exists, so a second press in that gap is not a second run.
  const asking = useRef(false);
  const turns = entries.filter((e): e is Turn => e.kind === 'turn');
  const busy = turns.some((t) => !t.done);

  useEffect(() => () => abort.current?.abort(), []);

  const update = (id: number, patch: Partial<Turn>) => setEntries((es) => es.map((e) => (e.kind === 'turn' && e.id === id ? { ...e, ...patch } : e)));

  const refreshAdapters = () => {
    if (!agent.adapters) return;
    agent.adapters(toilProject.name).then(setAdapters, () => setAdapters(null));
  };

  // With the "no helper" notice up, read who can answer now, and again whenever the page moves: setting one up
  // happens on another page (Settings, Install), and this chat outlives the visit, so what it read before is stale.
  useEffect(() => {
    if (!agent.notice) return;
    refreshAdapters();
    window.addEventListener('hashchange', refreshAdapters);
    return () => window.removeEventListener('hashchange', refreshAdapters);
    // refreshAdapters only reads the agent and the toil project, which are fixed for this chat's life.
  }, []);

  const ask = async (prompt: string, shown = prompt) => {
    if (busy || asking.current || !prompt.trim()) return;
    // Analyze can start before the strip has read the agents (the palette, the button): read them now, so the toil project's own is not missed (#494).
    let list = adapters;
    if (!list && !adapter && agent.adapters) {
      asking.current = true;
      try {
        list = await agent.adapters(toilProject.name).catch(() => null);
      } finally {
        asking.current = false;
      }
      if (list) setAdapters(list);
    }
    const id = next.current++;
    const chat = { id: chatId.current, turn: turns.length + 1 };
    // The chat so far, so a follow-up continues from the last answer and a switched agent carries over (#344).
    // Only what the prompt uses: the last turns, each answer cut one character past the limit, so the server still marks it cut.
    const history: HistoryTurn[] = turns
      .flatMap((t) => (t.done && !t.error && t.answer?.parts.length ? [{ prompt: t.prompt, answer: textOf(t.answer).slice(0, MAX_HISTORY_ANSWER + 1), by: t.answer.by }] : []))
      .slice(-MAX_HISTORY_TURNS);
    // A picked agent goes as it is; an unpicked chat sends the toil project's remembered one (#494), and the Settings default by sending
    // nothing, which the server remembers once it answers (#666). With neither able to answer, nothing is sent until the person picks one:
    // no task stands in an agent nobody chose.
    const from = defaultAgent(list);
    if (mustPick(adapter !== null, list)) {
      setEntries((es) => [...es, { kind: 'turn', id, prompt: shown, answer: null, error: 'Pick which AI agent answers first, with the switcher beside Answered by. This Toil project starts on it from then on.', done: true, started: Date.now(), ...(prompt === ANALYZE ? { analyze: true } : {}), ...(attached ? { context: attached } : {}) }]);
      return;
    }
    const sent = adapter ?? (from && from.source !== 'settings' ? from.name : null);
    const extra = { ...(sent ? { adapter: sent } : {}), ...(history.length ? { history } : {}), ...(attached ? { context: attached } : {}) };
    const controller = new AbortController();
    abort.current = controller;
    const started = Date.now();
    setEntries((es) => [...es, { kind: 'turn', id, prompt: shown, answer: null, error: null, done: false, started, ...(prompt === ANALYZE ? { analyze: true } : {}), ...(attached ? { context: attached } : {}) }]);
    try {
      let last: Answer | null = null;
      if (agent.stream) {
        for await (const partial of agent.stream(toilProject.name, prompt, controller.signal, style, chat, extra)) {
          if (controller.signal.aborted) return;
          last = partial;
          update(id, { answer: partial });
        }
      } else {
        last = await agent.ask(toilProject.name, prompt, style, chat, extra);
        update(id, { answer: last });
      }
      if (!controller.signal.aborted) {
        update(id, { done: true, ms: Date.now() - started });
        // A whole Analyze joins the history (#395): the server keeps its own; the preview keeps it here.
        if (prompt === ANALYZE && last && (last.parts.length || last.briefing)) {
          if (analyses?.record && !last.analysis) {
            const kept = await analyses.record(toilProject.name, last, { startedAt: new Date(started).toISOString(), at: new Date().toISOString(), items: toilProject.items, now }).catch(() => null);
            if (kept) update(id, { answer: { ...last, analysis: kept } });
          }
          past.refresh();
          // A whole Analyze may have set the toil project's remembered agent (#494): read it again.
          refreshAdapters();
        }
        // The finished answer says whether the chat has gone stale (#305): checked at every turn.
        if (last?.session) setSession(last.session);
      }
    } catch (e: unknown) {
      if (controller.signal.aborted) return;
      const usage = (e as { usage?: AnswerUsage } | null)?.usage;
      update(id, { answer: null, error: `The agent couldn't answer: ${e instanceof Error ? e.message : String(e)}`, done: true, ms: Date.now() - started, ...(usage ? { usage } : {}) });
    }
  };

  /** Stop: the request is cancelled, which stops the run on the server, and what arrived stays. */
  const stop = () => {
    const running = turns.find((t) => !t.done);
    abort.current?.abort();
    if (running) update(running.id, { done: true, stopped: true, ms: Date.now() - running.started, ...(running.answer ? { answer: { ...running.answer, activity: undefined } as Answer } : {}) });
  };

  const switchTo = (name: string | null, label: string) => {
    if (name === adapter) return;
    setAdapter(name);
    setEntries((es) => (es.length ? [...es, { kind: 'switch', id: next.current++, label }] : es));
  };

  // A chat gone stale notifies once (#306): its key carries the renewals, so a renewed chat is a new session.
  const notify = useNotify();
  const wasStale = useRef(false);
  useEffect(() => {
    const stale = session?.stale ?? null;
    if (stale && !wasStale.current) notify?.report({ key: `chat:${chatId.current}:${session!.renewals}`, state: 'stale', notable: 'stale', agent: 'The chat', item: null, itemTitle: null, why: stale.text, toilProject: toilProject.name, href: toilProjectHref(toilProject.name), mine: true }, 'fresh');
    wasStale.current = stale !== null;
    // notify and the toil project are fixed for this chat's life: the App keys the chat by toil project.
  }, [session]);

  /** Asks the server whether this chat has gone stale (#305); a chat that hasn't asked yet has nothing to check. */
  const checkSession = () => {
    if (!agent.session || !turns.length) return;
    agent.session(chatId.current).then(
      (s) => s && setSession(s),
      () => undefined,
    );
  };
  const asked = turns.length > 0;
  useEffect(() => {
    if (!asked || !agent.session) return;
    const t = setInterval(checkSession, SESSION_POLL_MS);
    return () => clearInterval(t);
    // checkSession reads the chat id from a ref, so the interval only needs to start once the chat has asked.
  }, [asked, agent]);

  /**
   * Renew (#305): the server records what the chat starts on now, and the
   * log says so where it happened. Never while it answers; the log above
   * stays, and the next question carries it as a summary, as every question does.
   * Resolves with why it couldn't, or null once it has.
   */
  const renew = async (): Promise<string | null> => {
    if (!agent.renew) return 'This agent keeps no sessions, so there is nothing to renew.';
    if (busy) return 'It is answering a question now, and a renew never interrupts one.';
    setRenewProblem(null);
    try {
      setSession(await agent.renew(chatId.current, toilProject.name));
      setEntries((es) => [...es, { kind: 'renew', id: next.current++ }]);
      return null;
    } catch (e) {
      const why = `The chat couldn't be renewed: ${e instanceof Error ? e.message : String(e)}`;
      setRenewProblem(why);
      return why;
    }
  };

  return { entries, turns, busy, ask, stop, adapter, adapters, refreshAdapters, switchTo, session, checkSession, renew, renewProblem, history: past, attached, attach: setAttached, detach: () => setAttached(null) };
}

export type Chat = ReturnType<typeof useChat>;

const ChatContext = createContext<Chat | null>(null);

/** The toil project's chat, for whatever on its pages needs it: the Ask bar, and Renew all stale in the Agents sidebar (#305). */
export const useChatScope = (): Chat | null => useContext(ChatContext);

/** Holds the toil project's chat around its pages; the App keys it by toil project, so a conversation lasts across that toil project's views. */
export function ChatScope({ children }: { children: ReactNode }) {
  const chat = useChat();
  return <ChatContext value={chat}>{children}</ChatContext>;
}

/** The Ask bar under the header on every toil project page (#343), and the focused view it opens. */
export function AskBar() {
  const { toilProject } = useData();
  const words = useWords();
  const placeholder = useAskPlaceholder(toilProject.name);
  const scoped = useChatScope();
  const phrases = useThinkingPhrases();
  const now = useNow(Boolean(scoped?.turns.length && !scoped.turns[scoped.turns.length - 1]!.done));
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  // A link followed from the conversation (an item, a kept analysis) puts the focused view away, so the page it opens is in front.
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);
  if (!scoped) throw new Error("The Ask bar needs the ChatScope the App puts around a Toil project's pages.");
  const chat = scoped;
  const last = chat.turns[chat.turns.length - 1];
  const status = last && !last.done ? statusLine(last, words, now, phrases) : null;

  const openView = () => {
    setOpen(true);
    chat.refreshAdapters();
    chat.checkSession();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    openView();
    if (!text.trim()) return;
    const prompt = text;
    setText('');
    void chat.ask(prompt);
  };
  const plain = usePlain();
  const analyzeName = plain.pw('Analyze', 'Get a briefing');
  // Analyze has no button of its own (#552): it is the guided start's first question, and the palette's Analyze, which comes here.
  const analyze = () => {
    openView();
    void chat.ask(ANALYZE, analyzeName);
  };
  // The command palette's Ask, Analyze and choice of agent (#416), on this toil project's chat.
  const input = useRef<HTMLInputElement>(null);
  useUiCommand((c) => {
    if (c.kind === 'ask') input.current?.focus();
    else if (c.kind === 'analyze' && !chat.busy) analyze();
    else if (c.kind === 'agent') chat.switchTo(c.name, c.label);
    else if (c.kind === 'job' && !chat.busy) {
      openView();
      void chat.ask(c.prompt, c.label);
    } else if (c.kind === 'ask-about') {
      // The chart attaches and the suggested question waits in the box: nothing is sent until the person presses Ask (#567).
      chat.attach(c.context);
      if (c.question !== undefined) setText(c.question);
      openView();
    }
  });

  // What the chat is about and how long it is show while the bar has focus, or while an answer is being written (#657):
  // the rest of the time the bar is a field and a button, and the conversation one press away.
  const [within, setWithin] = useState(false);
  const extras = within || Boolean(status);
  return (
    <section
      className="ask-bar"
      aria-label={`Ask about ${toilProject.name}`}
      onFocus={() => setWithin(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setWithin(false);
      }}
    >
      <form className="ask-bar__form" onSubmit={submit}>
        <TextField className="field-text ask-bar__field" value={text} onChange={setText} aria-label="Your question">
          <Input ref={input} placeholder={placeholder} onClick={openView} data-ask-bar="" />
        </TextField>
        <Button type="submit" className="btn btn--accent">
          <AgentMark />
          Ask
        </Button>
      </form>
      {chat.attached && !open && extras && <AboutChip context={chat.attached} onRemove={chat.detach} />}
      {chat.session?.stale && !open && <StaleNote stale={chat.session.stale} className="ask-bar__stale" />}
      {last && !open && extras && (
        <p className="ask-bar__resume note">
          <span>
            <span className="ask-bar__count">
              {status && <ThinkingIcon />}
              <span>
                {chat.turns.length} {chat.turns.length === 1 ? 'question' : 'questions'} in this chat
              </span>
            </span>
            {status && ', '}
            {/* Always in the page, so a change inside it is announced; it changes when the phrase does (every 6 s) or the agent names a tool, never each second. */}
            <span role="status" aria-live="polite" aria-label="Answer progress" data-ask-thinking="">
              {status && (
                <>
                  {status.text}
                  {status.tool && (
                    <>
                      {': '}
                      {status.tool}
                    </>
                  )}
                  {status.elapsed && <span aria-hidden="true" className="ask-status__time"> · {status.elapsed}</span>}
                </>
              )}
            </span>
            .
          </span>
          <Button className="btn btn--small" onPress={openView} data-ask-resume="">
            Open the conversation
          </Button>
        </p>
      )}
      <ModalOverlay className="ask-overlay" data-backdrop="" isDismissable isOpen={open} onOpenChange={setOpen}>
        <Modal className="ask-modal">
          <Focused chat={chat} text={text} setText={setText} />
        </Modal>
      </ModalOverlay>
    </section>
  );
}

/** The focused view (#343): the context strip, the conversation, the status line, suggestions and the question box. */
function Focused({ chat, text, setText }: { chat: Chat; text: string; setText: (t: string) => void }) {
  const { agent, toilProject } = useData();
  const { health: h } = useDerived();
  const { ChatMessage } = useSkins();
  const words = useWords();
  const plain = usePlain();
  const phone = useMediaQuery(PHONE);
  const placeholder = useAskPlaceholder(toilProject.name);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const end = useRef<HTMLDivElement>(null);
  const { entries, turns, busy } = chat;
  const last = turns[turns.length - 1];

  useEffect(() => {
    // Not before the first question: the guided start is read from its top, with its heading.
    if (entries.length) end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [entries]);
  // The elapsed seconds tick only while something runs.
  useEffect(() => {
    if (!busy) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const prompt = text;
    setText('');
    void chat.ask(prompt);
  };

  const options = chat.adapters?.options ?? [];
  const from = defaultAgent(chat.adapters);
  // An agent that can answer, with nobody picked yet, is "pick one", not "none set up" (#666).
  const picking = mustPick(chat.adapter !== null, chat.adapters);
  const current = options.find((o) => o.name === (chat.adapter ?? from?.name ?? chat.adapters?.chosen));
  const hint = sourceHint(chat.adapter !== null, from) ?? (picking ? 'pick one to start' : null);
  const noAgent = Boolean(agent.notice) && !current && !picking;
  // A helper that is installed but can't start yet is not "no helper": say what is left to do, not that nothing was set up.
  const unfinished = noAgent ? options.find((o) => o.action === 'fix') : undefined;
  const answering = picking ? 'Nobody picked yet' : current ? optionLabel(current) : noAgent ? 'Nobody yet' : (agent.label ?? 'the agent chosen in Settings');
  const usages = turns.flatMap((t) => (t.done && (t.answer?.usage ?? t.usage) ? [(t.answer?.usage ?? t.usage)!] : []));
  const phrases = useThinkingPhrases();
  const status = last ? statusLine(last, words, now, phrases) : null;
  // "Nothing was changed" is said under the first answer, not under every one.
  const firstAnswered = turns.find((t) => t.done && !t.stopped && !t.error && t.answer && (t.answer.parts.length > 0 || t.answer.briefing))?.id;
  /** A guided question asked as typing it would be, except the briefing, which is Analyze. */
  const pick = (q: GuidedQuestion, text: string) => void (q.id === 'briefing' ? chat.ask(ANALYZE, text) : chat.ask(text));
  const labelOf = (a: Answer) => {
    const o = options.find((x) => x.name === a.adapter);
    if (a.by === 'scripted') return 'a scripted preview, not a model';
    return o ? (a.model ? `${o.label} (${a.model})` : o.label) : a.by;
  };

  return (
    <Dialog className="ask ask-focus" aria-labelledby="ask">
      <div className="ask-strip">
        <div className="ask-strip__text">
          {/* The start's own heading asks the question; this one is the project, and still names the dialog "Ask about …". */}
          <Heading slot="title" id="ask">
            <span className="sr-only">{`Ask about ${toilProject.name}`}</span>
            <span aria-hidden="true">{toilProject.name}</span>
          </Heading>
          <p className="ask-strip__context note">
            {/* On a phone the toil project is in the heading and the sprint is on the page behind: one line is left, the agent and the way to change it (#552). */}
            {!phone && <span>{h ? `${h.sprint.name}, day ${h.days.gone} of ${h.days.total}` : 'No sprint running'}</span>}
            <span>
              {noAgent ? (
                <>
                  <strong>Nobody yet</strong>
                  {agent.adapters && (
                    <>
                      {' · '}
                      <AgentSwitch label={answering} list={chat.adapters} current={chat.adapter ?? from?.name ?? null} onPick={chat.switchTo} compact />
                    </>
                  )}
                </>
              ) : (
                <>
              Answered by{' '}
              {phone ? (
                <>
                  <strong>{plain.text(answering)}</strong>
                  {agent.adapters && (
                    <>
                      {' · '}
                      <AgentSwitch label={answering} list={chat.adapters} current={chat.adapter ?? from?.name ?? null} onPick={chat.switchTo} compact />
                    </>
                  )}
                </>
              ) : agent.adapters ? (
                <AgentSwitch label={answering} list={chat.adapters} current={chat.adapter ?? from?.name ?? null} onPick={chat.switchTo} />
              ) : (
                <strong>{plain.text(answering)}</strong>
              )}
              {!phone && agent.adapters && hint && (
                <span className="note agent-source" data-agent-source="">
                  {' '}
                  ({plain.text(hint)})
                </span>
              )}
                </>
              )}
            </span>
          </p>
        </div>
        <AskInfo agentLabel={answering} />
        {chat.session?.stale && !chat.session.stale.restart && agent.renew && (
          <Button className="btn btn--small" onPress={() => void chat.renew()} isDisabled={busy} data-chat-renew="">
            Renew
          </Button>
        )}
        <Button slot="close" className="btn btn--small" data-ask-close="">
          Close
        </Button>
      </div>

      <div className="ask-scroll" data-scroller="" tabIndex={0} role="region" aria-label="The conversation">
        {/* The conversation itself is where the reason is said, as an assignment's Run details are: never on the bar (#657). */}
        {chat.session?.stale && <StaleNote stale={chat.session.stale} action={<span>Started before an update: {chat.session.stale.text}.</span>} />}
        {chat.session?.stale?.restart && <p className="note any-break">{chat.session.stale.restart}</p>}
        {chat.session?.stale && busy && <p className="note">Renew waits for this answer: it never interrupts one.</p>}
        {chat.renewProblem && (
          <p role="alert" className="failure">
            {chat.renewProblem}
          </p>
        )}
        <div className="log" role="log" aria-live="polite" aria-busy={busy} aria-label="Conversation">
          {entries.length === 0 && <GuidedStart noAgent={noAgent} {...(unfinished ? { notice: `${unfinished.label} is installed but can't start yet.`, details: homeText(`${unfinished.problem ?? ''} ${unfinished.fix ?? ''}`.trim()), link: 'Finish setting it up' } : { ...(noAgent && agent.notice ? { notice: agent.notice } : {}), ...(noAgent && agent.noticeDetails ? { details: agent.noticeDetails } : {}) })} busy={busy} onPick={pick} />}
          {entries.map((e) =>
            e.kind === 'renew' ? (
              <p key={`r${e.id}`} className="ask-switch note">
                Renewed on today's instructions. The conversation above stays, and the next question carries a summary of it.
              </p>
            ) : e.kind === 'switch' ? (
              <p key={`s${e.id}`} className="ask-switch note">
                Switched to {e.label} for this chat. The next question carries a summary of the conversation so far.
              </p>
            ) : (
              <div key={e.id} className="turn">
                <ChatMessage from="you">
                  <p>
                    <span className="sr-only">You asked: </span>
                    {e.prompt}
                  </p>
                </ChatMessage>
                {e.error ? (
                  <>
                    <p role="alert" className="failure">
                      {e.error}
                    </p>
                    {e.usage && <UsageFooter usage={e.usage} />}
                  </>
                ) : (
                  <ChatMessage from="agent">
                    {e.answer && (e.answer.parts.length > 0 || e.answer.briefing) ? (
                      <>
                        {/* The question is in the bubble above; the heading stays for a screen reader's headings list and is not drawn. */}
                        {/* A briefing is recorded as "Analyze" (server/agents/prompts.ts, ANALYZE_LABEL) and read as "Get a briefing". */}
                        <h3 className="sr-only">{e.answer.prompt === 'Analyze' ? 'Get a briefing' : e.answer.prompt}</h3>
                        {e.done && e.answer.warnings && e.answer.warnings.length > 0 && (
                          <div className="answer-checks" aria-label="Checks on this answer">
                            {e.answer.warnings.map((w, i) => (
                              <p key={i} className="failure">
                                {w}
                              </p>
                            ))}
                          </div>
                        )}
                        {e.analyze ? (
                          <AnalysisBody parts={e.answer.parts} briefing={e.answer.briefing} done={e.done} />
                        ) : (
                          e.answer.parts.map((p, i) =>
                            p.fence !== undefined ? (
                              <FoldedCode key={i} part={p} />
                            ) : (
                              <AnswerText key={i} text={p.text} chips cells={e.context} />
                            ),
                          )
                        )}
                        {/* The Diagram job's draft (#582): the model its last passing check was given, one press from kept, straight under what it says about it. */}
                        {e.done && !e.stopped && e.answer.diagram && <DiagramCard draft={e.answer.diagram} />}
                        {e.done && !e.stopped && <AnswerChecks answer={e.answer} prompt={e.prompt} {...(e.analyze ? { analyze: true } : {})} {...(e.ms !== undefined ? { ms: e.ms } : {})} safe={e.id === firstAnswered} />}
                        {/* Who answered is the header's to say; this line is for what is different about this answer. */}
                        {e.done && (e.stopped || (e.answer.unverified && e.answer.unverified.length > 0) || labelOf(e.answer) !== answering || e.answer.carried || e.answer.analysis) && (
                          <p className="by">
                            {e.stopped ? `Stopped before the end${e.ms !== undefined ? ` after ${seconds(e.ms)} s` : ''}. ` : e.answer.unverified && e.answer.unverified.length > 0 ? `Names ${e.answer.unverified.length} its tools never returned. ` : ''}
                            {labelOf(e.answer) !== answering ? `Answered by: ${labelOf(e.answer)}. ` : ''}
                            {e.answer.carried ? `It was given a summary of the ${e.answer.carried} earlier ${e.answer.carried === 1 ? 'turn' : 'turns'}.` : ''}
                            {e.answer.analysis && (
                              <>
                                {' '}
                                Kept.{' '}
                                <NavButton href={analysisHref(toilProject.name, e.answer.analysis)} kind="quiet" size="sm" data-analysis-kept="">
                                  Open in Earlier briefings
                                </NavButton>
                              </>
                            )}
                          </p>
                        )}
                        {e.done && e.stopped && e.answer.usage && <UsageFooter usage={e.answer.usage} />}
                      </>
                    ) : (
                      e.stopped ? <p className="note">Stopped before any answer arrived.</p> : <Loader size="inline" message={words('loading.answer')} live={false} />
                    )}
                    {e.done &&
                      !e.stopped &&
                      e.answer?.proposals
                        .filter((p) => !dismissed.has(p.id))
                        .map((p) => <ProposalCard key={p.id} proposal={p} onDismiss={() => setDismissed((d) => new Set(d).add(p.id))} />)}
                  </ChatMessage>
                )}
              </div>
            ),
          )}
          <div ref={end} />
        </div>
      </div>

      <div className="ask-foot">
        {status && (
          <div className="ask-status">
            <p role="status" aria-label="Answer progress" className="ask-status__line" data-ask-status="">
              {busy && <ThinkingIcon />}
              {status.text}
              {status.tool && (
                <>
                  {': '}
                  {status.tool}
                </>
              )}
              {status.elapsed && <span aria-hidden="true" className="ask-status__time"> · {status.elapsed}</span>}
            </p>
            {busy && (
              <Button className="btn btn--small" onPress={chat.stop} data-ask-stop="">
                Stop
              </Button>
            )}
          </div>
        )}
        {/* One answer's usage is the chat's: it shows under the answer, and the total waits for a second. */}
        {usages.length > 1 && <ChatUsage usages={usages} />}
        {turns.length > 0 && (
          <MenuTrigger>
            <Button className="btn btn--small ask-suggest" isDisabled={busy} data-ask-suggestions="">
              Suggestions
            </Button>
            <Popover className="popover menu-popover" placement="top start" offset={6}>
              <Menu className="menu" aria-label="Suggested questions" onAction={(key) => pick(QUESTIONS[key as GuidedQuestion['id']], plain.text(QUESTIONS[key as GuidedQuestion['id']].text))}>
                {GROUPS.flatMap((g) => g.questions).map((id) => (
                  <MenuItem key={id} id={id} className="menu-item">
                    {plain.text(QUESTIONS[id].text)}
                  </MenuItem>
                ))}
              </Menu>
            </Popover>
          </MenuTrigger>
        )}
        {chat.attached && <AboutChip context={chat.attached} onRemove={chat.detach} />}
        <form className="ask-form" onSubmit={submit}>
          <TextField className="field-text" value={text} onChange={setText} isDisabled={busy} autoFocus>
            <Label>Your question</Label>
            <Input placeholder={placeholder} />
          </TextField>
          <Button type="submit" className="btn btn--accent" isDisabled={busy || !text.trim()}>
            <AgentMark />
            Ask
          </Button>
        </form>
      </div>
    </Dialog>
  );
}

/**
 * The chart a question is about (#567), in sight before anything is sent, with
 * the way to stop sending it. A quiet line, not a banner: it says what is
 * attached and nothing else.
 */
export function AboutChip({ context, onRemove }: { context: ViewContext; onRemove: () => void }) {
  const words = useWords();
  return (
    <p className="ask-about note" data-ask-about="">
      <span>{words('ask.about', { title: context.title })}</span>
      <Button className="btn btn--small" onPress={onRemove} aria-label={words('ask.about.remove')} data-ask-about-remove="">
        <CloseIcon size={14} />
      </Button>
    </p>
  );
}

/**
 * The agent switcher in the chat's strip (#344): every adapter, its model,
 * and whether it can answer. One that can't says why, with Install or Fix
 * pointing at Settings, AI agent; it is never left out. A choice here holds for
 * this chat only, from its next question; the default stays in Settings.
 */
function AgentSwitch({ label, list, current, onPick, compact = false }: { label: string; list: AdapterList | null; current: string | null; onPick: (name: string | null, label: string) => void; compact?: boolean }) {
  const plain = usePlain();
  const words = useWords();
  return (
    <DialogTrigger>
      <Button className="btn btn--small agent-switch" data-agent-switch="">
        {compact ? 'Change' : plain.text(label)}
        <ChevronDownIcon size={14} className="icon--after" />
        <span className="sr-only">{plain.text(', change the agent for this chat')}</span>
      </Button>
      <Popover className="popover agent-switch__popover" placement="bottom start" offset={6}>
        <Dialog className="agent-switch__dialog" aria-labelledby="agent-switch-title">
          {({ close }) => (
            <>
              <Heading slot="title" id="agent-switch-title" className="ask-info__title">
                {plain.text('Agent for this chat')}
              </Heading>
              {!list ? (
                <p className="note">{words('loading.agents')}</p>
              ) : (
                <ul className="agent-picks">
                  {list.options.map((o) => {
                    const chosen = (current ?? list.chosen) === o.name;
                    return (
                      <li key={o.name} className="agent-pick">
                        <Button
                          className="agent-pick__button"
                          isDisabled={!o.ready}
                          aria-current={chosen ? true : undefined}
                          onPress={() => {
                            onPick(o.name, optionLabel(o));
                            close();
                          }}
                        >
                          <strong>{o.label}</strong>
                          <span className="note">
                            {o.name === 'scripted' ? 'Canned answers, no model' : o.model ? `Model ${o.model}` : 'Model not named'}
                            {o.name === list.chosen && o.name !== 'scripted' ? ', the default from Settings' : ''}
                          </span>
                          <span className={o.ready ? 'agent-pick__ready' : 'agent-missing'}>{chosen ? 'Answering' : o.ready ? 'Ready' : 'Unavailable'}</span>
                        </Button>
                        {!o.ready && (
                          <p className="note agent-pick__why">
                            {homeText(o.problem ?? '')}
                            {o.fix ? ` ${homeText(o.fix)}` : ''}
                            {o.action && (
                              <>
                                {' '}
                                <NavButton href="#/settings/agent" size="sm" onClick={close}>
                                  {o.action === 'install' ? `Install ${o.label}` : `Fix ${o.label}`}
                                </NavButton>
                              </>
                            )}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="note">{plain.text("Switching holds for this chat, from its next question. The chat starts on the agent last used for this Toil project, else your default under Settings, AI agent, else the first agent that's ready.")}</p>
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/**
 * The (i) in the chat's strip (#283): a button that opens a short popover,
 * never a hover-only tooltip, so a keyboard, a touch screen and a screen
 * reader reach the same words. React Aria's Dialog keeps focus inside while
 * it's open, and Escape or a click outside closes it.
 */
export function AskInfo({ agentLabel }: { agentLabel: string | undefined }) {
  const plain = usePlain();
  const theme = useTheme();
  const choice = useThemeChoiceContext();
  const voiced = voiceOn(theme, choice);
  const voice = voiced
    ? `Answers are written in ${theme.label}'s voice, or in your own custom voice if you saved one. A voice changes their phrasing only: citations, figures and proposals stay exact.`
    : theme.voice
      ? `Themed agent voice is off, so answers are in plain wording, whatever the theme.`
      : `${theme.label} has no voice of its own, so answers are in plain wording.`;
  return (
    <InfoTip label="these answers" tip={voice} placement="bottom end" triggerProps={{ 'data-ask-info': '' }}>
      <p>{voice}</p>
      <p>{plain.text(`Answered by ${agentLabel ?? 'the agent chosen in Settings'}. The chat starts on the agent last used for this Toil project, else your default under Settings, AI agent, else the first agent that's ready.`)}</p>
      <p>{plain.text("The agent only reads: its tools can't change a ticket, and anything it suggests comes back as a proposal for you to apply.")}</p>
      <p>
        Change the voice under <a href="#/settings/appearance">Settings, Appearance</a>, and add your own instructions or voice under <a href="#/settings/agent">Settings, AI agent</a>.
      </p>
      <Glossary entries={HELP.answers.glossary} />
    </InfoTip>
  );
}
