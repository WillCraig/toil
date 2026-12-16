// @vitest-environment jsdom
// Crate is audited for contrast the way expense reports are audited: thoroughly, and mostly after the money has gone.
import { beforeEach, describe, it } from 'vitest';
import { AXE_TIMEOUT, ROUTES, expectNoViolations, resetBrowserState } from './views-kit.tsx';

beforeEach(resetBrowserState);

// The strict theme's axe runs get a file of their own, so they take a worker of their own.
describe('every view, in Crate', () => {
  it.each(ROUTES)('%s in crate has no axe violations', (hash) => expectNoViolations(hash, 'crate'), AXE_TIMEOUT);
});
