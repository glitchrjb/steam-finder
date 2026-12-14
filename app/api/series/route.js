import { NextResponse } from "next/server";
import { readJson, writeJson } from "../../../lib/store";
import { DEFAULT_SERIES } from "../../../lib/series";
import { authorized } from "../../../lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try { return NextResponse.json({ series: await readJson("series", DEFAULT_SERIES) }); }
  catch { return NextResponse.json({ series: DEFAULT_SERIES }); }
}

// body: { action: "add" | "remove" | "reset", name }
export async function POST(req) {
  if (!authorized(req)) return NextResponse.json({ error: "Mot de passe incorrect" }, { status: 401 });
  try {
    const { action, name } = await req.json();
    let list = await readJson("series", DEFAULT_SERIES);
    const n = String(name || "").trim();
    if (action === "reset") list = DEFAULT_SERIES;
    if (action === "remove") list = list.filter((x) => x !== n);
    if (action === "add" && n && !list.some((x) => x.toLowerCase() === n.toLowerCase())) list = [...list, n].slice(0, 20);
    await writeJson("series", list);
    return NextResponse.json({ series: list });
  } catch (e) { return NextResponse.json({ error: e.message }, { status: 500 }); }
}
