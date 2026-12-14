import { NextResponse } from "next/server";
import { readJson } from "../../../lib/store";
import { DEFAULT_SERIES } from "../../../lib/series";

export const maxDuration = 30;

const H = { "User-Agent": "Mozilla/5.0 (steam-deals)", Accept: "application/json" };
const thumb = (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fromCS = (d) => ({
  id: String(d.steamAppID), title: d.title, savings: Math.round(Number(d.savings)),
  sale: d.salePrice, normal: d.normalPrice, rating: Number(d.steamRatingPercent) || 0, thumb: thumb(d.steamAppID), thumb2: d.thumb,
});

async function getJson(url) {
  const r = await fetch(url, { headers: H, cache: "no-store" });
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error(`${new URL(url).host} a répondu ${r.status}: ${t.slice(0, 120)}`); }
}

const TAGS = { Action: 19, Adventure: 21, RPG: 122, Strategy: 9, Simulation: 599, Sports: 701, Racing: 699, Indie: 492, Casual: 597, "Massively Multiplayer": 128 };
const dec = (t) => t.replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&reg;|&trade;|&#174;|&#8482;/g, "").trim();
const priceNum = (t) => { if (!t) return null; if (/free/i.test(t)) return 0; const n = parseFloat(t.replace(/[^\d.]/g, "")); return Number.isNaN(n) ? null : n; };

// Lit les lignes HTML de la page de recherche Steam
function parseRows(html) {
  const out = [], re = /data-ds-appid="(\d+)[^"]*"([\s\S]*?)<span class="title">([\s\S]*?)<\/span>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const blk = m[4], img = /<img[^>]+src="([^"]+)"/.exec(m[2]);
    const pct = /discount_pct">-?(\d+)%/.exec(blk), orig = /discount_original_price">([^<]*)</.exec(blk), fin = /discount_final_price[^"]*">([^<]*)</.exec(blk);
    const final = priceNum(fin?.[1]), normal = orig ? priceNum(orig[1]) : final;
    out.push({
      id: m[1], title: dec(m[3]), thumb2: img?.[1], savings: pct ? Number(pct[1]) : 0,
      sale: final == null ? null : final.toFixed(2), normal: normal == null ? null : normal.toFixed(2), rating: 0, thumb: thumb(m[1]),
    });
  }
  return out;
}

// Parcourt la recherche Steam (promos, gratuits, ou recherche par nom)
async function steamBrowse({ mode, q, min, max, sort, dir, genre, start, cap = 30, maxSteps = 6 }) {
  const p = new URLSearchParams({ query: "", start: 0, count: 50, infinite: 1, cc: "us", l: "english", ndl: 1, category1: 998 });
  const sortBy = sort === "Title" ? `Name_${dir.toUpperCase()}` : sort === "Price" ? `Price_${dir.toUpperCase()}` : sort === "Release" ? "Released_DESC" : "Reviews_DESC";
  p.set("sort_by", sortBy);
  if (q) p.set("term", q);
  if (TAGS[genre]) p.set("tags", TAGS[genre]);
  if (mode === "free") p.set("maxprice", "free");
  else { if (min > 0 || mode === "promo") p.set("specials", 1); if (max < 100) p.set("maxprice", max); }

  let cursor = start, total = Infinity, steps = 0;
  const seen = new Map();
  while (steps < maxSteps && cursor < total && seen.size < cap) {
    p.set("start", cursor);
    const j = await getJson(`https://store.steampowered.com/search/results/?${p}`);
    if (!j.results_html) throw new Error("Steam n'a renvoyé aucun résultat exploitable");
    total = j.total_count || 0;
    for (const i of parseRows(j.results_html)) {
      if (seen.has(i.id) || i.savings < min) continue;
      if (max < 100 && i.sale != null && Number(i.sale) > max) continue;
      if (mode === "free" && (i.savings >= 100 || Number(i.sale) !== 0)) continue;
      seen.set(i.id, i);
    }
    cursor += 50; steps++;
  }
  let items = [...seen.values()];
  if (sort === "Savings") items.sort((a, b) => (a.savings - b.savings) * (dir === "asc" ? 1 : -1));
  return { items, more: cursor < total, next: cursor, total };
}

// Recherche rapide par nom sur le magasin Steam (jeux en promo ou non)
async function steamSearch(q) {
  const j = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=us`);
  return (j.items || []).filter((i) => i.type === "app").map((i) => {
    const pr = i.price, initial = pr ? pr.initial / 100 : 0, final = pr ? pr.final / 100 : 0;
    return { id: String(i.id), title: i.name, savings: pr && initial > 0 ? Math.round(((initial - final) / initial) * 100) : 0, sale: pr ? final.toFixed(2) : "0.00", normal: pr ? initial.toFixed(2) : "0.00", rating: 0, thumb: thumb(i.id) };
  });
}

async function steamApp(id) {
  const j = await getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,price_overview&cc=us&l=english`);
  const d = j?.[id]?.data; if (!d) return null;
  const po = d.price_overview;
  return { id: String(id), title: d.name, savings: po?.discount_percent || 0, sale: po ? (po.final / 100).toFixed(2) : "0.00", normal: po ? (po.initial / 100).toFixed(2) : "0.00", rating: 0, thumb: thumb(id) };
}

