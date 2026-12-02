import { test } from "node:test";
import assert from "node:assert/strict";
import { AnalysisResultCache } from "./analysis-result-cache.ts";

test("reuses only the same filters and source snapshots", () => {
  const cache = new AnalysisResultCache();
  const purchases = [], snapshot = {};
  const value = { count: 42 };
  cache.set("step", [purchases, snapshot], value);
  assert.equal(cache.get("step", [purchases, snapshot]), value);
  assert.equal(cache.get("blast", [purchases, snapshot]), undefined);
  assert.equal(cache.get("step", [[], snapshot]), undefined);
  cache.set("step", [purchases, snapshot], value);
  assert.equal(cache.get("step", [purchases, {}]), undefined);
});

test("expires and clears without serving old results", () => {
  let now = 0;
  const cache = new AnalysisResultCache(100, 2, () => now);
  cache.set("a", [], 1);
  now = 100;
  assert.equal(cache.get("a", []), undefined);
  cache.set("a", [], 2);
  cache.clear();
  assert.equal(cache.get("a", []), undefined);
});

test("bounds retained results across filters and pagination", () => {
  const cache = new AnalysisResultCache(1000, 2);
  cache.set("a", [], 1);
  cache.set("b", [], 2);
  cache.set("c", [], 3);
  assert.equal(cache.get("a", []), undefined);
  assert.equal(cache.get("b", []), 2);
  assert.equal(cache.get("c", []), 3);
});
