/**
 * Made-up GitHub tokens for tests that check toil refuses, hides or recognizes
 * one. Each is joined from pieces so no whole token is written in a tracked file:
 * secret scanners can't tell a fake of the right shape from a real one, and every
 * commit that adds a copy otherwise draws a notice (`test/repo-hygiene.test.ts`
 * fails on a whole one). Ui's tests build their own, from the same pieces.
 *
 * Each notice asks us to rotate the credential. These have been rotated through
 * every letter of the alphabet already.
 */

/** A classic personal access token's shape: `ghp_` and 36 letters and digits. */
export const FAKE_GITHUB_TOKEN = ['ghp', '_', 'abcdefghijklmnopqrstuvwxyz', '0123456789'].join('');

/** The same shape, mostly zeros, for tests that read the token's form only. */
export const FAKE_GITHUB_ZERO_TOKEN = ['ghp', '_', '0'.repeat(34), 'AB'].join('');
