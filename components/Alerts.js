"use client";
import { useEffect, useState } from "react";
import { Nav } from "./Browser";
import { authFetch, post } from "./api";

export default function Alerts() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [favItems, setFavItems] = useState([]);
  const [sel, setSel] = useState(null);
  const [minDiscount, setMinDiscount] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [email, setEmail] = useState("");
  const [alerts, setAlerts] = useState([]);
  const [info, setInfo] = useState({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAlerts = async () => {
    const r = await authFetch("/api/alerts");
    const d = await r.json();
    setAlerts(d.alerts || []); setInfo({ mail: d.mail, defaultEmail: d.defaultEmail });
    if (d.error) setMsg(`⚠️ ${d.error}`);
  };

  useEffect(() => {
    loadAlerts();
    fetch("/api/list").then((r) => r.json()).then((d) => (d.list?.length
      ? fetch(`/api/deals?ids=${d.list.join(",")}`).then((r) => r.json()).then((x) => setFavItems(x.items || [])) : null));
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(() => fetch(`/api/deals?q=${encodeURIComponent(q)}&sort=Title&dir=asc`).then((r) => r.json()).then((d) => setResults((d.items || []).slice(0, 15))), 500);
    return () => clearTimeout(t);
  }, [q]);

  const create = async () => {
    setBusy(true);
    const r = await post("/api/alerts", { action: "add", id: sel.id, title: sel.title, minDiscount, maxPrice, email });
    const d = await r.json();
    if (d.alerts) { setAlerts(d.alerts); setSel(null); setMinDiscount(""); setMaxPrice(""); setMsg("✅ Alerte créée"); } else setMsg(`⚠️ ${d.error}`);
    setBusy(false);
  };
  const remove = async (aid) => { const d = await (await post("/api/alerts", { action: "remove", aid })).json(); if (d.alerts) setAlerts(d.alerts); };
  const check = async () => {
    setBusy(true); setMsg("Vérification en cours…");
    const d = await (await post("/api/alerts", { action: "check" })).json();
    if (d.alerts) setAlerts(d.alerts);
    setMsg(d.error ? `⚠️ ${d.error}` : `${d.sent} email(s) envoyé(s)${d.errors?.length ? ` · ⚠️ ${d.errors.join(" | ")}` : ""}`);
    setBusy(false);
  };

  return (
    <main>
      <Nav />
      <h1>🔔 Alertes de prix</h1>
      {!info.mail && info.mail !== undefined && <p className="count" style={{ color: "#ff7b72" }}>⚠️ Emails non configurés : ajoutez RESEND_API_KEY et ALERT_EMAIL dans Vercel (voir les instructions).</p>}

      <section className="filters">
        <label className="wide">1. Choisir un jeu
          <input type="text" placeholder="Rechercher un jeu…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {favItems.length > 0 && (
          <div className="wide chips">
            <span className="count">Ma liste :</span>
            {favItems.map((g) => <button key={g.id} className="chip" onClick={() => setSel(g)}>{g.title}</button>)}
          </div>
        )}
        {results.length > 0 && (
          <div className="wide chips">
            {results.map((g) => <button key={g.id} className={sel?.id === g.id ? "chip on" : "chip"} onClick={() => setSel(g)}>{g.title} · {g.sale} $</button>)}
          </div>
        )}
        {sel && (<>
          <p className="wide">Jeu choisi : <b>{sel.title}</b> (actuellement {sel.sale} $ {sel.savings > 0 && `, -${sel.savings}%`})</p>
          <label>2. Me prévenir si la réduction est de ... % ou plus
            <input type="number" min="1" max="100" placeholder="ex: 50" value={minDiscount} onChange={(e) => setMinDiscount(e.target.value)} />
          </label>
          <label>ou si le prix descend à ... $ ou moins
            <input type="number" min="0" step="0.5" placeholder="ex: 5" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
          </label>
          <label>Email (facultatif, sinon ALERT_EMAIL)
            <input type="email" placeholder="vous@exemple.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <div className="tabs"><button className="on" disabled={busy || (!minDiscount && !maxPrice)} onClick={create}>Créer l'alerte</button></div>
        </>)}
      </section>

      {msg && <p className="count">{msg}</p>}
      <p className="count"><b>{alerts.length}</b> alerte{alerts.length > 1 ? "s" : ""} · vérifiées chaque jour automatiquement.
        {" "}<button disabled={busy || !alerts.length} onClick={check}>Vérifier maintenant</button></p>
      <div className="grid">
        {alerts.map((a) => (
          <article key={a.aid} className="card"><div className="body">
            <h3>{a.title}</h3>
            <small>{[a.minDiscount != null && `réduction ≥ ${a.minDiscount}%`, a.maxPrice != null && `prix ≤ ${a.maxPrice} $`].filter(Boolean).join(" ou ")}</small>
            <small>{a.last ? `Dernier prix : ${a.last.price == null ? "indisponible" : `${a.last.price.toFixed(2)} $ (-${a.last.discount}%)`}` : "Pas encore vérifié"}</small>
            {a.met && <span className="badge">Condition remplie ✓</span>}
            {a.error && <small style={{ color: "#ff7b72" }}>Email : {a.error}</small>}
            <div className="actions"><a href={`https://store.steampowered.com/app/${a.id}`} target="_blank" rel="noreferrer">Voir sur Steam</a>
              <button onClick={() => remove(a.aid)}>🗑️</button></div>
          </div></article>
        ))}
      </div>
    </main>
  );
}
