// Si LIST_KEY est défini sur Vercel, les modifications demandent ce mot de passe
export const authorized = (req) => !process.env.LIST_KEY || req.headers.get("x-key") === process.env.LIST_KEY;
