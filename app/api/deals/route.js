import { NextResponse } from "next/server";
import { readJson } from "../../../lib/store";
import { DEFAULT_SERIES } from "../../../lib/series";
import { headersFor } from "../../../lib/http";

export const maxDuration = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const thumb = (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------- Erreurs réseau, expliquées en français simple ----------
class HttpError extends Error {
  constructor(url, status, body, kind) {
    const u = new URL(url);
    super(`${u.host}${u.pathname}${u.search} → ${kind || `HTTP ${status}`}${body ? ` : ${String(body).replace(/\s+/g, " ").slice(0, 160)}` : ""}`);
    this.host = new URL(url).host; this.status = status; this.kind = kind;
  }
}
const siteName = (h) => (/steampowered/.test(h) ? "Steam" : /cheapshark/.test(h) ? "CheapShark" : h);
function explain(e) {
  if (!(e instanceof HttpError)) return e.message;
  const s = siteName(e.host);
  if (e.kind === "réseau") return `Impossible de joindre ${s} (problème de connexion). Réessayez dans un instant.`;
  if (e.kind === "format") return `${s} a répondu d'une façon que le site ne comprend pas (il a peut-être changé son fonctionnement). Réessayez plus tard.`;
  if (e.status === 400) return `${s} a refusé notre demande (erreur 400 = « demande incorrecte » : notre site a envoyé une requête que ${s} ne comprend pas ou ne gère plus). Ce n'est pas de votre faute. Essayez avec une autre boutique ou réessayez plus tard.`;
  if (e.status === 429) return `${s} nous demande de ralentir (erreur 429 = « trop de demandes en peu de temps »). Ce n'est pas un problème de votre côté : patientez 1 à 2 minutes, puis cliquez sur « Réessayer ».`;
  if (e.status === 403) return `${s} refuse l'accès à notre serveur (erreur 403). Il bloque parfois les serveurs d'hébergement. Réessayez plus tard.`;
  if (e.status >= 500) return `${s} a un problème de son côté (erreur ${e.status}). Réessayez dans quelques minutes.`;
  return `${s} a renvoyé une erreur (${e.status}). Réessayez plus tard.`;
}

// Petit cache mémoire : évite de redemander la même chose à Steam (et d'être bloqué)
const cache = globalThis.__cache || (globalThis.__cache = new Map());
async function getJson(url, ttl = 0) {
  const hit = cache.get(url);
  if (hit && hit.exp > Date.now()) return hit.v;
  let r;
  for (let a = 0; ; a++) {
    try { r = await fetch(url, { headers: headersFor(url), cache: "no-store" }); } catch { throw new HttpError(url, 0, "", "réseau"); }
    if (r.status === 429 && a < 2) { await sleep(1200 * (a + 1)); continue; } // on réessaie doucement
    break;
  }
  const t = await r.text();
  if (!r.ok) throw new HttpError(url, r.status, t);
  let v;
  try { v = JSON.parse(t); } catch { throw new HttpError(url, r.status, t, "format"); }
  if (ttl) { if (cache.size > 300) cache.clear(); cache.set(url, { v, exp: Date.now() + ttl }); }
  return v;
}

async function pool(arr, n, fn) {
  const res = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, arr.length) }, async () => { while (i < arr.length) { const k = i++; res[k] = await fn(arr[k]); } }));
  return res;
}

// ---------- CheapShark / Epic ----------
const fromCS = (d, epicId) => {
  const base = { title: d.title, savings: Math.round(Number(d.savings)), sale: d.salePrice, normal: d.normalPrice, rating: Number(d.steamRatingPercent) || 0 };
  if (epicId && String(d.storeID) === String(epicId))
    return { ...base, id: `epic-${d.gameID}`, store: "epic", url: `https://www.cheapshark.com/redirect?dealID=${d.dealID}`, thumb: d.thumb, thumb2: d.thumb };
  return { ...base, id: String(d.steamAppID), store: "steam", thumb: thumb(d.steamAppID), thumb2: d.thumb };
};

