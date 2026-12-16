// POST /api/navsteva – vlastní počítadlo návštěvnosti (bez cookies, bez osobních údajů).
// Ukládá: stránku, odkud člověk přišel (Google, Facebook…), typ zařízení a denní anonymní otisk,
// aby šlo spočítat návštěvníky. Z otisku nejde zjistit, kdo to byl, a každý den je jiný.
const crypto = require("crypto");
const { nastaveno, db, dnes, env } = require("./_lib");

const TYPY = ["zobrazeni", "telefon", "email", "rezervace"];
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|monitor|curl|wget|python|axios|node-fetch/i;

function zdroj(ref, utm) {
  const u = String(utm || "").toLowerCase().trim();
  if (u) return u === "fb" ? "Facebook" : u.charAt(0).toUpperCase() + u.slice(1, 40);
  if (!ref) return "Přímo (odkaz, záložka)";
  let h;
  try { h = new URL(ref).hostname.replace(/^www\./, ""); } catch (e) { return "Přímo (odkaz, záložka)"; }
  if (/(^|\.)google\./.test(h)) return "Google";
  if (/(^|\.)seznam\.cz$|^search\.seznam/.test(h)) return "Seznam";
  if (/facebook\.com$|fb\.com$|fb\.me$/.test(h)) return "Facebook";
  if (/instagram\.com$/.test(h)) return "Instagram";
  if (/bing\.com$/.test(h)) return "Bing";
  if (/webnode/.test(h)) return "Starý web";
  return h.slice(0, 60);
}

function zarizeni(ua) {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobil";
  return "počítač";
}

module.exports = async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!nastaveno()) return res.status(204).end();
  const ua = String(req.headers["user-agent"] || "");
  if (!ua || BOT.test(ua)) return res.status(204).end();

  let b = req.body || {};
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const typ = TYPY.includes(b.t) ? b.t : "zobrazeni";
  let stranka = String(b.s || "/").split(/[?#]/)[0].slice(0, 120) || "/";
  if (!stranka.startsWith("/")) stranka = "/" + stranka;
  if (stranka === "/index.html") stranka = "/";
  stranka = stranka.replace(/\/index\.html$/, "/");

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || String(req.headers["x-real-ip"] || "");
  const den = dnes();
  const sul = env("NAVSTEVY_SUL") || env("SUPABASE_SERVICE_ROLE_KEY").slice(-24);
  const navstevnik = crypto.createHash("sha256").update(den + "|" + ip + "|" + ua + "|" + sul).digest("hex").slice(0, 16);

  const zaznam = {
    den, typ, stranka, navstevnik,
    zarizeni: zarizeni(ua),
    // odkud přišel: jen u první stránky návštěvy (vstup na web)
    zdroj: typ === "zobrazeni" && b.v ? zdroj(String(b.r || "").slice(0, 300), b.u) : null
  };
  const x = await db("navstevy", { method: "POST", body: zaznam, prefer: "return=minimal" });
  if (!x.ok) console.error("navsteva", x.status, x.data);
  res.status(204).end();
};
