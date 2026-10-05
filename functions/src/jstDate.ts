// Functions のランタイムは UTC で動くため、toISOString() や getDate() で「今日」を作ると
// JST 0〜9時に前日になる。日付（YYYY-MM-DD）はすべてこのモジュール経由で JST 基準に揃える。

const jstFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// 指定時刻の JST での暦日付（YYYY-MM-DD）。en-CA ロケールは YYYY-MM-DD 形式で出力される
export function toJstDateString(d: Date): string {
  return jstFormatter.format(d);
}

// 本日（JST）の YYYY-MM-DD
export function jstToday(): string {
  return toJstDateString(new Date());
}

// YYYY-MM-DD に暦日で n 日加算する（タイムゾーンに依存しないよう UTC 上で計算）
export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 生年月日（YYYY-MM-DD）から JST 本日時点の満年齢を返す
export function calcAge(birthDate: string): number {
  const today = jstToday();
  let age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  if (today.slice(5) < birthDate.slice(5)) age--; // MM-DD の辞書順比較で誕生日前かを判定
  return age;
}
