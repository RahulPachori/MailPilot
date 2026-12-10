import test from "node:test";
import assert from "node:assert/strict";
import {
  seal,
  unseal,
  nonce,
  hasEvidence,
  chunks,
  cosine,
} from "../src/core.js";
test("credential envelope is randomized and rejects tampering", () => {
  const k = "73".repeat(32),
    value = { refresh_token: nonce() },
    a = seal(value, k),
    b = seal(value, k);
  assert.notEqual(a, b);
  assert.deepEqual(unseal(a, k), value);
  assert.throws(() => unseal(a, "74".repeat(32)));
});
test("quotes must exist after whitespace normalization", () => {
  assert.ok(hasEvidence("Due\n tomorrow", "Due tomorrow"));
  assert.ok(!hasEvidence("Tomorrow", " "));
  assert.ok(!hasEvidence("Next week", "today"));
});
test("chunk offsets preserve long forwarded content", () => {
  const s = "message ".repeat(1200),
    p = chunks(s);
  assert.ok(p.length > 1);
  for (const x of p)
    assert.equal(s.slice(x.offset, x.offset + x.text.length), x.text);
  assert.equal(p.at(-1).offset + p.at(-1).text.length, s.length);
});
test("cosine handles mismatched, empty, and perpendicular vectors", () => {
  assert.equal(cosine([1], [1, 2]), 0);
  assert.equal(cosine([], []), 0);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([1], [3]), 1);
});
