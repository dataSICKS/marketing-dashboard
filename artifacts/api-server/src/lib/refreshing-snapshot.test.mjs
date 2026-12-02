import { test } from "node:test";
import assert from "node:assert/strict";
import { RefreshingSnapshot } from "./refreshing-snapshot.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test("simultaneous cold requests share one complete load", async () => {
  const next = deferred(); let calls = 0;
  const cache = new RefreshingSnapshot(() => { calls++; return next.promise; });
  const requests = [cache.get(), cache.get(), cache.get()];
  await tick();
  assert.equal(calls, 1);
  next.resolve({ count: 42 });
  assert.deepEqual(await Promise.all(requests), Array(3).fill({ count: 42 }));
});

test("expired freshness returns the previous result without waiting for refresh", async () => {
  let now = 0, calls = 0; const next = deferred();
  const cache = new RefreshingSnapshot(async () => ++calls === 1 ? "old" : next.promise,
    { now: () => now, freshMs: 10, maxAgeMs: 100 });
  assert.equal(await cache.get(), "old");
  now = 11;
  assert.equal(await cache.get(), "old");
  assert.equal(await cache.get(), "old");
  assert.equal(calls, 2);
  next.resolve("new"); await tick();
  assert.equal(await cache.get(), "new");
});

test("manual refresh waits while normal reads still use the previous result", async () => {
  const next = deferred(); let calls = 0;
  const cache = new RefreshingSnapshot(async () => ++calls === 1 ? "old" : next.promise);
  await cache.get();
  const refresh = cache.get(true);
  assert.equal(await cache.get(), "old");
  next.resolve("new");
  assert.equal(await refresh, "new");
});

test("failure keeps previous data and applies cooldown to avoid a request storm", async () => {
  let now = 0, calls = 0;
  const cache = new RefreshingSnapshot(async () => {
    if (++calls === 1) return "old";
    throw new Error("HTTP 429");
  }, { now: () => now, freshMs: 10, maxAgeMs: 1000, retryMs: 50 });
  await cache.get();
  now = 11;
  assert.equal(await cache.get(), "old"); await tick();
  for (let i = 0; i < 20; i++) assert.equal(await cache.get(), "old");
  assert.equal(calls, 2);
  await assert.rejects(cache.get(true), /429/);
  assert.equal(calls, 2);
  now = 62;
  await assert.rejects(cache.get(true), /429/);
  assert.equal(calls, 3);
});

test("data older than the maximum age is not silently returned", async () => {
  let now = 0, fail = false;
  const cache = new RefreshingSnapshot(async () => {
    if (fail) throw new Error("unavailable");
    return "old";
  }, { now: () => now, freshMs: 10, maxAgeMs: 20 });
  await cache.get();
  now = 21; fail = true;
  await assert.rejects(cache.get(), /unavailable/);
  await assert.rejects(cache.get(), /unavailable/);
});

test("incomplete refresh cannot replace a complete snapshot", async () => {
  let complete = true, now = 0;
  const cache = new RefreshingSnapshot(async () => ({ complete }), {
    now: () => now, freshMs: 10,
    accept: (value, previous) => !previous?.complete || value.complete,
  });
  await cache.get();
  now = 11; complete = false;
  await assert.rejects(cache.get(true), /不完全/);
  assert.deepEqual(await cache.get(), { complete: true });
});
