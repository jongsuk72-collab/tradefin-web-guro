"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import GradeBadge from "@/components/GradeBadge";
import Notice from "@/components/Notice";

// 위험 바이어 맞히기 — 화면 움직임만. 문제는 서버(app/game/page.tsx)가 골라 props로 준다. 점수는 저장하지 않는다.
export type GameCard = {
  id: string;
  name: string;
  countryKo: string;
  industry: string;
  paymentMethod: string;
  ar: string;
  overdue: string;
  signal: string;
  pd: number;
  pdText: string;
  grade: string;
};

export type GameRound = { left: GameCard; right: GameCard };

type Side = "left" | "right";

// 결과 얼굴: 선 아이콘(SVG) + 움직임. 이모지 대신(화면 규칙). 움직임 줄이기를 켠 사람에게는 멈춰 보인다(motion-safe).
const FACE = {
  happy: { color: "text-grade-s", motion: "motion-safe:animate-bounce", mouth: "M22 40 Q32 50 42 40", label: "웃는 얼굴" },
  meh: { color: "text-accent", motion: "motion-safe:animate-pulse", mouth: "M22 42 L42 42", label: "무표정한 얼굴" },
  sad: { color: "text-warn", motion: "motion-safe:animate-pulse", mouth: "M22 46 Q32 36 42 46", label: "실망한 얼굴" },
} as const;

