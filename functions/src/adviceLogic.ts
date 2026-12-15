export const CONDITIONS = ["絶好調", "良い", "普通", "悪い", "最悪"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const EXPERIENCE_LEVELS = ["beginner", "returning", "intermediate", "advanced"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const MAX_MENU_DAYS = 14;

export interface AdviceInput {
  startDate?: unknown;
  endDate?: unknown;
  restDays?: unknown;
  condition?: unknown;
  isReturning?: unknown;
  // 旧クライアントとの互換性のため受け取るが、レベル判定には使用しない。
  experienceLevel?: unknown;
  athleteFeedback?: unknown;
  revisionFeedback?: unknown;
  revisionBaseAdvice?: unknown;
}

export interface NormalizedAdviceInput {
  startDate: string;
  endDate: string;
  restDays: Weekday[];
  condition: Condition;
  isReturning: boolean;
  athleteFeedback: string;
  revisionFeedback: string;
  revisionBaseAdvice: string;
}

export interface TrainingLike {
  date?: unknown;
  type?: unknown;
  distanceKm?: unknown;
  durationSec?: unknown;
  avgPaceSecPerKm?: unknown;
  elevationGainM?: unknown;
  notes?: unknown;
}

const RUNNING_TYPES = new Set([
  "jog",
  "run",
  "long",
  "pace",
  "buildup",
  "tempo",
  "interval",
  "trail",
]);

export interface TrainingLoadSummary {
  runCount: number;
  activeWeeks: number;
  totalDistanceKm: number;
  averageWeeklyDistanceKm: number;
  recentSevenDayDistanceKm: number;
  longestRunKm: number;
  qualitySessionCount: number;
  observedLevel: "beginner" | "intermediate" | "advanced";
}

export function isIsoDateString(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addUtcDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function normalizeAdviceInput(input: AdviceInput, today: string): NormalizedAdviceInput {
  const startDate = input.startDate || today;
  if (!isIsoDateString(startDate)) throw new Error("開始日は YYYY-MM-DD 形式で指定してください");

  const endDate = input.endDate || addUtcDays(startDate, 6);
  if (!isIsoDateString(endDate)) throw new Error("終了日は YYYY-MM-DD 形式で指定してください");
  if (endDate < startDate) throw new Error("終了日は開始日以降にしてください");

  const dayCount = Math.round(
    (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) /
      86_400_000
  ) + 1;
  if (dayCount > MAX_MENU_DAYS) {
    throw new Error(`メニュー期間は${MAX_MENU_DAYS}日以内にしてください`);
  }

  if (input.restDays !== undefined && !Array.isArray(input.restDays)) {
    throw new Error("休養曜日の形式が正しくありません");
  }
  const restDays = [...new Set(input.restDays ?? [])];
  if (!restDays.every((day): day is Weekday => WEEKDAYS.includes(day as Weekday))) {
    throw new Error("休養曜日に不正な値があります");
  }

  const condition = input.condition ?? "普通";
  if (!CONDITIONS.includes(condition as Condition)) throw new Error("体調の値が正しくありません");

  const isReturning = input.isReturning ?? false;
  if (typeof isReturning !== "boolean") {
    throw new Error("再開期の指定が正しくありません");
  }

  if (input.athleteFeedback !== undefined && typeof input.athleteFeedback !== "string") {
    throw new Error("フィードバックの形式が正しくありません");
  }
  const athleteFeedback = (input.athleteFeedback ?? "").trim();
  if (athleteFeedback.length > 1000) throw new Error("事前の補足は1000文字以内にしてください");

  if (input.revisionFeedback !== undefined && typeof input.revisionFeedback !== "string") {
    throw new Error("メニュー修正フィードバックの形式が正しくありません");
  }
  const revisionFeedback = (input.revisionFeedback ?? "").trim();
  if (revisionFeedback.length > 1000) {
    throw new Error("メニュー修正フィードバックは1000文字以内にしてください");
  }

  if (input.revisionBaseAdvice !== undefined && typeof input.revisionBaseAdvice !== "string") {
    throw new Error("修正元メニューの形式が正しくありません");
  }
  const revisionBaseAdvice = input.revisionBaseAdvice ?? "";
  if (revisionBaseAdvice.length > 10_000) {
    throw new Error("修正元メニューが長すぎます。ページを再読み込みしてください");
  }

  return {
    startDate,
    endDate,
    restDays,
    condition: condition as Condition,
    isReturning,
    athleteFeedback,
    revisionFeedback,
    revisionBaseAdvice,
  };
}

export function buildMenuDateLines(startDate: string, endDate: string, restDays: Weekday[]): string[] {
  const lines: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const lastDay = new Date(`${endDate}T00:00:00Z`);
  while (cursor <= lastDay) {
    const date = cursor.toISOString().slice(0, 10);
    const weekday = WEEKDAYS[cursor.getUTCDay()];
    lines.push(`${date}（${weekday}）${restDays.includes(weekday) ? " ※指定休養日" : ""}`);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return lines;
}

function finiteNonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function summarizeTrainingLoad(trainings: TrainingLike[], today: string): TrainingLoadSummary {
  const from = addUtcDays(today, -55);
  const validRuns = trainings.filter((training) => {
    return (
      isIsoDateString(training.date) &&
      training.date >= from &&
      training.date <= today &&
      RUNNING_TYPES.has(String(training.type))
    );
  });

  const distances = validRuns.map((training) => finiteNonNegative(training.distanceKm));
  const totalDistanceKm = distances.reduce((sum, distance) => sum + distance, 0);
  const longestRunKm = distances.reduce((longest, distance) => Math.max(longest, distance), 0);
  const recentStart = addUtcDays(today, -6);
  const recentSevenDayDistanceKm = validRuns.reduce(
    (sum, training) => sum + (training.date! >= recentStart ? finiteNonNegative(training.distanceKm) : 0),
    0
  );
  const activeWeeks = new Set(
    validRuns.map((training) => {
      const daysAgo = Math.floor(
        (new Date(`${today}T00:00:00Z`).getTime() -
          new Date(`${training.date as string}T00:00:00Z`).getTime()) /
          86_400_000
      );
      return Math.floor(daysAgo / 7);
    })
  ).size;
  const qualityTypes = new Set(["interval", "tempo", "pace", "buildup"]);
  const qualitySessionCount = validRuns.filter((training) => qualityTypes.has(String(training.type))).length;
  const activeWeekCount = Math.max(activeWeeks, 1);
  const averageWeeklyDistanceKm = totalDistanceKm / activeWeekCount;
  const averageRunsPerWeek = validRuns.length / activeWeekCount;

  let observedLevel: TrainingLoadSummary["observedLevel"] = "beginner";
  const hasRecentBase = recentSevenDayDistanceKm >= averageWeeklyDistanceKm * 0.4;
  if (hasRecentBase && activeWeeks >= 6 && averageRunsPerWeek >= 4 && averageWeeklyDistanceKm >= 40) {
    observedLevel = "advanced";
  } else if (hasRecentBase && activeWeeks >= 3 && averageRunsPerWeek >= 2 && averageWeeklyDistanceKm >= 10) {
    observedLevel = "intermediate";
  }

  const roundOne = (value: number) => Math.round(value * 10) / 10;
  return {
    runCount: validRuns.length,
    activeWeeks,
    totalDistanceKm: roundOne(totalDistanceKm),
    averageWeeklyDistanceKm: roundOne(averageWeeklyDistanceKm),
    recentSevenDayDistanceKm: roundOne(recentSevenDayDistanceKm),
    longestRunKm: roundOne(longestRunKm),
    qualitySessionCount,
    observedLevel,
  };
}

export interface WeeklyVolumeRange {
  lowerKm: number;
  upperKm: number;
  basis: "recent-and-average" | "average-after-gap";
}

export function recommendWeeklyVolumeRange(
  load: TrainingLoadSummary,
  condition: Condition,
  isReturning: boolean
): WeeklyVolumeRange | null {
  if (load.averageWeeklyDistanceKm <= 0) return null;

  const hasRecentRunning = load.recentSevenDayDistanceKm > 0;
  const recentRatio = load.recentSevenDayDistanceKm / load.averageWeeklyDistanceKm;
  let baseline: number;
  let basis: WeeklyVolumeRange["basis"];
  if (recentRatio >= 0.75) {
    baseline = Math.min(
      load.recentSevenDayDistanceKm * 1.1,
      load.averageWeeklyDistanceKm * 1.05
    );
    basis = "recent-and-average";
  } else if (hasRecentRunning) {
    // 過去平均より大幅に少ない週は、直近実績から段階的に戻す。
    baseline = Math.min(
      load.averageWeeklyDistanceKm * 0.65,
      load.recentSevenDayDistanceKm * 1.2 + 2
    );
    basis = "average-after-gap";
  } else {
    baseline = load.averageWeeklyDistanceKm * 0.4;
    basis = "average-after-gap";
  }

  let lowerFactor = 0.9;
  let upperFactor = 1.05;
  if (isReturning || condition === "悪い" || condition === "最悪") {
    lowerFactor = 0.5;
    upperFactor = 0.75;
  } else if (condition === "良い" || condition === "絶好調") {
    lowerFactor = 0.95;
    upperFactor = 1.1;
  }

  const roundHalf = (value: number) => Math.round(value * 2) / 2;
  return {
    lowerKm: roundHalf(baseline * lowerFactor),
    upperKm: roundHalf(baseline * upperFactor),
    basis,
  };
}

export function levelLabel(level: ExperienceLevel | null): string {
  switch (level) {
    case "beginner": return "初心者（継続6か月未満・走る習慣づくり中）";
    case "returning": return "再開期（休養・故障などから復帰中）";
    case "intermediate": return "中級者（継続的に週3回以上走っている）";
    case "advanced": return "上級者（高い走行量とポイント練習の土台がある）";
    default: return "未回答（履歴から保守的に判断する）";
  }
}

const CAUTION_RANK: Record<ExperienceLevel, number> = {
  beginner: 0,
  returning: 0,
  intermediate: 1,
  advanced: 2,
};

export interface GoalLevelInput {
  goalType?: unknown;
  marathonType?: unknown;
  currentTimeSec?: unknown;
}

// 目標設定の「現在タイム」から走力を推定する。目標タイムは希望値なので判定に使わない。
// 閾値はトレーニング強度を直接決めるものではなく、負荷履歴との保守的な組み合わせにだけ使う。
export function inferGoalLevel(goals: GoalLevelInput[]): TrainingLoadSummary["observedLevel"] | null {
  let inferred: TrainingLoadSummary["observedLevel"] | null = null;
  for (const goal of goals) {
    if (goal.goalType === "trail") continue;
    if (typeof goal.currentTimeSec !== "number" || !Number.isFinite(goal.currentTimeSec) || goal.currentTimeSec <= 0) {
      continue;
    }

    let level: TrainingLoadSummary["observedLevel"] = "beginner";
    if (goal.marathonType === "full") {
      if (goal.currentTimeSec <= 3.5 * 3600) level = "advanced";
      else if (goal.currentTimeSec <= 4.5 * 3600) level = "intermediate";
    } else if (goal.marathonType === "half") {
      if (goal.currentTimeSec <= 1.75 * 3600) level = "advanced";
      else if (goal.currentTimeSec <= 2.25 * 3600) level = "intermediate";
    }

    if (inferred === null || CAUTION_RANK[level] < CAUTION_RANK[inferred]) inferred = level;
  }
  return inferred;
}

// 現在タイムはペース設定の参考にし、練習負荷の上限は直近8週間の負荷耐性で決める。
// 速さと負荷耐性は別物なので、遅い現在タイムだけを理由に継続ランナーを初心者扱いしない。
// 故障・病気・長期休養からの再開は、チェック時に必ず再開期を優先する。
export function computeEffectiveLevel(
  _goalLevel: TrainingLoadSummary["observedLevel"] | null,
  observed: TrainingLoadSummary["observedLevel"],
  isReturning = false
): ExperienceLevel {
  if (isReturning) return "returning";
  return observed;
}

export interface LevelConstraints {
  level: ExperienceLevel;
  allowIntervals: boolean;
  maxQualitySessionsPerWeek: number;
  allowLongAndHardSameWeek: boolean;
  rule: string;
}

const INTERVAL_PATTERN = /インターバル|レペティション|HIIT|Iペース|Tペース|ダッシュ|全力|スプリント|ファルトレク|タイムトライアル|\bTT\b|坂.{0,4}(?:本|回)|(?:100|200|400|800|1000)m\s*[×x]\s*\d+/i;
const QUALITY_PATTERN = /インターバル|レペティション|HIIT|Iペース|Tペース|テンポ走|テンポラン|閾値走|閾値ペース|ペース走|ビルドアップ走|ダッシュ|全力|スプリント|ファルトレク|タイムトライアル|\bTT\b|坂.{0,4}(?:本|回)|(?:100|200|400|800|1000)m\s*[×x]\s*\d+/i;
const LONG_PATTERN = /ロング走|距離走|LSD/i;
const NEGATED_SESSION_PATTERN = /^(?:は|を)?\s*(?:行わない|行いません|実施しない|実施しません|入れない|入れません|含めない|含めません|不要|なし|避ける|避けます|禁止)/;

function menuBodyLines(advice: string): string[] {
  const result: string[] = [];
  for (const rawLine of advice.split("\n")) {
    const line = rawLine.trim();
    if (/メニュー全体の組み立て理由|強度の基準|調整ルール|補足|まとめ/.test(line)) break;
    if (line) result.push(line);
  }
  return result;
}

function hasActionableQuality(line: string): boolean {
  const matches = Array.from(line.matchAll(new RegExp(QUALITY_PATTERN.source, "gi")));
  return matches.some((match) => {
    const start = match.index ?? 0;
    const afterWorkout = line.slice(start + match[0].length, start + match[0].length + 16);
    return !NEGATED_SESSION_PATTERN.test(afterWorkout);
  });
}

function actionableAdviceLines(advice: string): string[] {
  return menuBodyLines(advice).filter((line) => !QUALITY_PATTERN.test(line) || hasActionableQuality(line));
}

function extractDatePrefix(line: string): string | null {
  return line.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
}

function weekKey(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return date.toISOString().slice(0, 10);
}

function parseDatedBlocks(advice: string): { date: string; text: string }[] {
  const blocks: { date: string; text: string }[] = [];
  let current: { date: string; lines: string[] } | null = null;
  for (const rawLine of advice.split("\n")) {
    const line = rawLine.trim();
    if (/メニュー全体の組み立て理由|強度の基準|調整ルール|補足|まとめ/.test(line)) break;
    const date = extractDatePrefix(line);
    if (date) {
      if (current) blocks.push({ date: current.date, text: current.lines.join("\n") });
      current = { date, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push({ date: current.date, text: current.lines.join("\n") });
  return blocks;
}

function countQualityRuns(lines: string[]): number {
  let count = 0;
  let inQualityRun = false;
  for (const line of lines) {
    const isQuality = QUALITY_PATTERN.test(line);
    const startsNewDay = /^(?:#{1,6}\s*)?(?:\d{1,2}[\/-]\d{1,2}|[月火水木金土日]曜)/.test(line);
    if (isQuality && (!inQualityRun || startsNewDay)) count += 1;
    inQualityRun = isQuality;
  }
  return count;
}

function extractField(block: string, label: "内容" | "強度" | "理由"): string | null {
  const pattern = new RegExp(`^\\s*[-*]?\\s*${label}\\s*[:：](.*)$`);
  for (const line of block.split("\n")) {
    const normalizedLine = line.replace(/\*\*/g, "");
    const value = normalizedLine.match(pattern)?.[1]?.trim();
    if (value) return value;
  }
  return null;
}

export function findScheduleViolations(
  advice: string,
  requestedDateLines: string[]
): string[] {
  const blocks = parseDatedBlocks(advice);
  const byDate = new Map(blocks.map((block) => [block.date, block.text]));
  const violations: string[] = [];
  for (const requested of requestedDateLines) {
    const date = extractDatePrefix(requested);
    if (!date) continue;
    const block = byDate.get(date);
    if (!block) {
      violations.push(`${date}のメニューがありません`);
      continue;
    }
    const content = extractField(block, "内容");
    const intensity = extractField(block, "強度");
    const reason = extractField(block, "理由");
    if (!content) violations.push(`${date}にメニューの内容がありません`);
    if (!intensity) violations.push(`${date}にメニューの強度がありません`);
    if (!reason) violations.push(`${date}にメニューの理由がありません`);

    if (requested.includes("※指定休養日")) {
      const isExplicitRest = content ? /完全休養|休養日|休養|オフ$/.test(content) : false;
      const containsExercise = content
        ? /ジョグ|ラン|走|ウォーク|筋トレ|補強|クロストレーニング|自転車|バイク|スイム/i.test(content)
        : false;
      if (!isExplicitRest || containsExercise) {
        violations.push(`${date}は指定休養日ですが休養になっていません`);
      }
    }
  }
  return violations;
}

export function findRevisionGuidanceViolations(advice: string, isRevision: boolean): string[] {
  if (!isRevision) return [];
  const violations: string[] = [];
  if (!/修正依頼への回答/.test(advice)) {
    violations.push("修正依頼に対する回答がありません");
  }
  if (!/条件付き(?:の)?提案|条件付きで提案|条件を満たす場合/.test(advice)) {
    violations.push("条件付きの代替提案がありません");
  }
  if (!/無理をしない|無理に上げない|見送った.*理由|故障.*継続/.test(advice)) {
    violations.push("無理を避ける理由がありません");
  }
  return violations;
}

export function findExplanationViolations(advice: string): string[] {
  return /メニュー全体の組み立て理由/.test(advice)
    ? []
    : ["メニュー全体の組み立て理由がありません"];
}

function blockPrescribedText(block: string): string {
  const heading = block.split("\n")[0] ?? "";
  const content = extractField(block, "内容");
  const intensity = extractField(block, "強度");
  if (content || intensity) return `${heading}\n${content ?? ""}\n${intensity ?? ""}`;
  // 旧形式や整形崩れでは理由行を除き、見出し・内容行だけを検査する。
  return block
    .split("\n")
    .filter((line) => !/(?:\*\*)?理由(?:\*\*)?\s*[:：]/.test(line))
    .join("\n");
}

export function findAdviceSafetyViolations(
  advice: string,
  constraints: LevelConstraints,
  menuDayCount = 7
): string[] {
  const lines = actionableAdviceLines(advice);
  const datedBlocks = parseDatedBlocks(advice);
  const prescribedText = datedBlocks.length > 0
    ? datedBlocks.map((block) => blockPrescribedText(block.text)).join("\n")
    : lines.join("\n");
  const actionableText = prescribedText;
  const violations: string[] = [];
  const qualityLines = (datedBlocks.length > 0 ? prescribedText.split("\n") : lines)
    .filter((line) => QUALITY_PATTERN.test(line));
  const qualityBlocks = datedBlocks.filter((block) => hasActionableQuality(blockPrescribedText(block.text)));
  if (!constraints.allowIntervals && INTERVAL_PATTERN.test(actionableText)) {
    violations.push("インターバル系の練習が含まれています");
  }

  if (datedBlocks.length > 0) {
    const sessionsByWeek = new Map<string, number>();
    for (const block of qualityBlocks) {
      const key = weekKey(block.date);
      sessionsByWeek.set(key, (sessionsByWeek.get(key) ?? 0) + 1);
    }
    if ([...sessionsByWeek.values()].some((count) => count > constraints.maxQualitySessionsPerWeek)) {
      violations.push(`ポイント練習が週あたり上限${constraints.maxQualitySessionsPerWeek}回を超えています`);
    }
  } else {
    // ISO日付を抽出できない場合も、見出しと詳細にまたがる同一セッションを1回として数える。
    // 強度説明などの末尾セクションは menuBodyLines で除外済み。
    const qualityLimit = constraints.maxQualitySessionsPerWeek * Math.ceil(menuDayCount / 7);
    const qualityRuns = countQualityRuns(lines);
    if (qualityRuns > qualityLimit) {
      violations.push(`ポイント練習が対象期間の上限${qualityLimit}回を超えています`);
    }
  }

  if (
    !constraints.allowLongAndHardSameWeek &&
    LONG_PATTERN.test(actionableText) &&
    (qualityBlocks.length > 0 || qualityLines.length > 0)
  ) {
    violations.push("ロング走と高強度練習が同じ期間に含まれています");
  }
  return [...new Set(violations)];
}

export const SAFETY_CHECK_PATTERNS = [
  "判定された負荷レベルに対して強度・ポイント練習回数が高すぎないか",
  "対象期間のすべての日付が含まれているか",
  "指定休養日に運動が入っていないか",
  "各日に内容・強度・理由が具体的に書かれているか",
  "メニュー全体の組み立て理由が書かれているか",
] as const;

function violationPattern(violation: string): string {
  if (/インターバル|ポイント練習|ロング走|高強度/.test(violation)) {
    return SAFETY_CHECK_PATTERNS[0];
  }
  if (/メニューがありません/.test(violation)) return SAFETY_CHECK_PATTERNS[1];
  if (/指定休養日/.test(violation)) return SAFETY_CHECK_PATTERNS[2];
  if (/メニューの(?:内容|強度|理由)がありません/.test(violation)) {
    return SAFETY_CHECK_PATTERNS[3];
  }
  if (/メニュー全体の組み立て理由/.test(violation)) return SAFETY_CHECK_PATTERNS[4];
  return "その他の安全・形式要件を満たしているか";
}

// 自動再生成後にも残っていた場合、ユーザーへ返す品質を満たさない違反。
// 安全性だけでなく、このアプリの学習価値に必要な説明（強度・理由・組み立て理由・修正回答）も必須とする。
const BLOCKING_VIOLATION_PATTERNS = [
  /インターバル系の練習/,
  /ポイント練習が/,
  /ロング走と高強度/,
  /のメニューがありません/,
  /指定休養日/,
  /メニューの(?:内容|強度|理由)がありません/,
  /メニュー全体の組み立て理由/,
  /修正依頼に対する回答/,
  /条件付きの代替提案/,
  /無理を避ける理由/,
];

export function isBlockingViolation(violation: string): boolean {
  return BLOCKING_VIOLATION_PATTERNS.some((pattern) => pattern.test(violation));
}

export function buildAdviceFailureMessage(
  violations: string[],
  isRevision: boolean
): string {
  const actualPatterns = [...new Set(violations.map(violationPattern))];
  const intro = isRevision
    ? "ご意見を尊重して修正を試みましたが、安全性と説明の要件を満たす修正版を作成できませんでした。ご意見が不適切という意味ではありません。"
    : "安全性と説明の要件を満たすメニューを作成できませんでした。";
  const actual = violations.length > 0
    ? [
        "今回の具体的な指摘:",
        ...violations.slice(0, 10).map((item) => `・${item}`),
        "",
        "該当する確認パターン:",
        ...actualPatterns.map((item) => `・${item}`),
      ]
    : ["今回の具体的な判定理由を取得できませんでした。"];
  const allPatterns = [
    "アプリが確認する5つの基本項目:",
    ...SAFETY_CHECK_PATTERNS.map((item, index) => `${index + 1}. ${item}`),
    ...(isRevision
      ? [
          "",
          "修正時に追加で確認する3項目:",
          "1. 修正依頼に対して、反映した点が説明されているか",
          "2. そのまま反映できない場合に、条件付きの代替提案があるか",
          "3. 無理を避ける理由が説明されているか",
        ]
      : []),
  ];
  const professionalAdvice = isRevision
    ? [
        "条件付きで強度を上げる目安:",
        "・痛みやフォームの崩れがなく、睡眠・食欲・日常の疲労感が普段どおりである",
        "・食事、水分、睡眠、軽いストレッチやマッサージなどの回復を行い、翌朝も悪化がない",
        "・条件を満たす場合も、距離・時間・強度のうち一度に上げるのは1つだけにする",
        "無理に上げない理由: 心肺より腱・骨・筋肉の適応は遅く、疲労下ではフォームと練習品質が落ち、故障で継続できなくなるためです。痛みや強い疲労が続く場合は運動を中止し、医療専門家へ相談してください。",
      ]
    : [];
  return [intro, "", ...actual, "", ...allPatterns, ...(professionalAdvice.length ? ["", ...professionalAdvice] : [])].join("\n");
}

export function levelConstraints(level: ExperienceLevel): LevelConstraints {
  switch (level) {
    case "intermediate":
      return {
        level,
        allowIntervals: true,
        maxQualitySessionsPerWeek: 1,
        allowLongAndHardSameWeek: true,
        rule:
          "中級者: ポイント練習（インターバル/テンポ/閾値）は週1回まで。" +
          "ロング走とポイント練習を同じ週に入れるのは、履歴上どちらも安定している場合のみとし、間に最低48時間のイージー日または休養を置く。",
      };
    case "advanced":
      return {
        level,
        allowIntervals: true,
        maxQualitySessionsPerWeek: 2,
        allowLongAndHardSameWeek: true,
        rule:
          "上級者: ポイント練習は週2回まで。ただし直近8週間の実績とフィードバックが裏付ける場合のみ2回にし、" +
          "自動的に2回入れない。大部分は楽なジョグで構成する。",
      };
    case "beginner":
    case "returning":
    default:
      return {
        level,
        allowIntervals: false,
        maxQualitySessionsPerWeek: 0,
        allowLongAndHardSameWeek: false,
        rule:
          (level === "returning" ? "再開期" : "初心者") +
          ": インターバルは提案しない。ポイント練習（高強度）は入れない。" +
          "ロング走と高強度を同じ週に重ねない。走行総量と習慣化を最優先し、楽なジョグまたはラン&ウォークを中心にする。" +
          "履歴がなければ距離ではなく20〜40分の会話できる強度から始め、週2〜3回と十分な休養を基本にする。" +
          "「長め」の距離は最近の最長距離から急増させない。",
      };
  }
}