let epicIdCache = null;
async function getEpicId() {
  if (epicIdCache) return epicIdCache;
  const list = await getJson("https://www.cheapshark.com/api/1.0/stores", 3600000);
  const eps = Array.isArray(list) ? list.filter((x) => /epic/i.test(x.storeName)) : [];
  const active = eps.filter((x) => String(x.isActive) === "1");
  const e = active.find((x) => /^epic games store$/i.test(x.storeName)) || active[0] || eps[0];
  if (!e) throw new Error("Epic Games Store introuvable dans la liste de CheapShark.");
  return (epicIdCache = e.storeID);
}

// ---------- Steam : lecture de la page de recherche ----------
const TAGS = { Action: 19, Adventure: 21, RPG: 122, Strategy: 9, Simulation: 599, Sports: 701, Racing: 699, Indie: 492, Casual: 597, "Massively Multiplayer": 128 };
const dec = (t) => t.replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&reg;|&trade;|&#174;|&#8482;/g, "").replace(/<[^>]+>/g, "").trim();
const priceNum = (t) => { if (!t) return null; if (/free|gratuit/i.test(t)) return 0; const n = parseFloat(t.replace(/[^\d.]/g, "")); return Number.isNaN(n) ? null : n; };

function parseRows(html) {
  const out = [], re = /<a\b([^>]*search_result_row[^>]*)>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[1], inner = m[2];
    const id = /data-ds-appid="(\d+)/.exec(tag)?.[1] || /\/app\/(\d+)/.exec(tag)?.[1];
    const title = /<span class="title">([\s\S]*?)<\/span>/.exec(inner)?.[1];
    if (!id || !title) continue;
    const img = /<img[^>]+src="([^"]+)"/.exec(inner)?.[1];
    const dAttr = /data-discount="(-?\d+)"/.exec(inner), pAttr = /data-price-final="(\d+)"/.exec(inner);
    const pct = /discount_pct">\s*-?(\d+)%/.exec(inner), orig = /discount_original_price">([^<]*)</.exec(inner), fin = /discount_final_price[^"]*">([^<]*)</.exec(inner);
    const savings = Math.abs(Number(dAttr?.[1] ?? pct?.[1] ?? 0));
    const final = pAttr ? Number(pAttr[1]) / 100 : priceNum(fin?.[1]);
    let normal = orig ? priceNum(orig[1]) : final != null && savings > 0 && savings < 100 ? final / (1 - savings / 100) : final;
    out.push({
      id, title: dec(title), thumb2: img, thumb: thumb(id), savings, rating: 0,
      sale: final == null ? null : final.toFixed(2), normal: normal == null ? null : normal.toFixed(2),
    });
  }
  return out;
}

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
    const j = await getJson(`https://store.steampowered.com/search/results/?${p}`, 600000);
    if (typeof j.results_html !== "string") throw new Error("Steam n'a pas renvoyé de liste de jeux exploitable.");
    total = j.total_count || 0;
    const rows = parseRows(j.results_html);
    if (!rows.length && total > cursor)
      throw new Error(`Steam indique ${total} jeux mais le site n'arrive pas à lire la liste (page modifiée ?). Détail : ${j.results_html.replace(/\s+/g, " ").slice(0, 200)}`);
    for (const i of rows) {
      if (seen.has(i.id) || i.savings < min) continue;
      if (max < 100 && i.sale != null && Number(i.sale) > max) continue;
      if (mode === "free" && (i.savings >= 100 || Number(i.sale) !== 0)) continue;
      seen.set(i.id, i);
    }
    cursor += 50; steps++;
  }
  const items = [...seen.values()];
  if (sort === "Savings") items.sort((a, b) => (a.savings - b.savings) * (dir === "asc" ? 1 : -1));
  return { items, more: cursor < total, next: cursor, total: Number.isFinite(total) ? total : null };
}

