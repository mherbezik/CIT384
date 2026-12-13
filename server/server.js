/* ==========================================================================
   server.js  —  THE MESSAGE SERVER (runs on Render, NOT in the browser)
   --------------------------------------------------------------------------
   What it does, in plain words:
     1. The website's "Say Hi" form sends a message to  POST /api/messages
     2. This program checks the message is sane and not spam
     3. It saves the message in a PostgreSQL database (Render's database)
     4. You read your messages at  /admin  (protected by a password)

   Why do we need a server at all?
     A web page can't safely talk to a database directly: the database
     password would have to be written into the public page for anyone to
     steal. So this little program sits in the middle and is the ONLY thing
     that knows the password. The password lives in Render's "Environment
     Variables" (see below), never in the code or on GitHub.

   SETTINGS (Environment Variables, set in the Render dashboard):
     DATABASE_URL     the database address. Render fills this in for you when
                      you paste the database's "Internal Database URL".
     ALLOWED_ORIGINS  your website's address, e.g. https://mher.onrender.com
                      (several can be separated by commas). Only pages from
                      these addresses may call this server from a browser.
     ADMIN_PASSWORD   the password for the /admin page.
     IP_SALT          any long random text. Used to scramble visitors' IP
                      addresses before they are stored (see "rate limit").

   Only two helper libraries are used:  express (web server)  and  pg
   (talks to PostgreSQL).
   ========================================================================== */

const crypto = require("crypto");
const express = require("express");
const { Pool } = require("pg");

/* ---------- Settings (read from environment variables) ---------- */
const PORT = process.env.PORT || 3000; // Render tells us which port to use
const DATABASE_URL = process.env.DATABASE_URL || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const IP_SALT = process.env.IP_SALT || "please-set-IP_SALT";

// "https://a.onrender.com, https://b.com/" → ["https://a.onrender.com", "https://b.com"]
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

// Rate limit: at most RATE_MAX messages per RATE_WINDOW_MIN minutes per visitor
const RATE_MAX = 3;
const RATE_WINDOW_MIN = 10;

if (!DATABASE_URL) console.warn("WARNING: DATABASE_URL is not set. Messages cannot be saved.");
if (!ALLOWED_ORIGINS.length) console.warn("WARNING: ALLOWED_ORIGINS is empty, so ANY website may call this server.");
if (!ADMIN_PASSWORD) console.warn("WARNING: ADMIN_PASSWORD is not set, so /admin is switched off.");

/* ---------- Database connection ----------
   Render's database has two addresses: an INTERNAL one (fast, private, no
   encryption needed; only works from other Render services) and an EXTERNAL
   one (works from anywhere, always encrypted). External hostnames contain
   ".render.com", so we turn encryption on for those and off otherwise. */
function needsSsl(url) {
  try {
    return new URL(url).hostname.endsWith(".render.com");
  } catch (e) {
    return false;
  }
}

// If the address itself says how to handle encryption (...?sslmode=require,
// which hosted databases like Neon use), we leave that alone.
const urlSetsSsl = /[?&]sslmode=/.test(DATABASE_URL);

const pool = new Pool({
  connectionString: DATABASE_URL || undefined,
  ssl: urlSetsSsl ? undefined : needsSsl(DATABASE_URL) ? { rejectUnauthorized: false } : false,
  max: 5, // a personal site never needs many connections
});
// If an idle connection drops, log it instead of crashing the whole server.
pool.on("error", (err) => console.error("Database connection error:", err.message));

/* Create the messages table the first time (and every start; "IF NOT EXISTS"
   makes it harmless to repeat). So you never have to run any SQL yourself. */
