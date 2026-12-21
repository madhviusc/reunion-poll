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

const YEARS = ["2026", "2027", "either", "no"];
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const FAMS = ["", "solo", "family", "either"];
const HELPS = ["", "organize", "no"];

fs.mkdirSync(DATA_DIR, { recursive: true });
let votes = {};
try { votes = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { votes = {}; }

function save() {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(votes));
  fs.renameSync(tmp, FILE);
}
const hash = s => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 12);
const str = (v, n) => String(v ?? "").trim().slice(0, n);

function publicList(voter) {
  return Object.entries(votes).map(([k, v]) => ({ ...v, id: hash(k), mine: !!voter && k === voter }));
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
      if (!votes[voter] && Object.keys(votes).length >= MAX_ENTRIES) return send(res, 429, { error: "full" });
      const b = JSON.parse(await readBody(req) || "{}");
      const name = str(b.name, 60);
      if (!name || !YEARS.includes(b.year)) return send(res, 400, { error: "name and year required" });
      votes[voter] = {
        name,
        year: b.year,
        months: b.year === "no" ? [] : (Array.isArray(b.months) ? b.months.filter(m => MONTHS.includes(m)) : []),
        place: str(b.place, 80),
        fam: FAMS.includes(b.fam) ? b.fam : "",
        help: HELPS.includes(b.help) ? b.help : "",
        note: str(b.note, 300),
        at: Date.now(),
      };
      save();
      return send(res, 200, { ok: true });
    }
    // Organizer only: remove an entry  ->  DELETE /api/votes/<id>?key=ADMIN_KEY
    if (url.pathname.startsWith("/api/votes/") && req.method === "DELETE") {
      if (!ADMIN_KEY || url.searchParams.get("key") !== ADMIN_KEY) return send(res, 403, { error: "forbidden" });
      const id = url.pathname.split("/").pop();
      const k = Object.keys(votes).find(k => hash(k) === id);
      if (k) { delete votes[k]; save(); }
      return send(res, 200, { ok: !!k });
    }
    // Organizer only: download all answers as CSV  ->  /export.csv?key=ADMIN_KEY
    if (url.pathname === "/export.csv") {
      if (!ADMIN_KEY || url.searchParams.get("key") !== ADMIN_KEY) return send(res, 403, { error: "forbidden" });
      const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const rows = [["Name","Year","Months","Where","Who comes","Help","Note","Updated"].map(q).join(",")]
        .concat(Object.values(votes).map(v => [v.name, v.year, v.months.join(" "), v.place, v.fam, v.help, v.note, new Date(v.at).toISOString()].map(q).join(",")));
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
