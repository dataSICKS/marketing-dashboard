import test from "node:test";
import assert from "node:assert/strict";
import { isDevelopmentPreview } from "./auth-preview.ts";

test("開発プレビューだけログインを省略する", () => {
  assert.equal(isDevelopmentPreview({ NODE_ENV: "development" }), true);
});

test("公開環境・未指定・テスト環境では認証を省略しない", () => {
  for (const NODE_ENV of [undefined, "", "production", "test", "Development"]) {
    assert.equal(isDevelopmentPreview({ NODE_ENV }), false);
  }
});

test("公開環境の印があればNODE_ENVが誤ってdevelopmentでも認証必須", () => {
  for (const REPLIT_DEPLOYMENT of ["1", "true", "0", "production"]) {
    assert.equal(
      isDevelopmentPreview({ NODE_ENV: "development", REPLIT_DEPLOYMENT }),
      false,
    );
  }
});
