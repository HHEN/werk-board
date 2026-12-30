// "Send to Coach": queues a day's feedback for the Claude task that works it into the sheet's Notes.
// POST /api/send { week: "<tab>|<week>|<Day>", text, code } -> { ok: true, queued: true, fired: bool }
// GET  /api/send?hours=26 -> { sent: [{ key, text, at }] }   notes sent in the last N hours (the evening task reads this)
// The code is the publish code, checked by the Werk app (same as api/publish.js).
// Optional: COACH_FIRE_URL + COACH_FIRE_TOKEN (an API trigger) also start the task right away.
const WERK = (process.env.WERK_URL || "https://crossfit-werk.vercel.app").replace(/\/$/, "");
const FIRE = process.env.COACH_FIRE_URL, FIRE_TOKEN = process.env.COACH_FIRE_TOKEN;
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const QKEY = "coach_sent";
async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `Redis ${r.status}`);
  return j.result;
}
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!URL_ || !TOKEN) return res.status(501).json({ code: "not_set_up" });
  try {
    if (req.method === "GET") {
      const hours = Math.min(24 * 14, Math.max(1, Number(req.query.hours) || 26));
      const since = Date.now() - hours * 36e5;
      const flat = (await redis(["HGETALL", QKEY])) || [];
      const sent = [];
      for (let i = 0; i < flat.length; i += 2) {
        let v; try { v = JSON.parse(flat[i + 1]); } catch { continue; }
        if (v.at >= since) sent.push({ key: flat[i], text: v.text, at: new Date(v.at).toISOString() });
        else if (v.at < Date.now() - 14 * 864e5) await redis(["HDEL", QKEY, flat[i]]);
      }
      sent.sort((a, b) => a.at.localeCompare(b.at));
      return res.json({ sent });
    }
    if (req.method !== "POST") return res.status(405).json({ code: "method" });
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const [tab, week, day, extra] = String(b.week || "").split("|");
    const text = String(b.text || "").trim().slice(0, 2000);
    if (!text || !/^\d{1,2}$/.test(week || "") || !DAYS.includes(day) || extra !== undefined) return res.status(400).json({ code: "bad_request" });
    if (!b.code) return res.status(401).json({ code: "bad_code" });
    const proto = req.headers["x-forwarded-proto"] || "https";
    const data = await (await fetch(`${proto}://${req.headers.host}/data.json`, { cache: "no-store" })).json();
    const values = Object.hasOwn(data.tabs || {}, tab) ? data.tabs[tab] : null;
    if (!values) return res.status(404).json({ code: "no_week" });
    const chk = await fetch(`${WERK}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-publish-code": String(b.code) },
      body: JSON.stringify({ action: "status", tab, week: Number(week), values }),
    });
    if (!chk.ok) return res.status(chk.status).json(await chk.json().catch(() => ({ code: "check_failed" })));
    await redis(["HSET", QKEY, `${tab}|${week}|${day}`, JSON.stringify({ text, at: Date.now() })]);
    let fired = false;
    if (FIRE && FIRE_TOKEN && FIRE.startsWith("https://api.anthropic.com/")) {
      const r = await fetch(FIRE, {
        method: "POST",
        headers: { Authorization: `Bearer ${FIRE_TOKEN}`, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ text: `Key: ${tab}|${week}|${day}\nNote:\n${text}` }),
      }).catch(() => null);
      fired = !!r?.ok;
    }
    return res.json({ ok: true, queued: true, fired });
  } catch (e) {
    return res.status(502).json({ code: "unreachable" });
  }
}
