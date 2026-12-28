import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grantFromLink } from '../src/lib/linkGrants.js';

const link = { id: 'l2', role: 'editor' };

test('a new joiner has nothing to fall back to', () => {
  assert.equal(grantFromLink(null, link).roleBeforeLink, null);
});

test('a hand-given role survives, even across two links', () => {
  const manual = { role: 'viewer', shareLinkId: null, roleBeforeLink: null };
  assert.equal(grantFromLink(manual, link).roleBeforeLink, 'viewer');
  const viaLink = { role: 'commenter', shareLinkId: 'l1', roleBeforeLink: 'viewer' };
  assert.equal(grantFromLink(viaLink, link).roleBeforeLink, 'viewer');
});
