// fetch qui ajoute le mot de passe (LIST_KEY) et le redemande si besoin
export async function authFetch(url, opts = {}) {
  const run = (key) => fetch(url, { ...opts, headers: { ...(opts.headers || {}), "x-key": key } });
  let key = "";
  try { key = localStorage.getItem("key") || ""; } catch {}
  let r = await run(key);
  if (r.status === 401) {
    key = prompt("Mot de passe :") || "";
    try { localStorage.setItem("key", key); } catch {}
    r = await run(key);
  }
  return r;
}
export const post = (url, body) => authFetch(url, { method: "POST", body: JSON.stringify(body) });
