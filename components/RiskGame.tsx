"use client";

import { useEffect, useRef, useState } from "react";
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
type Pick = Side | "timeout";

const LIMIT_MS = 5000; // 문제당 5초
const TIMEOUT_PAUSE_MS = 1500; // 시간 초과 뒤 정답을 보여 주고 넘어가기까지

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

// 효과음: 브라우저 내장 Web Audio로 그 자리에서 만든다(소리 파일 · 패키지 없음).
type Tone = { freq: number; start: number; dur: number; type?: OscillatorType; vol?: number };

function playTones(ctx: AudioContext | null, tones: Tone[]) {
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const t of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = t.type ?? "sine";
    osc.frequency.value = t.freq;
    const v = t.vol ?? 0.15;
    gain.gain.setValueAtTime(0.0001, now + t.start);
    gain.gain.exponentialRampToValueAtTime(v, now + t.start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + t.start);
    osc.stop(now + t.start + t.dur + 0.02);
  }
}

const SFX = {
  // 남은 3–5초: 낮은 째깍 / 2초 이하: 높은 심장 박동(두 번)
  tick: [{ freq: 520, start: 0, dur: 0.06, type: "square" as const, vol: 0.06 }],
  urgent: [
    { freq: 880, start: 0, dur: 0.08, type: "square" as const, vol: 0.1 },
    { freq: 880, start: 0.16, dur: 0.08, type: "square" as const, vol: 0.1 },
  ],
  correct: [
    { freq: 660, start: 0, dur: 0.12 },
    { freq: 990, start: 0.1, dur: 0.22 },
  ],
  wrong: [{ freq: 160, start: 0, dur: 0.4, type: "sawtooth" as const, vol: 0.12 }],
  timeout: [
    { freq: 300, start: 0, dur: 0.18, type: "sawtooth" as const, vol: 0.12 },
    { freq: 200, start: 0.2, dur: 0.18, type: "sawtooth" as const, vol: 0.12 },
    { freq: 120, start: 0.4, dur: 0.35, type: "sawtooth" as const, vol: 0.12 },
  ],
};

