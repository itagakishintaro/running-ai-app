import { useState, useEffect } from "react";
import { httpsCallable } from "firebase/functions";
import { doc, getDoc } from "firebase/firestore";
import { Sparkles } from "lucide-react";
import { functions, db } from "../firebase";
import { useAuth } from "../hooks/useAuth";
import { Card, Field, Input, Button, Chip, EmptyState, controlClass } from "../components/ui";
import { Markdown } from "../components/Markdown";
import { toLocalDateString } from "../types";

type InferredLevel = "beginner" | "returning" | "intermediate" | "advanced";

interface AdviceRequest {
  startDate: string;
  endDate: string;
  restDays: string[];
  condition: string;
  isReturning: boolean;
  athleteFeedback: string;
  revisionFeedback?: string;
  revisionBaseAdvice?: string;
}

interface AdviceResult {
  advice: string;
  startDate: string;
  endDate: string;
  effectiveLevel: InferredLevel;
  revised: boolean;
}

function defaultStartDate(): string {
  return toLocalDateString();
}

function defaultEndDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 6);
  return toLocalDateString(d);
}

function maxEndDate(startDate: string): string {
  if (!startDate) return "";
  const d = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  d.setDate(d.getDate() + 13);
  return toLocalDateString(d);
}

const LEVEL_LABELS: Record<InferredLevel, string> = {
  beginner: "初心者相当",
  returning: "再開期",
  intermediate: "中級者相当",
  advanced: "上級者相当",
};

const CONDITION_OPTIONS = [
  { label: "絶好調", tone: "green" },
  { label: "良い", tone: "blue" },
  { label: "普通", tone: "gray" },
  { label: "悪い", tone: "orange" },
  { label: "最悪", tone: "red" },
] as const;

const REVISION_SUGGESTIONS = [
  "全体的に軽すぎる",
  "全体的にきつすぎる",
  "走る距離を増やしたい",
  "ポイント練習を調整したい",
  "任意の休養日の配置を変えたい",
] as const;

