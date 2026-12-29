// The permission to drive under a fault. In a file of its own, because the noise of the rehearsal starts from the same number in every process:
// without the check of the rover's own phase, second 1004 of this drive allowed a position that was 43 cm wrong.
import test from "node:test";
import assert from "node:assert/strict";
import { drive } from "../tools/rehearsal.mjs";

test("a faulty Doppler brings wrong whole numbers, and none of them gets permission", async () => {
  const r = await drive(1010, { badDoppler: true });
  assert.ok(r.wrong > 5, `only ${r.wrong} wrong positions: the fault does no harm any more, and this test shows nothing`);
  assert.equal(r.wrongAllowed, 0, `${r.wrongAllowed} wrong positions were allowed, the worst ${r.worst.toFixed(1)} cm`);
  assert.ok(r.allowed > 5, "still allowed when it is right");
});
