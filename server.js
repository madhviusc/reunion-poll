// Reunion poll: tiny dependency-free server.
// Answers are kept in a JSON file. On Railway, attach a volume and set DATA_DIR
// to its mount path (e.g. /data) so answers survive redeploys.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const FILE = path.join(DATA_DIR, "votes.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "";
const MAX_ENTRIES = 1000;

const YEARS = ["2026", "2027", "either", "next", "no"];
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const PLACES = ["Delhi", "Gurugram", "Noida", "Rohtak", "Anywhere", "Mars", "Heaven", "Hell"];
const FAMS = ["", "solo", "family", "either"];
const HELPS = ["", "organize", "no"];

fs.mkdirSync(DATA_DIR, { recursive: true });
let votes = {};
try { votes = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { votes = {}; }

// One entry per person, keyed by email or phone number.
// Emails are lower-cased; phones are matched on their last 10 digits, so
// "+91 98765 43210" and "98765-43210" are the same person.
// Contacts are never sent to other visitors; only the organizer export includes them.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function contactKey(c) {
  const t = String(c ?? "").trim();
  if (t.includes("@")) return EMAIL_RE.test(t) ? t.toLowerCase() : "";
  const d = t.replace(/\D/g, "");
  if (d.length < 7 || d.length > 15 || /[^\d\s()+.-]/.test(t)) return "";
  return "tel:" + d.slice(-10);
}
// Older files were keyed by device or name; re-key the ones that carry an email.
(function migrate() {
  let changed = false;
  const out = {};
  for (const [k, v] of Object.entries(votes)) {
    const key = v.email ? (contactKey(v.email) || k) : k;
    if (key !== k) changed = true;
    if (!out[key] || (v.at || 0) > (out[key].at || 0)) out[key] = v;
  }
  votes = out;
  if (changed) { try { save(); } catch {} }
})();

function save() {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(votes));
  fs.renameSync(tmp, FILE);
}
const hash = s => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 12);
const str = (v, n) => String(v ?? "").trim().slice(0, n);

function publicList(voter) {
  return Object.entries(votes).map(([k, { voter: owner, email, ...v }]) => {
    const mine = !!voter && owner === voter;
    return { ...v, id: hash(k), mine, ...(mine ? { email } : {}) };
  });
}

function send(res, code, body, type = "application/json") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = "";
    req.on("data", c => { d += c; if (d.length > 10000) { reject(new Error("too big")); req.destroy(); } });
    req.on("end", () => resolve(d));
  });
}

const INDEX = path.join(__dirname, "public", "index.html");

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const voter = str(req.headers["x-voter"], 64);
  try {
    if (url.pathname === "/api/votes" && req.method === "GET") {
      return send(res, 200, publicList(voter));
    }
    if (url.pathname === "/api/vote" && req.method === "POST") {
      if (!/^[a-zA-Z0-9-]{16,64}$/.test(voter)) return send(res, 400, { error: "bad voter" });
      const b = JSON.parse(await readBody(req) || "{}");
      const name = str(b.name, 60).replace(/\s+/g, " ");
      const contact = str(b.contact ?? b.email, 120);
      const email = contactKey(contact);
      if (!name || !YEARS.includes(b.year)) return send(res, 400, { error: "name and year required" });
      if (!email) return send(res, 400, { error: "valid email or phone number required" });
      if (!votes[email] && Object.keys(votes).length >= MAX_ENTRIES) return send(res, 429, { error: "full" });
      const updated = !!votes[email];
      votes[email] = {
        email: contact,
        voter,
        name,
        year: b.year,
        months: (b.year === "no" || b.year === "next") ? [] : (Array.isArray(b.months) ? b.months.filter(m => MONTHS.includes(m)) : []),
        places: Array.isArray(b.places) ? PLACES.filter(p => b.places.includes(p)) : [],
        fam: FAMS.includes(b.fam) ? b.fam : "",
        help: HELPS.includes(b.help) ? b.help : "",
        note: str(b.note, 300),
        at: Date.now(),
      };
      save();
      return send(res, 200, { ok: true, updated });
    }
    // Organizer page (asks for ADMIN_KEY in the page, never in the address).
    if (url.pathname === "/admin") {
      return send(res, 200, fs.readFileSync(path.join(__dirname, "public", "admin.html")), "text/html; charset=utf-8");
    }
    const adminOk = () => ADMIN_KEY && (req.headers["x-admin-key"] === ADMIN_KEY || url.searchParams.get("key") === ADMIN_KEY);
    // Organizer only: every entry with contact details.
    if (url.pathname === "/api/admin/votes" && req.method === "GET") {
      if (!adminOk()) return send(res, 403, { error: "forbidden" });
      return send(res, 200, Object.entries(votes).map(([k, { voter, ...v }]) => ({ ...v, id: hash(k) })).sort((a, b) => b.at - a.at));
    }
    // Organizer only: remove every entry.
    if (url.pathname === "/api/admin/votes" && req.method === "DELETE") {
      if (!adminOk()) return send(res, 403, { error: "forbidden" });
      const n = Object.keys(votes).length;
      votes = {}; save();
      return send(res, 200, { ok: true, removed: n });
    }
    // Organizer only: remove an entry  ->  DELETE /api/votes/<id>?key=ADMIN_KEY
    if (url.pathname.startsWith("/api/votes/") && req.method === "DELETE") {
      if (!adminOk()) return send(res, 403, { error: "forbidden" });
      const id = url.pathname.split("/").pop();
      const k = Object.keys(votes).find(k => hash(k) === id);
      if (k) { delete votes[k]; save(); }
      return send(res, 200, { ok: !!k });
    }
    // Organizer only: download all answers as CSV  ->  /export.csv?key=ADMIN_KEY
    if (url.pathname === "/export.csv") {
      if (!ADMIN_KEY || url.searchParams.get("key") !== ADMIN_KEY) return send(res, 403, { error: "forbidden" });
      const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const rows = [["Name","Email or phone","Year","Months","Where","Who comes","Help","Note","Updated"].map(q).join(",")]
        .concat(Object.values(votes).map(v => [v.name, v.email || "", v.year, v.months.join(" "), (v.places || []).join(" ") || v.place || "", v.fam, v.help, v.note, new Date(v.at).toISOString()].map(q).join(",")));
      return send(res, 200, rows.join("\n"), "text/csv; charset=utf-8");
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return send(res, 200, fs.readFileSync(INDEX), "text/html; charset=utf-8");
    }
    if (url.pathname === "/health") return send(res, 200, { ok: true });
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 400, { error: "bad request" });
  }
}).listen(PORT, () => console.log("Reunion poll on port " + PORT));