async function steamSearch(q) {
  const j = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=us`, 600000);
  return (j.items || []).filter((i) => i.type === "app").map((i) => {
    const pr = i.price, initial = pr ? pr.initial / 100 : 0, final = pr ? pr.final / 100 : 0;
    return { id: String(i.id), title: i.name, store: "steam", savings: pr && initial > 0 ? Math.round(((initial - final) / initial) * 100) : 0, sale: pr ? final.toFixed(2) : null, normal: pr ? initial.toFixed(2) : null, rating: 0, thumb: thumb(i.id) };
  });
}

async function steamApp(id) {
  const j = await getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,price_overview&cc=us&l=english`);
  const d = j?.[id]?.data; if (!d) return null;
  const po = d.price_overview;
  return { id: String(id), title: d.name, store: "steam", savings: po?.discount_percent || 0, sale: po ? (po.final / 100).toFixed(2) : "0.00", normal: po ? (po.initial / 100).toFixed(2) : "0.00", rating: 0, thumb: thumb(id) };
}

// Jeux Epic offerts en ce moment (source officielle d'Epic, utilisée si CheapShark échoue)
async function epicFreebies() {
  const j = await getJson("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US", 1800000);
  const els = j?.data?.Catalog?.searchStore?.elements || [];
  return els.filter((e) => e.promotions?.promotionalOffers?.[0]?.promotionalOffers?.length && e.price?.totalPrice?.discountPrice === 0 && e.price.totalPrice.originalPrice > 0)
    .map((e) => {
      const slug = e.productSlug || e.urlSlug || e.catalogNs?.mappings?.[0]?.pageSlug;
      const img = (e.keyImages || []).find((k) => /Thumbnail|OfferImageWide/.test(k.type)) || e.keyImages?.[0];
      return { id: `epic-${e.id}`, store: "epic", title: e.title, savings: 100, normal: (e.price.totalPrice.originalPrice / 100).toFixed(2), sale: "0.00", rating: 0,
        thumb: img?.url, thumb2: img?.url, url: slug ? `https://store.epicgames.com/en-US/p/${slug.replace(/\/home$/, "")}` : "https://store.epicgames.com/en-US/free-games" };
    });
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
    const store = ["steam", "epic", "both"].includes(sp.get("store")) ? sp.get("store") : "steam";
    const wantsSteam = store !== "epic", wantsEpic = store !== "steam";
    let E = null, epicErr = null;
    if (wantsEpic) { try { E = await getEpicId(); } catch (e) { epicErr = e; } }
    const epicDown = wantsEpic && !E;
    const csStores = store === "steam" || !E ? "1" : store === "epic" ? E : `1,${E}`;
    const epicDeals = async (extra) => {
      const a = await getJson(`https://www.cheapshark.com/api/1.0/deals?storeID=${E}&pageSize=60&${extra}`);
      if (!Array.isArray(a)) throw new Error("CheapShark a renvoyé une réponse inattendue pour Epic.");
      return a.map((d) => fromCS(d, E));
    };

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
      const errors = [], failed = new Set();
      const single = !allSeries;
      const terms = single ? [q] : (await readJson("series", DEFAULT_SERIES)).slice(0, 20);
      const lists = await pool(terms, single ? 1 : 3, async (t) => {
        const bad = (e) => { errors.push(e); failed.add(t); return []; };
        const parts = await Promise.all([
          wantsSteam ? steamBrowse({ mode: "all", q: t, min: 0, max: 100, sort: "Reviews", dir: "desc", genre: "", start: 0, cap: single ? 100 : 40, maxSteps: single ? 3 : 1 }).then((r) => r.items).catch(bad) : [],
          single && wantsSteam ? steamSearch(t).catch((e) => { errors.push(e); return []; }) : [],
          (single && !(store === "epic" && !E)) || (!single && E) ? getJson(`https://www.cheapshark.com/api/1.0/deals?storeID=${single ? csStores : E}&title=${encodeURIComponent(t)}&pageSize=60`, 600000)
            .then((a) => (Array.isArray(a) ? a.filter((d) => d.steamAppID || (E && String(d.storeID) === String(E))).map((d) => fromCS(d, E)) : [])).catch((e) => { errors.push(e); return []; }) : [],
        ]);
        let merged = parts.flat();
        if (!single) { const re = new RegExp("\\b" + esc(t), "i"); merged = merged.filter((i) => re.test(i.title)); }
        return merged;
      });
      const map = new Map();
      lists.flat().forEach((i) => { if (!map.has(i.id)) map.set(i.id, { store: "steam", ...i }); });
      if (!map.size && (errors.length || epicErr)) throw errors[0] || epicErr;
      const warnings = [];
      if (failed.size && map.size)
        warnings.push(`Steam a refusé temporairement certaines séries (${[...failed].join(", ")}) : trop de demandes d'un coup. La liste est donc incomplète. Patientez 1 à 2 minutes puis cliquez sur « Réessayer ».`);
      return NextResponse.json({ items: filterSort([...map.values()]), more: false, found: map.size, warnings });
    }

    // ---- Seulement les jeux gratuits ----
    if (onlyFree) {
      let r = { items: [], more: false, next: 0, total: null };
      if (wantsSteam) r = await steamBrowse({ mode: "free", q: "", min: 0, max: 100, sort, dir, genre, start: page });
      if (wantsEpic && page === 0) {
        let ep;
        try { if (!E) throw epicErr || new Error("Epic indisponible"); ep = (await epicDeals("upperPrice=0&sortBy=Title")).filter((i) => Number(i.sale) === 0); }
        catch { ep = await epicFreebies().catch(() => []); r.note = "Epic : seuls les jeux offerts cette semaine sont affichés (la source habituelle ne répond pas)."; }
        r = { ...r, items: [...ep, ...r.items] };
      }
      return NextResponse.json(r);
    }

    // ---- PARCOURIR les promos (CheapShark, sinon Steam) ----
    const steamFallback = async (e) => {
      const r = await steamBrowse({ mode: "promo", q: "", min, max, sort, dir, genre, start: sp.get("fb") ? page : 0 });
      return NextResponse.json({ ...r, fb: true, detail: e ? e.message : undefined,
        note: "Les promos viennent directement de Steam, car le site CheapShark ne répond pas depuis notre hébergeur. Le tri par réduction ne s'applique alors qu'aux jeux déjà chargés." });
    };
    if (sp.get("fb")) return await steamFallback(null);
    if (store === "epic" && !E) {
      try {
        return NextResponse.json({ items: filterSort(await epicFreebies()), more: false, detail: epicErr?.message,
          note: "La liste complète d'Epic est indisponible pour le moment : seuls les jeux Epic offerts cette semaine sont affichés." });
      } catch { throw epicErr; }
    }
    const csUrl = (extra) => `https://www.cheapshark.com/api/1.0/deals?storeID=${csStores}&pageSize=60&pageNumber=${page}${extra}`;
    let data, simplified = false;
    try {
      try { data = await getJson(csUrl(`&onSale=1&sortBy=${sort}&desc=${dir === "desc" ? 1 : 0}${noLimit ? "" : `&upperPrice=${max}`}`)); }
      catch (e) { // erreur 400 (Epic) : on réessaie avec une demande plus simple, puis on filtre nous-mêmes
        if (store === "steam" || !(e instanceof HttpError) || e.status !== 400) throw e;
        data = await getJson(csUrl("")); simplified = true;
      }
      if (!Array.isArray(data)) throw new HttpError("https://www.cheapshark.com/", 200, JSON.stringify(data), "format");
    } catch (e) {
      if (store === "epic") {
        try {
          return NextResponse.json({ items: filterSort(await epicFreebies()), more: false, detail: e.message,
            note: "CheapShark ne gère pas Epic pour le moment : seuls les jeux Epic offerts cette semaine sont affichés." });
        } catch { throw e; }
      }
      return await steamFallback(e);
    }
    let items = data.filter((d) => (store !== "steam" || d.steamAppID) && Number(d.savings) >= min).map((d) => fromCS(d, E));
    if (simplified) items = filterSort(items.filter((i) => i.savings > 0));
    const last = data[data.length - 1];
    const more = data.length === 60 && !(sort === "Savings" && dir === "desc" && Number(last.savings) < min);
    return NextResponse.json({ items, more, next: page + 1, ...(simplified ? { note: "Le tri s'applique seulement aux jeux affichés sur cette page (limite de la source Epic)." } : epicDown ? { note: "Epic est indisponible pour le moment : seuls les jeux Steam sont affichés." } : {}) });
  } catch (e) {
    return NextResponse.json({ items: [], more: false, error: explain(e), detail: e.message }, { status: 500 });
  }
}
