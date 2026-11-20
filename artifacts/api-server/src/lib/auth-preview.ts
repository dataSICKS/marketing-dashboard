/**
 * 開発プレビューだけ認証を省略する。
 * リクエストのURL・ヘッダー・Cookieでは切り替えず、公開環境では必ず無効にする。
 */
export function isDevelopmentPreview(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NODE_ENV === "development" && !env.REPLIT_DEPLOYMENT;
}