let tableReady = false;
async function ensureTable() {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id         BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      name       TEXT NOT NULL,
      email      TEXT NOT NULL,
      topic      TEXT,
      mood       TEXT NOT NULL,
      reply_by   TEXT NOT NULL,
      message    TEXT NOT NULL,
      ip_hash    TEXT
    )`);
  await pool.query(
    "CREATE INDEX IF NOT EXISTS messages_ip_hash_created_idx ON messages (ip_hash, created_at)"
  );
  tableReady = true;
}

/* ---------- The web server ---------- */
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // Render sits in front of us; this makes req.ip the VISITOR's address
app.use(express.json({ limit: "20kb" })); // refuse huge uploads

/* ---------- CORS ----------
   Browsers block a web page from calling a different website's server unless
   that server says "this page is allowed". Our website (…onrender.com) and
   this server (…onrender.com, different name) count as different sites. */
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const allowed = !ALLOWED_ORIGINS.length || ALLOWED_ORIGINS.includes(origin.replace(/\/+$/, ""));
    if (!allowed) return res.status(403).json({ error: "This website is not allowed to use this server." });
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204); // the browser's "may I?" pre-check
  next();
});

/* ---------- Small helpers ---------- */
const MOODS = ["great", "okay", "meh"];
const REPLY_BY = ["email", "text"];
// Control characters (except newline and tab) have no business in a message
const BAD_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// One-way scramble of the visitor's IP. We never store the real address.
function hashIp(ip) {
  return crypto.createHash("sha256").update(`${IP_SALT}:${ip}`).digest("hex");
}

// Turns anything into a trimmed string ("" if it isn't text)
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Escape text for safe display inside HTML (used by the /admin page).
// Without this, a message containing <script> could run code in YOUR browser.
function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ---------- GET /health : "are you awake?" ----------
   The website calls this when it loads, to wake a sleeping free server. */
app.get("/health", async (req, res) => {
  let db = false;
  try {
    await pool.query("SELECT 1");
    db = true;
  } catch (e) {}
  res.json({ ok: true, db });
});

app.get("/", (req, res) => res.type("text").send("Mher's portfolio message server is running."));

/* ---------- POST /api/messages : save one message ---------- */
app.post("/api/messages", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};

  // 1) Honeypot: the hidden form field. Humans leave it empty, bots fill it.
  //    Say "ok" so the bot thinks it worked, but save nothing.
  if (clean(body.website)) return res.status(200).json({ ok: true });

  // 2) Validate every field (the browser checks too, but never trust a browser)
  const name = clean(body.name);
  const email = clean(body.email);
  const topic = clean(body.topic);
  const message = clean(body.message);
  const mood = clean(body.mood);
  const replyBy = clean(body.reply_by);

  const fail = (text) => res.status(400).json({ error: text });
  if (!name || name.length > 80) return fail("Please enter your name (80 characters max).");
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) return fail("That email address looks invalid.");
  if (topic.length > 80) return fail("The topic is too long (80 characters max).");
  if (!message || message.length > 1000) return fail("Please write a message (1000 characters max).");
  if (!MOODS.includes(mood)) return fail("Please pick a mood.");
  if (!REPLY_BY.includes(replyBy)) return fail("Please pick how you'd like a reply.");
  if ([name, email, topic, message].some((t) => BAD_CHARS.test(t))) return fail("Your message contains characters that aren't allowed.");

  try {
    await ensureTable();

    // 3) Rate limit: count this visitor's recent messages (by scrambled IP)
    const ipHash = hashIp(req.ip);
    const recent = await pool.query(
      `SELECT count(*)::int AS n FROM messages
       WHERE ip_hash = $1 AND created_at > now() - ($2 || ' minutes')::interval`,
      [ipHash, String(RATE_WINDOW_MIN)]
    );
    if (recent.rows[0].n >= RATE_MAX) {
      return res.status(429).json({ error: "Too many messages. Please try again in a few minutes." });
    }

    // 4) Save it. The $1, $2... placeholders mean the database treats the
    //    visitor's text purely as DATA, never as commands (stops SQL injection).
    await pool.query(
      `INSERT INTO messages (name, email, topic, mood, reply_by, message, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [name, email, topic || null, mood, replyBy, message, ipHash]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error("Saving a message failed:", err.message);
    res.status(500).json({ error: "Something went wrong on the server. Please try again." });
  }
});

