import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const H = { "User-Agent": "Mozilla/5.0 (steam-deals)", Accept: "application/json" };

async function test(name, url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: H, cache: "no-store" });
    const x = await r.text();
    return { name, url, status: r.status, ms: Date.now() - t0, sample: x.replace(/\s+/g, " ").slice(0, 160) };
  } catch (e) {
    return { name, url, status: "échec réseau", ms: Date.now() - t0, sample: String(e.message) };
  }
}

// Ouvrez /api/diagnostic sur votre site Vercel : il teste chaque source depuis le serveur
export async function GET() {
  const stores = await test("CheapShark - liste des boutiques", "https://www.cheapshark.com/api/1.0/stores");
  let epic = [];
  try {
    const all = await (await fetch(stores.url, { headers: H, cache: "no-store" })).json();
    epic = all.filter((x) => /epic/i.test(x.storeName)).map((x) => ({ storeID: x.storeID, storeName: x.storeName, isActive: x.isActive }));
  } catch {}
  const id = (epic.find((x) => String(x.isActive) === "1") || epic[0])?.storeID;
  const results = await Promise.all([
    test("CheapShark - promos Steam", "https://www.cheapshark.com/api/1.0/deals?storeID=1&onSale=1&pageSize=3"),
    id ? test("CheapShark - Epic, demande complète", `https://www.cheapshark.com/api/1.0/deals?storeID=${id}&onSale=1&pageSize=3&pageNumber=0&sortBy=Savings&desc=1`) : null,
    id ? test("CheapShark - Epic, demande simple", `https://www.cheapshark.com/api/1.0/deals?storeID=${id}&pageSize=3`) : null,
    test("Steam - recherche du catalogue", "https://store.steampowered.com/search/results/?query&start=0&count=5&infinite=1&cc=us&l=english&specials=1"),
    test("Steam - recherche par nom", "https://store.steampowered.com/api/storesearch/?term=rust&l=english&cc=us"),
    test("Epic - jeux offerts", "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US"),
  ]);
  return NextResponse.json({
    version: (process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 7),
    regionServeur: process.env.VERCEL_REGION || "local",
    epicDansCheapShark: epic,
    tests: [stores, ...results.filter(Boolean)],
  });
}
