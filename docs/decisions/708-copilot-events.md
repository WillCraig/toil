# Copilot's session events count as signs of life (#708)

- **Copilot was checked live, as #688 left open.** On 14 Dec 2026, on Linux
  (x86_64) with Node 26.13.1: the pinned SDK (`@github/copilot-sdk` 1.0.16)
  over stdio to the Copilot CLI 1.0.100, installed in a scratch prefix outside
  the repo, in the adapter's own session shape (streaming on, no tools
  available, every permission rejected). The prompt asked for a long,
  think-first design answer (a payments migration, at least 1,500 words).
  The auto-resolved model was `gpt-6-luna` (the `assistant.usage` event's
  model). The run took 31.6 s and returned 19,531 characters.
- **What it sent while reasoning is not what the adapter counted.** Before any
  text: `assistant.turn_start` (1.24 s), `session.usage_info`,
  `model.call_start` and `model.model_call_started`, a 3.3 s gap, then
  `assistant.reasoning_delta` paired with `assistant.streaming_delta` from
  4.56 s to 6.22 s (112 reasoning deltas); only then
  `assistant.message_start` (6.24 s), `assistant.message_delta` streamed
  (3,502, interleaved with 3,614 `assistant.streaming_delta`), and
  `assistant.usage` at the end (31.55 s). During the reasoning spell none of
  the three events the adapter counted (`assistant.message_start`,
  `assistant.message_delta`, `assistant.usage`) arrived — `session.usage_info`
  arrived too, but its handler never reported life. A reasoning spell longer
  than the 5-minute quiet limit (#688) would have been stopped as silent
  while plainly working. `assistant.reasoning` (the finished reasoning block)
  followed the answer text at the end.
- **The names are not listed in the adapter, because a list rots.** Several
  names that run sent are not in the pinned SDK's `session-events.d.ts` at
  all (`model.turn_started`, `model.call_start`, `model.model_call_started`,
  `model.model_call_success`, `model.captured_assignment_context`,
  `model.message`, `model.response`, `model.call_final_result`,
  `model.turn_ended`, `model.messages_snapshot`), and the types name
  families the run never reached (tool execution, compaction, sub-agents).
  So the adapter uses the SDK's generic subscription —
  `session.on(handler)`, present at 1.0.16 (`session.d.ts`, dispatched in
  `session.js` alongside the typed handlers) — and reports every session
  event through `onAlive`, as the Claude adapter reports every message and
  the Codex adapter every event (#688). An event name nobody has seen yet
  counts too, which is the point: the count no longer depends on knowing
  the names. The named handlers for text, usage and context are unchanged,
  and `assistant.message_delta` still reaches the host as text.
- **A test pins it** (`ui/test/agents.test.ts`): a stubbed Copilot session
  that sends only the reasoning-family events above, spaced past a shortened
  quiet limit, still finishes its answer. With the subscription removed the
  test fails (the run is stopped as quiet); with it, it passes. The Copilot
  stubs in `agents.test.ts` and `model-usage.test.ts` now dispatch both of
  the SDK's subscription forms, as `session.js` does.
- **Not verified live:** the tool-loop events (`tool.execution_start` and
  friends, `assistant.tool_call_delta`) — the probe offered no tools, so
  they are covered by the generic subscription by construction, not by
  observation; context compaction; a follow-up turn in one session (the
  adapter starts a fresh session per question, and its tool loop is where
  "between turns" happens); any model but the auto-resolved one; a reasoning
  spell actually lasting five minutes (the probe's was seconds — the limit
  matters exactly when it is longer); and Windows/macOS, where CI runs the
  same tests.
