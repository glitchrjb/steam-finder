"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { authFetch, post } from "./api";

const GENRES = ["Action", "Adventure", "RPG", "Strategy", "Simulation", "Sports", "Racing", "Indie", "Casual", "Massively Multiplayer"];

export function Nav() {
  return (
    <nav className="nav">
      <Link href="/">🎮 Jeux</Link>
      <Link href="/alertes">🔔 Alertes</Link>
    </nav>
  );
}

export default function Browser() {
  const [q, setQ] = useState("");
  const [allSeries, setAllSeries] = useState(false);
  const [min, setMin] = useState(0);
  const [max, setMax] = useState(100); // 100 = illimité
  const [sort, setSort] = useState("Savings");
  const [dir, setDir] = useState("desc");
  const [genre, setGenre] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [store, setStore] = useState("steam");
  const [items, setItems] = useState([]);
  const [genres, setGenres] = useState({});
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [fav, setFav] = useState([]);
  const [favItems, setFavItems] = useState([]);
  const [tab, setTab] = useState("all");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [detail, setDetail] = useState("");
  const [warns, setWarns] = useState([]);
  const [found, setFound] = useState(null);
  const [series, setSeries] = useState([]);
  const [edit, setEdit] = useState(false);
  const [newSeries, setNewSeries] = useState("");
  const fb = useRef(false);

  useEffect(() => {
    fetch("/api/list").then((r) => r.json()).then((d) => { setFav(d.list || []); if (d.error) setErr(d.error); });
    fetch("/api/series").then((r) => r.json()).then((d) => setSeries(d.series || []));
  }, []);

  useEffect(() => {
    if (tab !== "fav") return;
    if (!fav.length) { setFavItems([]); return; }
    fetch(`/api/deals?ids=${fav.join(",")}`).then((r) => r.json()).then((d) => setFavItems(d.items || []));
  }, [tab, fav]);

  const toggleFav = async (id) => {
    const r = await post("/api/list", { id, action: fav.includes(id) ? "remove" : "add" });
    const d = await r.json();
    if (d.list) { setFav(d.list); setErr(""); } else setErr(d.error || "Erreur");
  };

  const editSeries = async (action, name) => {
    const r = await post("/api/series", { action, name });
    const d = await r.json();
    if (d.series) { setSeries(d.series); setErr(""); } else setErr(d.error || "Erreur");
    if (action === "add") setNewSeries("");
  };

  const load = useCallback(async (p, reset) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ min, max, sort, dir, q, genre, store, page: p });
      if (allSeries) params.set("all", 1);
      if (onlyFree) params.set("free", 1);
      if (p > 0 && fb.current) params.set("fb", 1);
      const r = await fetch(`/api/deals?${params}`);
      const d = await r.json();
      setErr(d.error || ""); setDetail(d.detail || ""); setNote(d.note || ""); setWarns(d.warnings || []); setFound(d.found ?? null); fb.current = !!d.fb;
      setItems((prev) => (reset ? d.items : [...prev, ...d.items]));
      setMore(!!d.more); setPage(d.next ?? p + 1); setTotal(d.total ?? null);
      const ids = d.items.map((i) => i.id).filter((x) => /^\d+$/.test(x)).slice(0, 60).join(",");
      if (ids) fetch(`/api/genres?ids=${ids}`).then((x) => x.json()).then((g) => setGenres((o) => ({ ...o, ...g })));
    } catch { setErr("Impossible de contacter le site. Vérifiez votre connexion internet puis cliquez sur « Réessayer »."); setDetail(""); }
    finally { setLoading(false); }
  }, [min, max, sort, dir, q, genre, store, allSeries, onlyFree]);

  useEffect(() => { const t = setTimeout(() => load(0, true), 500); return () => clearTimeout(t); }, [load]);

  const base = tab === "all" ? items : favItems.filter((i) => i.title.toLowerCase().includes(q.toLowerCase()));
  const shown = base.filter((i) => !genre || tab === "fav" || (genres[i.id] || []).includes(genre));

  const foundCount = tab === "all" ? (found ?? total ?? items.length) : favItems.length;

  return (
    <main>
      <Nav />
      <h1>🎮 Steam Promos</h1>
      <section className="filters">
        <label className="wide">Rechercher un jeu (avec ou sans promo)
          <input type="text" placeholder="Call of Duty, GTA, Rust…" value={q} onChange={(e) => { setQ(e.target.value); setAllSeries(false); }} />
        </label>

        <div className="wide">
          <div className="chips">
            <button className={!allSeries && !q ? "chip on" : "chip"} onClick={() => { setAllSeries(false); setQ(""); }}>🌍 Toutes les promos</button>
            <button className={allSeries ? "chip on" : "chip"} onClick={() => { setAllSeries(true); setQ(""); }}>⭐ Toutes mes séries</button>
            {series.map((s) => (
              <button key={s} className={!allSeries && q === s ? "chip on" : "chip"} onClick={() => { setAllSeries(false); setQ(s); }}>{s}</button>
            ))}
            <button className="chip" onClick={() => setEdit(!edit)}>✏️ Modifier les séries</button>
          </div>
          {edit && (
            <div className="editbox">
              <div className="chips">
                {series.map((s) => <span key={s} className="chip">{s} <a onClick={() => editSeries("remove", s)}>✕</a></span>)}
              </div>
              <div className="row">
                <input type="text" placeholder="Ajouter une série (ex: Minecraft Dungeons, Witcher…)" value={newSeries}
                  onChange={(e) => setNewSeries(e.target.value)} onKeyDown={(e) => e.key === "Enter" && newSeries.trim() && editSeries("add", newSeries)} />
                <button onClick={() => newSeries.trim() && editSeries("add", newSeries)}>Ajouter</button>
                <button onClick={() => editSeries("reset")}>Réinitialiser</button>
              </div>
            </div>
          )}
        </div>

        <label className="check wide">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
          🆓 Seulement les jeux gratuits (free-to-play)
        </label>

        {!onlyFree && (<>
          <label>Réduction minimum : <b>{min === 0 ? "toutes (0%)" : `${min}% ou plus`}</b>
            <input type="range" min="0" max="100" step="5" value={min} onChange={(e) => setMin(+e.target.value)} />
          </label>
          <label>Prix maximum : <b>{max >= 100 ? "illimité" : `${max} $`}</b>
            <input type="range" min="0" max="100" step="1" value={max} onChange={(e) => setMax(+e.target.value)} />
          </label>
        </>)}
        <label>Boutique
          <select value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="steam">Steam</option>
            <option value="epic">Epic Games Store</option>
            <option value="both">Steam + Epic Games</option>
          </select>
        </label>
        <label>Genre
          <select value={genre} onChange={(e) => setGenre(e.target.value)}>
            <option value="">Tous</option>
            {GENRES.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label>Trier par
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {!onlyFree && <option value="Savings">Pourcentage de réduction</option>}
            {!onlyFree && <option value="Price">Prix</option>}
            <option value="Title">Nom (A-Z)</option>
            <option value="Reviews">Avis Steam</option>
            <option value="Release">Date de sortie</option>
          </select>
        </label>
        <label>Ordre
          <select value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="desc">Décroissant ↓</option>
            <option value="asc">Croissant ↑</option>
          </select>
        </label>
        <div className="tabs">
          <button className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>Tous</button>
          <button className={tab === "fav" ? "on" : ""} onClick={() => setTab("fav")}>⭐ Ma liste ({fav.length})</button>
        </div>
      </section>

      {note && <p className="count">ℹ️ {note}</p>}
      {warns.map((w) => <p key={w} className="count">ℹ️ {w}</p>)}
      {err && (
        <div className="errbox">
          <p>⚠️ {err}</p>
          <button onClick={() => load(0, true)}>🔄 Réessayer</button>
          {detail && <details><summary>Détails techniques (à envoyer au développeur si le problème continue)</summary><code>{detail}</code></details>}
        </div>
      )}
      <p className="stats">
        <span>🔎 Jeux trouvés : <b>{foundCount.toLocaleString("fr-FR")}</b></span>
        <span>👁️ Jeux affichés : <b>{shown.length.toLocaleString("fr-FR")}</b></span>
        {tab === "all" && more && <small>Cliquez sur « Charger plus » pour voir la suite.</small>}
        {!(tab === "all" && more) && foundCount > shown.length && <small>{foundCount - shown.length} jeu(x) masqué(s) par vos filtres (réduction minimum, prix, genre).</small>}
      </p>
      <div className="grid">
        {shown.map((g) => (
          <article key={g.id} className="card">
            <img src={g.thumb} alt={g.title} loading="lazy" onError={(e) => { const el = e.currentTarget; if (g.thumb2 && el.src !== g.thumb2) el.src = g.thumb2; else el.style.visibility = "hidden"; }} />
            <div className="body">
              <h3>{g.title}</h3>
              <small>{(genres[g.id] || []).join(" · ")}</small>
              <div className="price">
                <span className="tag">{g.store === "epic" ? "Epic" : "Steam"}</span>
                {g.savings > 0 && <span className="badge">-{g.savings}%</span>}
                {g.savings > 0 && <s>{g.normal} $</s>}
                <b>{g.sale == null ? "Prix indisponible" : Number(g.sale) === 0 ? "Gratuit" : `${g.sale} $`}</b>
              </div>
              <div className="actions">
                <a href={g.url || `https://store.steampowered.com/app/${g.id}`} target="_blank" rel="noreferrer">{g.store === "epic" ? "Voir sur Epic" : "Voir sur Steam"}</a>
                {/^\d+$/.test(g.id) && <button onClick={() => toggleFav(g.id)}>{fav.includes(g.id) ? "⭐" : "☆"}</button>}
              </div>
            </div>
          </article>
        ))}
      </div>
      {loading && <p className="count">Chargement…</p>}
      {more && !loading && tab === "all" && <button className="more" onClick={() => load(page, false)}>Charger plus</button>}
    </main>
  );
}
