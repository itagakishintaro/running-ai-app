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

interface AdviceResult {
  advice: string;
  startDate: string;
  endDate: string;
  effectiveLevel: InferredLevel;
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

  useEffect(() => {
    if (!user) { setInitialLoading(false); return; }
    getDoc(doc(db, "users", user.uid, "data", "advice"))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setAdvice(data.advice ?? "");
          setAdviceGeneratedAt(data.generatedAt?.toDate() ?? null);
          if (Array.isArray(data.restDays)) setRestDays(data.restDays);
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
      const fn = httpsCallable<{
        startDate: string;
        endDate: string;
        restDays: string[];
        condition: string;
        isReturning: boolean;
        athleteFeedback: string;
      }, AdviceResult>(functions, "getTrainingAdvice", { timeout: 300_000 });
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
            現在タイムによる走力と、走行頻度・週平均距離・最長距離による負荷耐性のうち、安全側を基準にします。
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
        <Field label="前回メニューへのフィードバック（任意）">
          <textarea
            value={athleteFeedback}
            onChange={(e) => setAthleteFeedback(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="例: インターバルの翌日まで疲れた、右膝に違和感がある、ジョグはもっと楽にしたい"
            className={controlClass}
          />
          <p className="text-xs text-gray-500 mt-1">
            疲労・痛み・生活予定・前回できなかった内容を書くと、次のメニューを調整します（{athleteFeedback.length}/1000文字）。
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
        <div role="alert" aria-live="assertive" className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 mb-4">
          {error}
        </div>
      )}

      {advice && (
        <Card padding="md">
          {adviceGeneratedAt && (
            <p className="text-xs text-gray-400 mb-4">
              生成日時: {adviceGeneratedAt.toLocaleString("ja-JP")}
            </p>
          )}
          <Markdown>{advice}</Markdown>
        </Card>
      )}
    </div>
  );
}
