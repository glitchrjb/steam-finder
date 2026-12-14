import fs from "fs/promises";
import path from "path";

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd), cache: "no-store" });
  return (await r.json()).result;
}

export async function readJson(key, def) {
  if (URL_ && TOKEN) {
    const v = await redis(["GET", key]);
    return v ? JSON.parse(v) : def;
  }
  try { return JSON.parse(await fs.readFile(path.join(process.cwd(), "data", `${key}.json`), "utf8")); } catch { return def; }
}

export async function writeJson(key, val) {
  if (URL_ && TOKEN) { await redis(["SET", key, JSON.stringify(val)]); return; }
  if (process.env.VERCEL) throw new Error("Base de données non configurée (Upstash Redis)");
  const file = path.join(process.cwd(), "data", `${key}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(val));
}

export const readList = () => readJson("list", []);
export const writeList = (v) => writeJson("list", v);
