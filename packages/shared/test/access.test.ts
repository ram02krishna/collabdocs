import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDocRole } from '../src/access.js';

test('a document grant overrides the workspace role', () => {
  assert.equal(resolveDocRole('viewer', 'editor'), 'viewer');
  assert.equal(resolveDocRole('editor', null), 'editor');
  assert.equal(resolveDocRole(undefined, undefined), null);
});

test('a workspace owner cannot be downgraded on a document', () => {
  assert.equal(resolveDocRole('viewer', 'owner'), 'owner');
});
