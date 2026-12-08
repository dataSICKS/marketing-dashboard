import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLinyFlowDateParams, buildLinyFlowUrl, isInvertedDateRange } from "./liny-flow-url.ts";

test("parseLinyFlowDateParams は有効な dateFrom / dateTo を取り出す", () => {
  assert.deepEqual(
    parseLinyFlowDateParams("?dateFrom=2026-11-24&dateTo=2026-11-30"),
    { dateFrom: "2026-11-24", dateTo: "2026-11-30" },
  );
  assert.deepEqual(
    parseLinyFlowDateParams("?dateFrom=2026-11-24"),
    { dateFrom: "2026-11-24", dateTo: "" },
  );
  assert.deepEqual(
    parseLinyFlowDateParams(""),
    { dateFrom: "", dateTo: "" },
  );
});

test("parseLinyFlowDateParams は不正な日付や存在しない暦日を無視して空文字にする", () => {
  assert.deepEqual(
    parseLinyFlowDateParams("?dateFrom=2026-02-30&dateTo=not-a-date"),
    { dateFrom: "", dateTo: "" },
  );
  assert.deepEqual(
    parseLinyFlowDateParams("?dateFrom=2026/11/24&dateTo=2026-11-30"),
    { dateFrom: "", dateTo: "2026-11-30" },
  );
});

test("buildLinyFlowUrl は期間の追加・更新・クリアをURLへ反映し、他パラメータとハッシュを保持する", () => {
  assert.equal(
    buildLinyFlowUrl("https://example.com/line/flow", { dateFrom: "2026-11-24", dateTo: "" }),
    "/line/flow?dateFrom=2026-11-24",
  );
  assert.equal(
    buildLinyFlowUrl("https://example.com/line/flow?foo=bar#section", {
      dateFrom: "2026-11-24",
      dateTo: "2026-11-30",
    }),
    "/line/flow?foo=bar&dateFrom=2026-11-24&dateTo=2026-11-30#section",
  );
  assert.equal(
    buildLinyFlowUrl("https://example.com/line/flow?dateFrom=2026-11-24&dateTo=2026-11-30", {
      dateFrom: "",
      dateTo: "",
    }),
    "/line/flow",
  );
});

test("isInvertedDateRange は開始日＞終了日の逆転範囲を検出し、parseLinyFlowDateParams は修正用に値を保持する", () => {
  const inverted = parseLinyFlowDateParams("?dateFrom=2026-12-01&dateTo=2026-11-01");
  assert.deepEqual(inverted, { dateFrom: "2026-12-01", dateTo: "2026-11-01" });
  assert.equal(isInvertedDateRange(inverted), true);
  assert.equal(isInvertedDateRange({ dateFrom: "2026-11-24", dateTo: "2026-11-24" }), false);
  assert.equal(isInvertedDateRange({ dateFrom: "2026-11-24", dateTo: "" }), false);
});