export default function RiskGame({ rounds }: { rounds: GameRound[] }) {
  const router = useRouter();
  const [started, setStarted] = useState(false);
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [done, setDone] = useState(false);
  const [remaining, setRemaining] = useState(LIMIT_MS);
  const [soundOn, setSoundOn] = useState(true);
  // 읽어 주기(speechSynthesis) 지원 여부 — 브라우저에서만 알 수 있어 화면이 뜬 뒤에 본다
  const [canSpeak, setCanSpeak] = useState<boolean | null>(null);

  const audioRef = useRef<AudioContext | null>(null);
  const soundRef = useRef(true);
  const scoreRef = useRef(0);

  const total = rounds.length;
  const round = rounds[idx];
  const answer: Side = round.left.pd > round.right.pd ? "left" : "right";

  useEffect(() => {
    setCanSpeak("speechSynthesis" in window);
    return () => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      audioRef.current?.close();
    };
  }, []);

  function sfx(name: keyof typeof SFX) {
    if (soundRef.current) playTones(audioRef.current, SFX[name]);
  }

  // 결과 글을 한국어로 읽어 준다. 들은 글은 어디에도 저장하거나 보내지 않는다.
  function speak(finalScore: number) {
    if (!("speechSynthesis" in window)) return;
    const fb = feedback(finalScore, total);
    const u = new SpeechSynthesisUtterance(`${total}문제 중 ${finalScore}개 맞혔습니다. ${fb.title}. ${fb.line}`);
    u.lang = "ko-KR";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  // 소리는 사람이 '시작'을 누른 뒤에만 낸다(브라우저 규칙)
  function start() {
    if (!audioRef.current) {
      const Ctx =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioRef.current = Ctx ? new Ctx() : null;
    }
    void audioRef.current?.resume();
    setStarted(true);
  }

  function toggleSound() {
    soundRef.current = !soundRef.current;
    setSoundOn(soundRef.current);
  }

  function pick(side: Side) {
    if (picked || remaining <= 0) return;
    setPicked(side);
    if (side === answer) {
      scoreRef.current += 1;
      setScore(scoreRef.current);
      sfx("correct");
    } else {
      sfx("wrong");
    }
  }

  function next() {
    if (idx + 1 >= total) {
      setDone(true);
      speak(scoreRef.current);
      return;
    }
    setIdx(idx + 1);
    setPicked(null);
  }

  // 타이머가 늘 마지막 화면의 함수를 부르도록
  const nextRef = useRef(next);
  nextRef.current = next;
  const sfxRef = useRef(sfx);
  sfxRef.current = sfx;

  // 문제마다 5초 — 째깍 소리, 2초 이하는 다급한 소리, 0초면 시간 초과(틀린 것으로)
  useEffect(() => {
    if (!started || done || picked) return;
    const end = performance.now() + LIMIT_MS;
    let lastSec = Math.ceil(LIMIT_MS / 1000);
    setRemaining(LIMIT_MS);
    sfxRef.current("tick");
    const id = window.setInterval(() => {
      const left = Math.max(0, end - performance.now());
      setRemaining(left);
      const sec = Math.ceil(left / 1000);
      if (sec < lastSec && sec > 0) {
        lastSec = sec;
        sfxRef.current(sec <= 2 ? "urgent" : "tick");
      }
      if (left <= 0) {
        window.clearInterval(id);
        setPicked("timeout");
        sfxRef.current("timeout");
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [started, done, picked, idx]);

  // 시간 초과면 정답을 잠깐 보여 주고 저절로 다음 문제로
  useEffect(() => {
    if (picked !== "timeout") return;
    const t = window.setTimeout(() => nextRef.current(), TIMEOUT_PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [picked]);

  function restart() {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    scoreRef.current = 0;
    setIdx(0);
    setScore(0);
    setPicked(null);
    setDone(false);
    setStarted(false);
    setRemaining(LIMIT_MS);
    router.refresh(); // 서버가 새 문제 10개를 고른다
  }

  const soundButton = (
    <button
      type="button"
      onClick={toggleSound}
      aria-pressed={soundOn}
      className="min-h-11 rounded-md border border-line bg-bg px-4 text-sm text-ink"
    >
      {soundOn ? "소리 끄기" : "소리 켜기"}
    </button>
  );

  if (!started) {
    return (
      <section aria-label="시작" className="space-y-4">
        <div className="space-y-1 rounded-lg border border-line bg-surface p-6">
          <p className="font-semibold text-ink">규칙</p>
          <p className="text-ink">
            문제마다 <span className="num font-semibold">5초</span> 안에 위험 점수가 더 높은 바이어를 고르세요.
          </p>
          <p className="text-ink">시간이 지나면 틀린 것으로 치고 다음 문제로 넘어갑니다.</p>
          <p className="text-sm text-muted">효과음이 나옵니다 — 소리를 켜 두세요.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={start}
            className="min-h-11 rounded-md bg-accent px-6 font-semibold text-white"
          >
            시작
          </button>
          {soundButton}
        </div>
      </section>
    );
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
  const secLeft = Math.ceil(remaining / 1000);
  const urgent = !picked && secLeft <= 2;
  const barPct = Math.max(0, Math.min(100, (remaining / LIMIT_MS) * 100));

  return (
    <section aria-label="문제" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="num text-sm text-muted">
          문제 {idx + 1}/{total} · 맞힌 수 {score}
        </p>
        {soundButton}
      </div>

      <div className="space-y-1">
        <p
          className={`num text-sm font-semibold ${urgent ? "text-warn motion-safe:animate-pulse" : "text-ink"}`}
          aria-live="off"
        >
          {picked ? "멈춤" : `남은 시간 ${secLeft}초`}
        </p>
        <div className="h-2 w-full overflow-hidden rounded bg-surface" aria-hidden="true">
          <div className={`h-full ${urgent ? "bg-warn" : "bg-accent"}`} style={{ width: `${picked ? 0 : barPct}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(["left", "right"] as const).map((side) => {
          const c = round[side];
          const isAnswer = side === answer;
          const border = !picked
            ? urgent
              ? "border-warn"
              : "border-line hover:border-accent"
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

      {picked === "timeout" ? (
        <Notice tone="warn" title={`시간 초과 — 더 높은 쪽은 ${higher.name}`}>
          잠시 뒤 {idx + 1 >= total ? "결과로" : "다음 문제로"} 넘어갑니다.
        </Notice>
      ) : picked ? (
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
