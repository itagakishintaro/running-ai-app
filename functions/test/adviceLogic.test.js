const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildAdviceFailureMessage,
  buildMenuDateLines,
  computeEffectiveLevel,
  findAdviceSafetyViolations,
  findExplanationViolations,
  findRevisionGuidanceViolations,
  findScheduleViolations,
  inferGoalLevel,
  isBlockingViolation,
  levelConstraints,
  normalizeAdviceInput,
  recommendWeeklyVolumeRange,
  summarizeTrainingLoad,
} = require("../lib/adviceLogic.js");

test("normalizes defaults and marks requested rest days", () => {
  const input = normalizeAdviceInput(
    { restDays: ["月"], condition: "普通", isReturning: true },
    "2026-12-11"
  );
  assert.equal(input.startDate, "2026-12-11");
  assert.equal(input.endDate, "2026-12-17");
  assert.equal(input.isReturning, true);
  assert.deepEqual(buildMenuDateLines(input.startDate, input.endDate, input.restDays), [
    "2026-12-11（金）",
    "2026-12-12（土）",
    "2026-12-13（日）",
    "2026-12-14（月） ※指定休養日",
    "2026-12-15（火）",
    "2026-12-16（水）",
    "2026-12-17（木）",
  ]);
});

test("rejects invalid, reversed, and overlong menu ranges", () => {
  assert.throws(() => normalizeAdviceInput({ startDate: "", endDate: "bad" }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ startDate: "2026-12-12", endDate: "2026-12-11" }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ startDate: "2026-12-01", endDate: "2026-12-15" }, "2026-12-11"));
});

test("rejects unknown conditions, invalid returning flags, weekdays, and oversized feedback", () => {
  assert.throws(() => normalizeAdviceInput({ condition: "最高" }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ isReturning: "yes" }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ restDays: ["everyday"] }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ athleteFeedback: "a".repeat(1001) }, "2026-12-11"));
  assert.throws(() => normalizeAdviceInput({ revisionFeedback: "a".repeat(1001) }, "2026-12-11"));
  assert.equal(
    normalizeAdviceInput({ revisionFeedback: "  軽すぎる  ", revisionBaseAdvice: "menu" }, "2026-12-11").revisionFeedback,
    "軽すぎる"
  );
  assert.throws(() => normalizeAdviceInput({ revisionBaseAdvice: "a".repeat(10001) }, "2026-12-11"));
});

test("classifies sparse history conservatively and ignores future/rest records", () => {
  const summary = summarizeTrainingLoad([
    { date: "2026-12-10", type: "jog", distanceKm: 5 },
    { date: "2026-12-12", type: "interval", distanceKm: 10 },
    { date: "2026-12-09", type: "rest", distanceKm: 100 },
    { date: "invalid", type: "jog", distanceKm: 10 },
  ], "2026-12-11");
  assert.equal(summary.runCount, 1);
  assert.equal(summary.recentSevenDayDistanceKm, 5);
  assert.equal(summary.longestRunKm, 5);
  assert.equal(summary.observedLevel, "beginner");
});

