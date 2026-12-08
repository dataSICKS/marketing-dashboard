export interface LinyFlowDateParams {
  dateFrom: string;
  dateTo: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` 形式かつ実在する暦日かを判定する */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

/** URLのクエリ文字列から有効な dateFrom / dateTo を取り出す（不正値は空文字に落とす） */
export function parseLinyFlowDateParams(search: string): LinyFlowDateParams {
  const params = new URLSearchParams(search);
  const rawFrom = params.get("dateFrom")?.trim() ?? "";
  const rawTo = params.get("dateTo")?.trim() ?? "";
  return {
    dateFrom: isIsoDate(rawFrom) ? rawFrom : "",
    dateTo: isIsoDate(rawTo) ? rawTo : "",
  };
}

/** 開始日が終了日より後になっているかを判定する */
export function isInvertedDateRange(range: LinyFlowDateParams): boolean {
  return Boolean(range.dateFrom && range.dateTo && range.dateFrom > range.dateTo);
}

/** 現在のURLを元に dateFrom / dateTo のみを反映した相対URL（pathname + search + hash）を返す */
export function buildLinyFlowUrl(currentHref: string, range: LinyFlowDateParams): string {
  const url = new URL(currentHref, "http://localhost");
  if (range.dateFrom && isIsoDate(range.dateFrom)) {
    url.searchParams.set("dateFrom", range.dateFrom);
  } else {
    url.searchParams.delete("dateFrom");
  }
  if (range.dateTo && isIsoDate(range.dateTo)) {
    url.searchParams.set("dateTo", range.dateTo);
  } else {
    url.searchParams.delete("dateTo");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
