// CheapShark exige un User-Agent qui décrit l'application (sinon erreur 400 depuis les serveurs d'hébergement)
export function headersFor(url) {
  const contact = process.env.CONTACT_EMAIL || process.env.VERCEL_PROJECT_PRODUCTION_URL || "personal-project";
  const ua = /cheapshark\.com/.test(url) ? `SteamDealsFinder/1.0 (contact: ${contact})` : "Mozilla/5.0 (steam-deals)";
  return { "User-Agent": ua, Accept: "application/json" };
}
