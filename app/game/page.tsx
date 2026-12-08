import PageHeader from "@/components/PageHeader";
import RiskGame, { type GameCard, type GameRound } from "@/components/RiskGame";
import { getBuyers, type Buyer } from "@/lib/buyers";
import { pct, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "누가 누가 더 위험할까?" };

const ROUNDS = 10;

// 카드에 쓸 값만 서버에서 글자로 만들어 넘긴다(150곳 전부를 브라우저로 보내지 않는다).
function toCard(b: Buyer): GameCard {
  return {
    id: b.id,
    name: b.name,
    countryKo: b.countryKo,
    industry: b.industry,
    paymentMethod: b.paymentMethod,
    ar: usd(b.openArUsd),
    overdue: usd(b.overdueUsd),
    signal: b.signals[0] ?? "표시된 신호 없음",
    pd: b.pd30d,
    pdText: pct(b.pd30d),
    grade: b.grade,
  };
}

// 섞은 뒤 앞에서부터 위험 점수가 서로 다른 두 곳씩 짝짓는다(같은 바이어는 한 번만).
function makeRounds(buyers: Buyer[]): GameRound[] {
  const pool = [...buyers];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const rounds: GameRound[] = [];
  while (rounds.length < ROUNDS && pool.length >= 2) {
    const a = pool.shift()!;
    const k = pool.findIndex((b) => b.pd30d !== a.pd30d);
    if (k < 0) break;
    const [b] = pool.splice(k, 1);
    rounds.push({ left: toCard(a), right: toCard(b) });
  }
  return rounds;
}

export default async function Page() {
  const rounds = makeRounds(await getBuyers());

  return (
    <div className="space-y-6">
      <PageHeader
        title="누가 누가 더 위험할까"
        asof="2026-09-30 · (가상) 합성 데이터"
        line="두 바이어 중 위험 점수가 더 높은 쪽을 고르세요. 10문제입니다."
      />
      {rounds.length > 0 ? (
        <RiskGame rounds={rounds} />
      ) : (
        <p className="text-muted">문제를 만들 바이어가 부족합니다 — 확인 필요</p>
      )}
      <p className="text-sm text-muted">위험 점수는 판단을 돕는 값이고, 결정은 사람이 합니다.</p>
    </div>
  );
}
