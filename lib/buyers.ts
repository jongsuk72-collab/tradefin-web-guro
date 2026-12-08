import { db } from "@/lib/db";

// 바이어 데이터 읽기 — 5일차부터 Supabase DB(Buyer 표)에서 읽는다. 함수 이름 · 인자 · 돌려주는 모양은 4일차 그대로.
export type Grade = "S" | "A" | "B" | "C";

export type Buyer = {
  id: string;
  name: string;
  countryCode: string;
  countryKo: string;
  region: string;
  industry: string;
  paymentMethod: string;
  termsDays: number;
  openArUsd: number;
  overdueUsd: number;
  pctAr31p: number | null; // 0–1
  oldestOpenDays: number;
  avgDaysLate12m: number | null;
  pd30d: number; // 0–1
  grade: Grade;
  signals: string[];
};

// DB의 grade 칸은 글자(String)라서, 같은 16칸을 Buyer 형(grade: S·A·B·C)으로 맞춘다.
export async function getBuyers(): Promise<Buyer[]> {
  const rows = await db().buyer.findMany({ orderBy: { id: "asc" } });
  return rows as Buyer[];
}

export async function getBuyer(id: string): Promise<Buyer | null> {
  const row = await db().buyer.findUnique({ where: { id: id.toUpperCase() } });
  return row as Buyer | null;
}