test("recognizes an established training base without relying on one week", () => {
  const trainings = [];
  for (let week = 0; week < 8; week += 1) {
    for (let run = 0; run < 4; run += 1) {
      const date = new Date("2026-12-11T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - week * 7 - run);
      trainings.push({
        date: date.toISOString().slice(0, 10),
        type: run === 0 ? "tempo" : "jog",
        distanceKm: 11,
      });
    }
  }
  const summary = summarizeTrainingLoad(trainings, "2026-12-11");
  assert.equal(summary.runCount, 32);
  assert.equal(summary.averageWeeklyDistanceKm, 44);
  assert.equal(summary.observedLevel, "advanced");
  assert.equal(summary.qualitySessionCount, 8);
});

test("regular moderate-volume runners are not reset to beginner plans", () => {
  const trainings = [];
  for (let week = 0; week < 3; week += 1) {
    for (let run = 0; run < 2; run += 1) {
      const date = new Date("2026-12-11T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - week * 7 - run * 2);
      trainings.push({ date: date.toISOString().slice(0, 10), type: "jog", distanceKm: 6 });
    }
  }
  const summary = summarizeTrainingLoad(trainings, "2026-12-11");
  assert.equal(summary.observedLevel, "intermediate");
});

test("weekly volume guidance maintains the current base without large jumps", () => {
  const load = {
    runCount: 16,
    activeWeeks: 8,
    totalDistanceKm: 160,
    averageWeeklyDistanceKm: 20,
    recentSevenDayDistanceKm: 22,
    longestRunKm: 10,
    qualitySessionCount: 2,
    observedLevel: "intermediate",
  };
  const normal = recommendWeeklyVolumeRange(load, "普通", false);
  assert.deepEqual(normal, { lowerKm: 19, upperKm: 22, basis: "recent-and-average" });
  const recovery = recommendWeeklyVolumeRange(load, "悪い", false);
  assert.ok(recovery.upperKm < normal.lowerKm);
  const afterGap = recommendWeeklyVolumeRange({
    ...load,
    averageWeeklyDistanceKm: 50,
    recentSevenDayDistanceKm: 1,
  }, "普通", false);
  assert.ok(afterGap.upperKm <= 7, `gap recovery was too aggressive: ${afterGap.upperKm}km`);
  const reducedWeek = recommendWeeklyVolumeRange({
    ...load,
    averageWeeklyDistanceKm: 50,
    recentSevenDayDistanceKm: 20,
  }, "普通", false);
  assert.ok(reducedWeek.upperKm <= 29, `reduced week jumped too fast: ${reducedWeek.upperKm}km`);
  assert.equal(recommendWeeklyVolumeRange({ ...load, averageWeeklyDistanceKm: 0 }, "普通", false), null);
});

test("cross-training does not inflate running load", () => {
  const trainings = [];
  for (let week = 0; week < 8; week += 1) {
    for (let session = 0; session < 5; session += 1) {
      const date = new Date("2026-12-11T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - week * 7 - session);
      trainings.push({ date: date.toISOString().slice(0, 10), type: "cross", distanceKm: 20 });
    }
  }
  const summary = summarizeTrainingLoad(trainings, "2026-12-11");
  assert.equal(summary.runCount, 0);
  assert.equal(summary.averageWeeklyDistanceKm, 0);
  assert.equal(summary.observedLevel, "beginner");
});

test("old volume without a recent running base is downgraded", () => {
  const trainings = [];
  for (let week = 2; week < 8; week += 1) {
    for (let run = 0; run < 5; run += 1) {
      const date = new Date("2026-12-11T00:00:00Z");
      date.setUTCDate(date.getUTCDate() - week * 7 - run);
      trainings.push({ date: date.toISOString().slice(0, 10), type: "jog", distanceKm: 12 });
    }
  }
  const summary = summarizeTrainingLoad(trainings, "2026-12-11");
  assert.equal(summary.recentSevenDayDistanceKm, 0);
  assert.equal(summary.observedLevel, "beginner");
});

test("infers running ability from current times, never target times", () => {
  assert.equal(inferGoalLevel([{ marathonType: "full", currentTimeSec: 3.25 * 3600 }]), "advanced");
  assert.equal(inferGoalLevel([{ marathonType: "full", currentTimeSec: 4.25 * 3600 }]), "intermediate");
  assert.equal(inferGoalLevel([{ marathonType: "full", currentTimeSec: 5 * 3600 }]), "beginner");
  assert.equal(inferGoalLevel([{ marathonType: "half", currentTimeSec: 2 * 3600 }]), "intermediate");
  assert.equal(inferGoalLevel([{ marathonType: "half", currentTimeSec: 1.5 * 3600 }]), "advanced");
  // 複数の現在タイムが食い違う場合は、より安全な分類を採用する
  assert.equal(inferGoalLevel([
    { marathonType: "half", currentTimeSec: 1.5 * 3600 },
    { marathonType: "full", currentTimeSec: 5 * 3600 },
  ]), "beginner");
  assert.equal(inferGoalLevel([{ marathonType: "full", targetTimeSec: 3 * 3600 }]), null);
  assert.equal(inferGoalLevel([{ goalType: "trail", currentTimeSec: 3 * 3600 }]), null);
});

test("effective level uses recent load tolerance while current time informs pace", () => {
  assert.equal(computeEffectiveLevel("advanced", "beginner"), "beginner");
  assert.equal(computeEffectiveLevel("intermediate", "beginner"), "beginner");
  // 遅い現在タイムだけを理由に、継続して高い負荷をこなすランナーを初心者扱いしない
  assert.equal(computeEffectiveLevel("beginner", "advanced"), "advanced");
  assert.equal(computeEffectiveLevel("beginner", "intermediate"), "intermediate");
  assert.equal(computeEffectiveLevel("intermediate", "intermediate"), "intermediate");
  assert.equal(computeEffectiveLevel("advanced", "advanced"), "advanced");
  assert.equal(computeEffectiveLevel(null, "intermediate"), "intermediate");
  // 再開期の申告は過去タイムや実績より常に優先する
  assert.equal(computeEffectiveLevel("advanced", "advanced", true), "returning");
});

test("beginner and returning levels forbid intervals and same-week long+hard", () => {
  for (const level of ["beginner", "returning"]) {
    const c = levelConstraints(level);
    assert.equal(c.allowIntervals, false);
    assert.equal(c.maxQualitySessionsPerWeek, 0);
    assert.equal(c.allowLongAndHardSameWeek, false);
  }
});

test("intermediate allows one quality session, advanced at most two", () => {
  const mid = levelConstraints("intermediate");
  assert.equal(mid.allowIntervals, true);
  assert.equal(mid.maxQualitySessionsPerWeek, 1);
  const adv = levelConstraints("advanced");
  assert.equal(adv.maxQualitySessionsPerWeek, 2);
});

test("beginner advice safety check catches hard sessions", () => {
  const constraints = levelConstraints("beginner");
  const violations = findAdviceSafetyViolations(
    "火曜: インターバル 400m×6\n日曜: LSD 90分\n## メニュー全体の組み立て理由\n回復",
    constraints
  );
  assert.ok(violations.some((item) => item.includes("インターバル")));
  assert.ok(violations.some((item) => item.includes("ポイント")));
  assert.ok(violations.some((item) => item.includes("ロング走")));
});

test("beginner advice safety check allows easy plans and negated cautions", () => {
  const constraints = levelConstraints("beginner");
  assert.deepEqual(
    findAdviceSafetyViolations("火曜: 30分の楽なジョグ\n木曜: 休養\nインターバルは実施しない\n## メニュー全体の組み立て理由\n回復", constraints),
    []
  );
  assert.deepEqual(findAdviceSafetyViolations("インターバルは行いません\n## メニュー全体の組み立て理由\n回復", constraints), []);
});

test("beginner safety check catches synonyms and unrelated negation", () => {
  const constraints = levelConstraints("beginner");
  assert.ok(findAdviceSafetyViolations("火曜: 痛みなし、インターバル400m×6\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(findAdviceSafetyViolations("火曜: インターバル400m×6（痛みなし）\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(findAdviceSafetyViolations("火曜: 坂ダッシュ10本\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(findAdviceSafetyViolations("火曜: 全力200m×8\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(findAdviceSafetyViolations("火曜: 閾値ペースで15分\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(findAdviceSafetyViolations("火曜: ファルトレク20分\n## メニュー全体の組み立て理由\n回復", constraints).length > 0);
  assert.ok(
    findAdviceSafetyViolations("火曜: インターバルは行わないが、テンポ走20分\n## メニュー全体の組み立て理由\n回復", constraints).length > 0
  );
});

test("schedule check requires every date and enforces rest days", () => {
  const requested = [
    "2026-12-01（火）",
    "2026-12-02（水） ※指定休養日",
  ];
  assert.deepEqual(
    findScheduleViolations(
      "## 2026-12-01（火）\n**内容:** 楽なジョグ30分\n**強度:** RPE2\n**理由:** 有酸素の土台作り\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:** 前日の疲労回復",
      requested
    ),
    []
  );
  assert.ok(
    findScheduleViolations("## 2026-12-01（火）\n楽なジョグ30分", requested)
      .some((item) => item.includes("2026-12-02のメニューがありません"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n楽なジョグ30分\n## 2026-12-02（水）\nジョグ20分",
      requested
    ).some((item) => item.includes("指定休養日"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n楽なジョグ30分\n## 2026-12-02（水）\n休養せずジョグ30分",
      requested
    ).some((item) => item.includes("指定休養日"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n楽なジョグ30分\n理由: 有酸素の土台作り\n## 2026-12-02（水）\nオフロード走30分",
      requested
    ).some((item) => item.includes("指定休養日"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n**内容:** 楽なジョグ30分\n**強度:** RPE2\n**理由:** 有酸素の土台作り\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:** 前日のジョグから回復",
      requested
    ).every((item) => !item.includes("指定休養日"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n**内容:** テンポ走20分\n**強度:** RPE6\n**理由:** 閾値付近の刺激\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:** 前日のテンポ走の疲労を回復",
      requested
    ).every((item) => !item.includes("指定休養日"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n**内容:** 楽なジョグ30分\n**強度:** RPE2\n**理由:** 土台作り\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:**",
      requested
    ).some((item) => item.includes("2026-12-02にメニューの理由がありません"))
  );
  assert.ok(
    findScheduleViolations(
      "## 2026-12-01（火）\n**内容:** 楽なジョグ30分\n**理由:** 土台作り\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:** 回復",
      requested
    ).some((item) => item.includes("2026-12-01にメニューの強度がありません"))
  );
});

test("reason text mentioning prior quality work is not counted as another session", () => {
  const constraints = levelConstraints("intermediate");
  assert.deepEqual(
    findAdviceSafetyViolations(
      "## 2026-12-01（火）\n**内容:** テンポ走20分\n**強度:** RPE6\n**理由:** 閾値刺激\n## 2026-12-02（水）\n**内容:** 完全休養\n**強度:** 休養\n**理由:** 前日のテンポ走の疲労を回復\n## メニュー全体の組み立て理由\n回復",
      constraints,
      7
    ),
    []
  );
  const beginnerConstraints = levelConstraints("beginner");
  assert.ok(
    findAdviceSafetyViolations(
      "## 2026-12-01（火） インターバル\n**内容:** 速めに1分×6本、合間2分歩く\n**強度:** RPE8\n**理由:** スピード刺激\n## メニュー全体の組み立て理由\n回復",
      beginnerConstraints,
      7
    ).some((item) => item.includes("インターバル"))
  );
});

test("revision guidance explains conditions and reasons", () => {
  const complete = `
## 修正依頼への回答
- 反映した点: ジョグを延長
- 条件付きの提案: 痛みがなく睡眠が普段どおりの条件を満たす場合に流しを追加
- 見送った点と理由: 無理に上げない。故障すると継続できないため
`;
  assert.deepEqual(findRevisionGuidanceViolations(complete, true), []);
  assert.deepEqual(findRevisionGuidanceViolations("", false), []);
  assert.equal(findRevisionGuidanceViolations("修正しました", true).length, 3);
});

test("required safety and learning violations are blocking", () => {
  assert.equal(isBlockingViolation("インターバル系の練習が含まれています"), true);
  assert.equal(isBlockingViolation("ポイント練習が週あたり上限0回を超えています"), true);
  assert.equal(isBlockingViolation("ロング走と高強度練習が同じ期間に含まれています"), true);
  assert.equal(isBlockingViolation("2026-12-18のメニューがありません"), true);
  assert.equal(isBlockingViolation("2026-12-18は指定休養日ですが休養になっていません"), true);
  assert.equal(isBlockingViolation("2026-12-18にメニューの内容がありません"), true);
  assert.equal(isBlockingViolation("2026-12-18にメニューの強度がありません"), true);
  assert.equal(isBlockingViolation("2026-12-18にメニューの理由がありません"), true);
  assert.equal(isBlockingViolation("メニュー全体の組み立て理由がありません"), true);
  assert.equal(isBlockingViolation("修正依頼に対する回答がありません"), true);
  assert.equal(isBlockingViolation("条件付きの代替提案がありません"), true);
  assert.equal(isBlockingViolation("無理を避ける理由がありません"), true);
});

test("failure message names actual and all five check patterns", () => {
  const message = buildAdviceFailureMessage([
    "ポイント練習が週あたり上限0回を超えています",
    "2026-12-02にメニューの理由がありません",
  ], true);
  assert.match(message, /ご意見を尊重/);
  assert.match(message, /今回の具体的な指摘/);
  assert.match(message, /2026-12-02にメニューの理由がありません/);
  assert.match(message, /該当する確認パターン/);
  assert.match(message, /アプリが確認する5つの基本項目/);
  assert.match(message, /修正時に追加で確認する3項目/);
  assert.match(message, /条件付きで強度を上げる目安/);
  assert.match(message, /腱・骨・筋肉/);
});

test("overall plan explanation is required", () => {
  assert.deepEqual(findExplanationViolations("## メニュー全体の組み立て理由\n総量を維持"), []);
  assert.ok(findExplanationViolations("日別メニューのみ").length > 0);
});

test("intermediate safety check enforces one quality session per week", () => {
  const constraints = levelConstraints("intermediate");
  const violations = findAdviceSafetyViolations(
    "火曜: テンポ走20分\n金曜: インターバル400m×6\n## メニュー全体の組み立て理由\n回復",
    constraints,
    7
  );
  assert.ok(violations.some((item) => item.includes("上限1回")));
  // 14日間なら各週1回、合計2回を許容する
  assert.deepEqual(
    findAdviceSafetyViolations(
      "2026-12-01: テンポ走20分\n2026-12-08: インターバル400m×6\n## メニュー全体の組み立て理由\n回復",
      constraints,
      14
    ),
    []
  );
  // 同じ週に2回なら、14日間全体で2回以内でも違反
  assert.ok(
    findAdviceSafetyViolations(
      "### 2026-12-01（火）\n- テンポ走20分\n### 2026-12-04（金）\n- インターバル400m×6\n### 強度の基準\nテンポ走はRPE6\n## メニュー全体の組み立て理由\n回復",
      constraints,
      14
    ).some((item) => item.includes("週あたり上限1回"))
  );
  // 1回の練習を見出しと詳細の2行で書いても、1セッションとして数える
  assert.deepEqual(
    findAdviceSafetyViolations(
      "### 2026-12-01（火） テンポ走\n- テンポ走20分（RPE6）\n**強度の基準**\nテンポ走はRPE6〜7\n## メニュー全体の組み立て理由\n回復",
      constraints,
      7
    ),
    []
  );
  // ISO形式でない日付でも、見出し＋詳細を同一セッションとして数え、末尾説明は除外する
  assert.deepEqual(
    findAdviceSafetyViolations(
      "## 12/1（火）テンポ走\n- テンポ走20分（RPE6）\n**強度の基準**\nテンポ走はRPE6〜7\n## メニュー全体の組み立て理由\n回復",
      constraints,
      7
    ),
    []
  );
});