const KEY = { Savings: "savings", Price: "sale", Title: "title", Reviews: "rating", Metacritic: "rating" };

export async function GET(req) {
  const sp = new URL(req.url).searchParams;
  try {
    if (sp.get("ids")) { // onglet "Ma liste"
      const ids = sp.get("ids").split(",").filter(Boolean).slice(0, 60);
      const res = await Promise.all(ids.map(async (id) => {
        try { const d = await getJson(`https://www.cheapshark.com/api/1.0/deals?storeID=1&steamAppID=${id}`); if (Array.isArray(d) && d[0]) return fromCS(d[0]); } catch {}
        try { return await steamApp(id); } catch { return null; }
      }));
      return NextResponse.json({ items: res.filter(Boolean), more: false });
    }

    const min = Number(sp.get("min") || 0), max = Number(sp.get("max") || 100);
    const page = Number(sp.get("page") || 0), sort = sp.get("sort") || "Savings";
    const dir = sp.get("dir") === "asc" ? "asc" : "desc", q = (sp.get("q") || "").trim();
    const genre = sp.get("genre") || "", onlyFree = sp.get("free") === "1", allSeries = sp.get("all") === "1";
    const noLimit = max >= 100;

    const filterSort = (arr) => {
      const k = KEY[sort] || "savings";
      const val = (i) => (k === "title" ? i.title.toLowerCase() : k === "sale" && i.sale == null ? Infinity : Number(i[k]) || 0);
      return arr
        .filter((i) => i.savings >= min && (noLimit || i.sale == null || Number(i.sale) <= max))
        .filter((i) => !onlyFree || (i.sale != null && Number(i.sale) === 0 && i.savings < 100))
        .sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * (dir === "asc" ? 1 : -1));
    };

    // ---- RECHERCHE par nom, ou toutes mes séries ----
    if (q || allSeries) {
      const errors = [];
      const single = !allSeries;
      const terms = single ? [q] : (await readJson("series", DEFAULT_SERIES)).slice(0, 20);
      const lists = await Promise.all(terms.map(async (t) => {
        const parts = await Promise.all([
          steamBrowse({ mode: "all", q: t, min: 0, max: 100, sort: "Reviews", dir: "desc", genre: "", start: 0, cap: single ? 100 : 40, maxSteps: single ? 3 : 1 })
            .then((r) => r.items).catch((e) => { errors.push(e.message); return []; }),
          single ? steamSearch(t).catch((e) => { errors.push(e.message); return []; }) : [],
          single ? getJson(`https://www.cheapshark.com/api/1.0/deals?storeID=1&title=${encodeURIComponent(t)}&pageSize=60`)
            .then((a) => (Array.isArray(a) ? a.filter((d) => d.steamAppID).map(fromCS) : [])).catch((e) => { errors.push(e.message); return []; }) : [],
        ]);
        let merged = parts.flat();
        if (!single) { const re = new RegExp("\\b" + esc(t), "i"); merged = merged.filter((i) => re.test(i.title)); }
        return merged;
      }));
      const map = new Map();
      lists.flat().forEach((i) => { if (!map.has(i.id)) map.set(i.id, i); });
      if (!map.size && errors.length) throw new Error(errors[0]);
      return NextResponse.json({ items: filterSort([...map.values()]), more: false });
    }

    // ---- Seulement les jeux gratuits ----
    if (onlyFree) return NextResponse.json(await steamBrowse({ mode: "free", q: "", min: 0, max: 100, sort, dir, genre, start: page }));

    // ---- PARCOURIR les promos (CheapShark, sinon Steam) ----
    const steamFallback = async (why) => {
      const r = await steamBrowse({ mode: "promo", q: "", min, max, sort, dir, genre, start: sp.get("fb") ? page : 0 });
      return NextResponse.json({ ...r, fb: true, note: `Source de secours Steam (CheapShark indisponible : ${why}). Le tri par réduction ne s'applique qu'aux jeux déjà chargés.` });
    };
    if (sp.get("fb")) return await steamFallback("déjà basculé");
    let data;
    try {
      data = await getJson(`https://www.cheapshark.com/api/1.0/deals?storeID=1&onSale=1&pageSize=60&pageNumber=${page}&sortBy=${sort}&desc=${dir === "desc" ? 1 : 0}${noLimit ? "" : `&upperPrice=${max}`}`);
      if (!Array.isArray(data)) throw new Error(JSON.stringify(data).slice(0, 120));
    } catch (e) { return await steamFallback(e.message); }
    const items = data.filter((d) => d.steamAppID && Number(d.savings) >= min).map(fromCS);
    const last = data[data.length - 1];
    const more = data.length === 60 && !(sort === "Savings" && dir === "desc" && Number(last.savings) < min);
    return NextResponse.json({ items, more, next: page + 1 });
  } catch (e) {
    return NextResponse.json({ items: [], more: false, error: e.message }, { status: 500 });
  }
}