/* ---------- GET /admin : read your messages ----------
   Protected with "HTTP Basic Auth": your browser pops up a login box.
   Username: anything.  Password: the ADMIN_PASSWORD you set on Render.
   It is READ-ONLY on purpose, so there's nothing a stranger could trick
   you into clicking to change or delete data. */
const failedLogins = new Map(); // ip → [timestamps] of recent wrong passwords

function passwordMatches(given) {
  // Compare scrambled versions in constant time (avoids timing tricks)
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

app.get("/admin", async (req, res) => {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" });

  if (!ADMIN_PASSWORD) {
    return res.status(503).type("text").send("The admin page is switched off. Set ADMIN_PASSWORD on Render to turn it on.");
  }

  // Too many wrong passwords from one place? Slow them down (10 per 15 min)
  const now = Date.now();
  const tries = (failedLogins.get(req.ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (tries.length >= 10) return res.status(429).type("text").send("Too many wrong passwords. Try again in 15 minutes.");

  // Read the "Authorization: Basic xxxx" header and decode it
  const header = req.headers.authorization || "";
  let supplied = null;
  if (header.startsWith("Basic ")) {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    supplied = decoded.slice(decoded.indexOf(":") + 1); // everything after the first ":"
  }
  if (supplied === null || !passwordMatches(supplied)) {
    if (supplied !== null) failedLogins.set(req.ip, [...tries, now]);
    res.set("WWW-Authenticate", 'Basic realm="Messages", charset="UTF-8"');
    return res.status(401).type("text").send("Password required.");
  }

  try {
    await ensureTable();
    const { rows } = await pool.query(
      "SELECT id, created_at, name, email, topic, mood, reply_by, message FROM messages ORDER BY created_at DESC LIMIT 200"
    );

    const items = rows
      .map(
        (m) => `
      <article>
        <header>
          <strong>${esc(m.name)}</strong>
          <a href="mailto:${esc(m.email)}">${esc(m.email)}</a>
          <time>${esc(new Date(m.created_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }))} PT</time>
        </header>
        <p class="meta">Topic: ${esc(m.topic || "(none)")} · Mood: ${esc(m.mood)} · Prefers reply by: ${esc(m.reply_by)}</p>
        <p class="msg">${esc(m.message)}</p>
      </article>`
      )
      .join("");

    res.type("html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Messages</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; background: #05070a; color: #e9eef2; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.3rem; color: #37e0c8; }
  article { background: #0d1217; border-left: 3px solid #8a93ff; padding: .8rem 1rem; margin: 1rem 0; }
  header { display: flex; flex-wrap: wrap; gap: .3rem 1rem; align-items: baseline; }
  time, .meta { color: #9aa7b2; font-size: .85rem; }
  a { color: #37e0c8; }
  .msg { white-space: pre-wrap; overflow-wrap: anywhere; }
</style></head><body>
<h1>Messages (${rows.length}${rows.length === 200 ? ", newest 200" : ""})</h1>
${items || "<p>No messages yet.</p>"}
</body></html>`);
  } catch (err) {
    console.error("Admin page failed:", err.message);
    res.status(500).type("text").send("Couldn't read the database. Check the server logs on Render.");
  }
});

/* ---------- Errors: bad JSON, anything unexpected ---------- */
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "That request wasn't valid." });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "That request was too large." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

/* ---------- Start ---------- */
app.listen(PORT, () => {
  console.log(`Message server listening on port ${PORT}`);
  // Try to create the table right away. If the database isn't reachable yet,
  // that's OK: it will try again when the first message arrives.
  ensureTable().catch((err) => console.error("Could not prepare the table yet:", err.message));
});
