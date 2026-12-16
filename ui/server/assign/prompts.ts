/**
 * What an assigned agent is told lives in src/assign/prompts.ts, beside the model it reads, so the page can show a
 * step's prompt as its settings are edited (Refine's, in a toil project's settings) from the very code the server
 * sends. The server's imports still come through here. One master copy, and a photocopier everyone is allowed to use.
 */

export * from '../../src/assign/prompts.ts';
