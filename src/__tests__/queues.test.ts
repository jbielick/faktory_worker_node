import test from "ava";
import { strictlyOrdered, weightedRandom } from "../queues";

test("strictlyOrdered: always returns queues in order", (t) => {
  const qfn = strictlyOrdered(["one", "two", "three"]);
  t.deepEqual(qfn(), ["one", "two", "three"]);
  for (let iterations = 0; iterations < 10; iterations++) {
    t.deepEqual(qfn(), ["one", "two", "three"]);
  }
});

test("weightedRandom: always returns all queues", (t) => {
  const qfn = weightedRandom({
    one: 1,
    ten: 10,
    twenty: 20,
  });
  t.deepEqual(qfn().sort(), ["one", "ten", "twenty"].sort());
  for (let iterations = 0; iterations < 10; iterations++) {
    t.deepEqual(qfn().sort(), ["one", "ten", "twenty"].sort());
  }
});

test("weightedRandom: rejects weights that are not non-negative integers", (t) => {
  for (const weight of [1.5, -1, NaN]) {
    t.throws(() => weightedRandom({ one: weight, two: 1 }), {
      message: /queue weight must be a non-negative integer/,
    });
  }
});
