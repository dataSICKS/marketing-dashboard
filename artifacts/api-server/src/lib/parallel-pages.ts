/**
 * Read stable, ordered offset pages in small batches. Never return a partial
 * success when any page fails or a safety limit is exceeded.
 */
export async function* parallelPages<T>(
  readPage: (offset: number, size: number) => Promise<readonly T[]>,
  { pageSize = 1000, concurrency = 4, maxRows = Infinity } = {},
): AsyncGenerator<readonly T[]> {
  let offset = 0;
  let total = 0;
  while (true) {
    const pages = await Promise.all(Array.from({ length: concurrency }, (_, i) => readPage(offset + i * pageSize, pageSize)));
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      total += page.length;
      if (total > maxRows) throw new Error("読取上限を超えています。部分集計を避けるため取得を停止しました");
      if (page.length) yield page;
      if (page.length < pageSize) {
        if (pages.slice(i + 1).some((later) => later.length)) {
          throw new Error("取得中にページの不整合を検出しました。部分集計を避けるため再取得してください");
        }
        return;
      }
    }
    offset += concurrency * pageSize;
  }
}
