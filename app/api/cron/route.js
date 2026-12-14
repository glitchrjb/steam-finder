import { NextResponse } from "next/server";
import { runChecks } from "../../../lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Appelé automatiquement par Vercel Cron (header Authorization: Bearer CRON_SECRET)
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  const ok = secret && (req.headers.get("authorization") === `Bearer ${secret}` || new URL(req.url).searchParams.get("secret") === secret);
  if (!ok) return NextResponse.json({ error: "Non autorisé (CRON_SECRET manquant ou incorrect)" }, { status: 401 });
  const { sent, errors } = await runChecks();
  return NextResponse.json({ sent, errors });
}
