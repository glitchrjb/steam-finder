import { NextResponse } from "next/server";
import { readJson, writeJson } from "../../../lib/store";
import { authorized } from "../../../lib/auth";
import { runChecks } from "../../../lib/alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Mot de passe incorrect" }, { status: 401 });
  try {
    return NextResponse.json({ alerts: await readJson("alerts", []), mail: !!process.env.RESEND_API_KEY, defaultEmail: !!process.env.ALERT_EMAIL });
  } catch (e) { return NextResponse.json({ alerts: [], error: e.message }, { status: 500 }); }
}

// body: { action: "add" | "remove" | "check", ... }
export async function POST(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Mot de passe incorrect" }, { status: 401 });
  try {
    const b = await req.json();
    if (b.action === "check") return NextResponse.json(await runChecks());
    let alerts = await readJson("alerts", []);
    if (b.action === "remove") alerts = alerts.filter((a) => a.aid !== b.aid);
    if (b.action === "add") {
      const minDiscount = b.minDiscount === "" || b.minDiscount == null ? null : Number(b.minDiscount);
      const maxPrice = b.maxPrice === "" || b.maxPrice == null ? null : Number(b.maxPrice);
      if (!b.id || (minDiscount == null && maxPrice == null)) return NextResponse.json({ error: "Choisissez un jeu et au moins une condition" }, { status: 400 });
      alerts.push({ aid: String(Date.now()), id: String(b.id), title: b.title, minDiscount, maxPrice, email: (b.email || "").trim(), met: false });
    }
    await writeJson("alerts", alerts);
    return NextResponse.json({ alerts });
  } catch (e) { return NextResponse.json({ error: e.message }, { status: 500 }); }
}