function FeedbackFace({ mood }: { mood: keyof typeof FACE }) {
  const f = FACE[mood];
  return (
    <svg
      viewBox="0 0 64 64"
      width="64"
      height="64"
      role="img"
      aria-label={f.label}
      className={`shrink-0 ${f.color} ${f.motion}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    >
      <circle cx="32" cy="32" r="28" />
      <circle cx="23" cy="26" r="2.5" fill="currentColor" stroke="none" />
      <circle cx="41" cy="26" r="2.5" fill="currentColor" stroke="none" />
      <path d={f.mouth} />
      {mood === "sad" ? <path d="M41 31 Q39 36 41 38 Q43 36 41 31" fill="currentColor" stroke="none" /> : null}
    </svg>
  );
}

// 맞힌 비율에 따른 한마디: 90% 이상 · 60% 이상 · 그 아래
function feedback(score: number, total: number) {
  const r = total > 0 ? score / total : 0;
  if (r >= 0.9)
    return { mood: "happy" as const, tone: "ok" as const, title: "참 잘했어요", line: "위험 신호를 읽는 눈이 정확합니다." };
  if (r >= 0.6)
    return { mood: "meh" as const, tone: "info" as const, title: "좀 더 노력하세요", line: "조금만 더 — 연체 금액과 첫 신호를 함께 보세요." };
  return {
    mood: "sad" as const,
    tone: "warn" as const,
    title: "실망이예요",
    line: "카드의 연체 금액과 위험 신호를 다시 살펴보고 한 번 더 해 보세요.",
  };
}

export default function RiskGame({ rounds }: { rounds: GameRound[] }) {
  const router = useRouter();
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<Side | null>(null);
  const [done, setDone] = useState(false);
  // 읽어 주기(speechSynthesis) 지원 여부 — 브라우저에서만 알 수 있어 화면이 뜬 뒤에 본다
  const [canSpeak, setCanSpeak] = useState<boolean | null>(null);

  useEffect(() => {
    setCanSpeak("speechSynthesis" in window);
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  // 결과 글을 한국어로 읽어 준다. 들은 글은 어디에도 저장하거나 보내지 않는다.
  function speak(finalScore: number) {
    if (!("speechSynthesis" in window)) return;
    const fb = feedback(finalScore, total);
    const u = new SpeechSynthesisUtterance(`${total}문제 중 ${finalScore}개 맞혔습니다. ${fb.title}. ${fb.line}`);
    u.lang = "ko-KR";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  const total = rounds.length;
  const round = rounds[idx];
  const answer: Side = round.left.pd > round.right.pd ? "left" : "right";

  function pick(side: Side) {
    if (picked) return;
    setPicked(side);
    if (side === answer) setScore((s) => s + 1);
  }

  function next() {
    if (idx + 1 >= total) {
      setDone(true);
      speak(score); // '결과 보기'를 누른 순간 읽어 준다
      return;
    }
    setIdx(idx + 1);
    setPicked(null);
  }

  function restart() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setIdx(0);
    setScore(0);
    setPicked(null);
    setDone(false);
    router.refresh(); // 서버가 새 문제 10개를 고른다
  }

  if (done) {
    const fb = feedback(score, total);
    return (
      <section aria-label="결과" className="space-y-4">
        <div className="rounded-lg border border-line bg-surface p-6">
          <p className="text-sm text-muted">결과</p>
          <p className="num mt-1 text-2xl font-bold text-ink">
            {total}문제 중 {score}개 맞힘
          </p>
        </div>
        <div className="flex items-center gap-4">
          <FeedbackFace mood={fb.mood} />
          <div className="min-w-0 flex-1">
            <Notice tone={fb.tone} title={fb.title}>
              {fb.line}
            </Notice>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canSpeak ? (
            <button
              type="button"
              onClick={() => speak(score)}
              className="min-h-11 rounded-md border border-accent bg-bg px-5 font-semibold text-accent"
            >
              다시 듣기
            </button>
          ) : null}
          <button
            type="button"
            onClick={restart}
            className="min-h-11 rounded-md bg-accent px-5 font-semibold text-white"
          >
            다시 하기
          </button>
        </div>
        {canSpeak === false ? (
          <p className="text-sm text-muted">이 브라우저는 읽어 주기를 지원하지 않습니다 — Chrome · Edge에서 열어 주세요</p>
        ) : null}
      </section>
    );
  }

  const correct = picked === answer;
  const higher = round[answer];

  return (
    <section aria-label="문제" className="space-y-4">
      <p className="num text-sm text-muted">
        문제 {idx + 1}/{total} · 맞힌 수 {score}
      </p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(["left", "right"] as const).map((side) => {
          const c = round[side];
          const isAnswer = side === answer;
          const border = !picked
            ? "border-line hover:border-accent"
            : isAnswer
              ? "border-accent"
              : "border-line";
          return (
            <button
              key={side}
              type="button"
              onClick={() => pick(side)}
              disabled={picked !== null}
              aria-pressed={picked === side}
              className={`min-h-11 rounded-lg border-2 bg-bg p-4 text-left ${border} ${picked === side ? "bg-surface" : ""}`}
            >
              <span className="block font-semibold text-ink">{c.name}</span>
              <span className="block text-sm text-muted">
                {c.countryKo} · {c.industry} · {c.paymentMethod}
              </span>
              <span className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <span>
                  <span className="block text-muted">채권</span>
                  <span className="num font-semibold text-ink">{c.ar}</span>
                </span>
                <span>
                  <span className="block text-muted">연체</span>
                  <span className="num font-semibold text-ink">{c.overdue}</span>
                </span>
              </span>
              <span className="mt-2 block text-sm text-ink">신호: {c.signal}</span>
              {picked ? (
                <span className="mt-3 flex items-center gap-2 border-t border-line pt-2">
                  <span className="text-sm text-muted">위험 점수</span>
                  <span className="num font-bold text-ink">{c.pdText}</span>
                  <GradeBadge grade={c.grade} />
                  {isAnswer ? <span className="text-sm font-semibold text-accent">더 높음</span> : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {picked ? (
        <div className="space-y-3">
          <Notice
            tone={correct ? "ok" : "warn"}
            title={correct ? "맞았습니다" : `아쉽습니다 — 더 높은 쪽은 ${higher.name}`}
          />
          <button
            type="button"
            onClick={next}
            className="min-h-11 rounded-md bg-accent px-5 font-semibold text-white"
          >
            {idx + 1 >= total ? "결과 보기" : "다음 문제"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
