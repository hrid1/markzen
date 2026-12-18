import assert from 'node:assert/strict';
import { test } from 'node:test';
import { positionInBounds } from '../src/model.ts';
import { relocate } from '../src/pins.ts';

test('positions a pin using element-relative coordinates after an element resizes', () => {
  assert.deepEqual(
    positionInBounds(
      {
        bounds: { x: 0, y: 0, width: 100, height: 100 },
        relativePoint: { x: 25, y: 50 },
      },
      { x: 40, y: 20, width: 200, height: 60 },
    ),
    { x: 90, y: 50 },
  );
});

test('falls back to a detached pin when a selector is invalid, ambiguous, or points to a different tag', () => {
  const context = { identifier: null, selector: 'button', tag: 'button' };
  assert.equal(
    relocate(context, {
      querySelectorAll() {
        throw new SyntaxError();
      },
    }),
    null,
  );
  assert.equal(
    relocate(context, {
      querySelectorAll() {
        return [{}, {}];
      },
    }),
    null,
  );
  assert.equal(
    relocate(context, {
      querySelectorAll() {
        return [{ localName: 'a' }];
      },
    }),
    null,
  );
});
