import { readJson, writeJson } from "./store";

async function sendMail(to, subject, html) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "RESEND_API_KEY manquante";
  if (!to) return "Aucun email (ALERT_EMAIL manquant)";
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.ALERT_FROM || "Steam Alerts <onboarding@resend.dev>", to: [to], subject, html }),
  });
  return r.ok ? null : `Resend ${r.status}: ${(await r.text()).slice(0, 120)}`;
}

// Vérifie toutes les alertes; envoie un email quand la condition devient vraie
export async function runChecks() {
  const alerts = await readJson("alerts", []);
  let sent = 0; const errors = [];
  for (const a of alerts) {
    try {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${a.id}&filters=price_overview&cc=us&l=english`, { cache: "no-store" });
      const po = (await r.json())?.[a.id]?.data?.price_overview;
      if (!po) { a.last = { price: null, discount: 0, at: new Date().toISOString() }; continue; }
      const price = po.final / 100, discount = po.discount_percent || 0;
      const met = (a.minDiscount != null && discount >= a.minDiscount) || (a.maxPrice != null && price <= a.maxPrice);
      a.last = { price, discount, at: new Date().toISOString() };
      if (met && !a.met) {
        const err = await sendMail(a.email || process.env.ALERT_EMAIL, `🎮 ${a.title} : ${discount}% de réduction, ${price.toFixed(2)} $`,
          `<h2>${a.title}</h2><p>Prix actuel : <b>${price.toFixed(2)} $</b> (-${discount}%)</p><p><a href="https://store.steampowered.com/app/${a.id}">Voir sur Steam</a></p>`);
        if (err) { errors.push(`${a.title}: ${err}`); a.error = err; continue; } // on réessaiera au prochain passage
        a.error = null; sent++;
      }
      a.met = met;
    } catch (e) { errors.push(`${a.title}: ${e.message}`); }
  }
  await writeJson("alerts", alerts);
  return { alerts, sent, errors };
}