export function Advice() {
  const { user } = useAuth();
  const [advice, setAdvice] = useState("");
  const [adviceGeneratedAt, setAdviceGeneratedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState("");
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [restDays, setRestDays] = useState<string[]>([]);
  const [condition, setCondition] = useState<string>("普通");
  const [isReturning, setIsReturning] = useState(false);
  const [effectiveLevel, setEffectiveLevel] = useState<InferredLevel | null>(null);
  const [athleteFeedback, setAthleteFeedback] = useState("");
  const [revisionFeedback, setRevisionFeedback] = useState("");
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionError, setRevisionError] = useState("");

  useEffect(() => {
    if (!user) { setInitialLoading(false); return; }
    getDoc(doc(db, "users", user.uid, "data", "advice"))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setAdvice(data.advice ?? "");
          setAdviceGeneratedAt(data.generatedAt?.toDate() ?? null);
          if (Array.isArray(data.restDays)) setRestDays(data.restDays);
          if (typeof data.condition === "string") setCondition(data.condition);
          if (typeof data.athleteFeedback === "string") setAthleteFeedback(data.athleteFeedback);
          setIsReturning(data.isReturning === true || data.experienceLevel === "returning");
          if (Object.prototype.hasOwnProperty.call(LEVEL_LABELS, data.effectiveLevel)) {
            setEffectiveLevel(data.effectiveLevel as InferredLevel);
          }
        }
      })
      .catch((loadError) => {
        console.error(loadError);
        setError("保存済みのアドバイスを読み込めませんでした。再読み込みしてください。");
      })
      .finally(() => setInitialLoading(false));
  }, [user]);

  const getAdvice = async () => {
    if (!user) return;
    if (!startDate || !endDate || endDate < startDate) {
      setError("メニュー期間を正しく指定してください。");
      return;
    }
    const days = Math.round(
      (new Date(`${endDate}T00:00:00`).getTime() - new Date(`${startDate}T00:00:00`).getTime()) /
        86_400_000
    ) + 1;
    if (days > 14) {
      setError("一度に作成できるメニューは14日以内です。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      // Claudeの生成に60秒以上かかることがあるため、SDKデフォルト(70秒)より長く設定。
      // Functions側のtimeoutSeconds: 300と対応。
      const fn = httpsCallable<AdviceRequest, AdviceResult>(
        functions,
        "getTrainingAdvice",
        { timeout: 300_000 }
      );
      const result = await fn({
        startDate,
        endDate,
        restDays,
        condition,
        isReturning,
        athleteFeedback,
      });
      setAdvice(result.data.advice);
      setAdviceGeneratedAt(new Date());
      setStartDate(result.data.startDate);
      setEndDate(result.data.endDate);
      setEffectiveLevel(result.data.effectiveLevel);
      setAthleteFeedback("");
    } catch (e) {
      const rawMessage = e instanceof Error ? e.message.replace(/^.*?:\s*/, "") : "";
      const knownJapaneseMessage = /[ぁ-んァ-ヶ一-龠]/.test(rawMessage);
      setError(
        knownJapaneseMessage
          ? rawMessage
          : "アドバイスの取得に失敗しました。通信状況を確認し、時間をおいてもう一度お試しください。"
      );
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const reviseAdvice = async () => {
    if (!user || !advice) return;
    const feedback = revisionFeedback.trim();
    if (!feedback) {
      setRevisionError("どのように変更したいか入力してください。");
      return;
    }

    setRevisionLoading(true);
    setRevisionError("");
    try {
      const fn = httpsCallable<AdviceRequest, AdviceResult>(
        functions,
        "getTrainingAdvice",
        { timeout: 300_000 }
      );
      const result = await fn({
        startDate,
        endDate,
        restDays,
        condition,
        isReturning,
        athleteFeedback,
        revisionFeedback: feedback,
        revisionBaseAdvice: advice,
      });
      setAdvice(result.data.advice);
      setAdviceGeneratedAt(new Date());
      setStartDate(result.data.startDate);
      setEndDate(result.data.endDate);
      setEffectiveLevel(result.data.effectiveLevel);
      setRevisionFeedback("");
    } catch (e) {
      const rawMessage = e instanceof Error ? e.message.replace(/^.*?:\s*/, "") : "";
      setRevisionError(
        /[ぁ-んァ-ヶ一-龠]/.test(rawMessage)
          ? rawMessage
          : "メニューの修正に失敗しました。通信状況を確認し、もう一度お試しください。"
      );
      console.error(e);
    } finally {
      setRevisionLoading(false);
    }
  };

  if (initialLoading) return <EmptyState message="読み込み中..." />;

  return (
    <div>
      <h2 className="text-xl font-bold text-gray-900 mb-2">AIトレーニングアドバイス</h2>
      <p className="text-sm text-gray-500 mb-5">
        あなたのプロフィール・目標・トレーニング履歴をもとに、トレーニングメニューを提案します。
      </p>

      <Card className="mb-4 space-y-4">
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-3">
          <p className="text-sm font-medium text-blue-900">
            練習レベルは目標設定と直近8週間の履歴から自動判定します
          </p>
          <p className="text-xs text-blue-700 mt-1">
            現在タイムはペース設定に、走行頻度・週平均距離・最長距離は練習負荷の判定に使います。
          </p>
          {effectiveLevel && (
            <p className="text-sm font-semibold text-blue-900 mt-2">
              最新の自動判定: {LEVEL_LABELS[effectiveLevel]}
            </p>
          )}
        </div>
        <label className="flex items-start gap-2.5 cursor-pointer rounded-xl border border-gray-200 p-3">
          <input
            type="checkbox"
            checked={isReturning}
            onChange={(event) => setIsReturning(event.target.checked)}
            className="w-4 h-4 mt-0.5 rounded border-gray-300"
          />
          <span>
            <span className="block text-sm font-medium text-gray-800">
              故障・病気・長期休養からの再開である
            </span>
            <span className="block text-xs text-gray-500 mt-0.5">
              チェックすると、過去のタイムや走行量にかかわらず再開期として安全なメニューにします。
            </span>
          </span>
        </label>
        <div className="flex gap-4">
          <Field label="メニュー開始日" className="flex-1">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="メニュー終了日" className="flex-1">
            <Input
              type="date"
              value={endDate}
              min={startDate}
              max={maxEndDate(startDate)}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>
        </div>
        <div>
          <p className="text-sm font-medium text-gray-700 mb-2">トレーニングできない曜日</p>
          <div className="flex gap-3 flex-wrap">
            {["月", "火", "水", "木", "金", "土", "日"].map((day) => (
              <label key={day} className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={restDays.includes(day)}
                  onChange={(e) => {
                    setRestDays(e.target.checked
                      ? [...restDays, day]
                      : restDays.filter((d) => d !== day));
                  }}
                  className="w-4 h-4 rounded border-gray-300"
                />
                <span className="text-sm text-gray-700">{day}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-gray-700 mb-2">現在の体調</p>
          <div className="flex gap-2 flex-wrap">
            {CONDITION_OPTIONS.map(({ label, tone }) => (
              <Chip
                key={label}
                tone={tone}
                selected={condition === label}
                onClick={() => setCondition(label)}
              >
                {label}
              </Chip>
            ))}
          </div>
        </div>
        <Field label="メニュー生成前のコンディション補足（任意）">
          <textarea
            value={athleteFeedback}
            onChange={(e) => setAthleteFeedback(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="例: 右膝に違和感がある、睡眠不足が続いている、今週は残業が多い"
            className={controlClass}
          />
          <p className="text-xs text-gray-500 mt-1">
            生成前に考慮してほしい疲労・痛み・生活予定を書いてください（{athleteFeedback.length}/1000文字）。
          </p>
        </Field>
      </Card>

      <Button
        onClick={getAdvice}
        loading={loading}
        size="lg"
        className="w-full mb-5"
      >
        {loading ? (
          "AIが考えています..."
        ) : (
          <>
            <Sparkles className="w-5 h-5" />
            トレーニングメニューを提案してもらう
          </>
        )}
      </Button>

      {error && (
        <div role="alert" aria-live="assertive" className="whitespace-pre-line bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 mb-4">
          {error}
        </div>
      )}

      {advice && (
        <div className="space-y-4">
          <Card padding="md">
            {adviceGeneratedAt && (
              <p className="text-xs text-gray-400 mb-4">
                生成日時: {adviceGeneratedAt.toLocaleString("ja-JP")}
              </p>
            )}
            <Markdown>{advice}</Markdown>
          </Card>

          <Card className="space-y-3">
            <div>
              <h3 className="text-base font-bold text-gray-900">このメニューを修正する</h3>
              <p className="text-sm text-gray-500 mt-1">
                今表示されているメニューへの意見を送ると、日付と休養条件を保ったまま修正版を作ります。
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              {REVISION_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setRevisionFeedback(suggestion)}
                  className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
            <Field label="修正してほしい内容">
              <textarea
                value={revisionFeedback}
                onChange={(event) => setRevisionFeedback(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="例: 全体的に軽すぎます。ジョグの総時間を少し増やし、週1回だけ安全な刺激を入れてください"
                className={controlClass}
              />
              <p className="text-xs text-gray-500 mt-1">
                「軽すぎる／きつすぎる」に加え、変えたい曜日・距離・時間を書くと具体的に調整できます（{revisionFeedback.length}/1000文字）。
              </p>
            </Field>
            <details className="rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-600">
              <summary className="cursor-pointer font-medium text-gray-700">
                修正版を作れない場合に確認する5項目
              </summary>
              <ol className="list-decimal pl-5 mt-2 space-y-1">
                <li>判定された負荷レベルに対して強度やポイント練習回数が高すぎないか</li>
                <li>対象期間のすべての日付が含まれているか</li>
                <li>指定休養日に運動が入っていないか</li>
                <li>各日に内容・強度・理由が具体的に書かれているか</li>
                <li>メニュー全体の組み立て理由が書かれているか</li>
              </ol>
            </details>
            {revisionError && (
              <div role="alert" aria-live="assertive" className="whitespace-pre-line bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                {revisionError}
              </div>
            )}
            <Button
              onClick={reviseAdvice}
              loading={revisionLoading}
              className="w-full"
            >
              {revisionLoading ? "AIがメニューを調整しています..." : "この意見でメニューを修正する"}
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}
