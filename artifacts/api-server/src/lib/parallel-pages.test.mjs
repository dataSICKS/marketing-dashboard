import { test } from "node:test";
import assert from "node:assert/strict";
import { parallelPages } from "./parallel-pages.ts";

async function collect(read, options) {
  const result = [];
  for await (const page of parallelPages(read, options)) result.push(...page);
  return result;
}

test("parallel pages preserve complete source order, including exact page boundaries", async () => {
  for (const length of [0, 1, 2, 4, 5, 8, 11]) {
    const source = Array.from({ length }, (_, i) => i);
    assert.deepEqual(await collect(async (offset, size) => source.slice(offset, offset + size),
      { pageSize: 2, concurrency: 2 }), source);
  }
});

test("at most the configured number of pages run simultaneously", async () => {
  let running = 0, peak = 0;
  await collect(async () => {
    peak = Math.max(peak, ++running);
    await new Promise(resolve => setTimeout(resolve, 2));
    running--;
    return [];
  }, { concurrency: 4 });
  assert.equal(peak, 4);
});

test("one failed page rejects the entire collection", async () => {
  await assert.rejects(collect(async (offset) => {
    if (offset === 2) throw new Error("source failed");
    return [offset, offset + 1];
  }, { pageSize: 2 }), /source failed/);
});

test("safety limit never returns a truncated successful result", async () => {
  await assert.rejects(collect(async offset => [offset, offset + 1],
    { pageSize: 2, maxRows: 3 }), /読取上限/);
});

test("a nonempty page after an empty page fails explicitly", async () => {
  await assert.rejects(collect(async offset => offset === 0 ? [] : [1],
    { pageSize: 2 }), /不整合/);
});
