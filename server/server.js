/* ==========================================================================
   server.js  —  THE WALL SERVER (runs on Render, NOT in the browser)
   --------------------------------------------------------------------------
   What it does, in plain words:
     1. The website's "Say Hi" wall asks this server for the notes people left:
            GET  /api/comments
     2. When someone leaves a note, the website sends it here:
            POST /api/comments
        (a note = optional name, optional GitHub / Instagram username, a
        message, and optionally ONE picture)
     3. This program checks the note is sane and not spam, then saves it in a
        PostgreSQL database (Render's database), pictures included.
     4. You (and only you) can look at everything, approve notes and delete
        notes at  /admin  (protected by a password).

   Why do we need a server at all?
     A web page can't safely talk to a database directly: the database
     password would have to be written into the public page for anyone to
     steal. So this little program sits in the middle and is the ONLY thing
     that knows the password. The password lives in Render's "Environment
     Variables" (see below), never in the code or on GitHub.

   SETTINGS (Environment Variables, set in the Render dashboard):
     DATABASE_URL        the database address (Render's "Internal Database URL").
     ALLOWED_ORIGINS     your website's address, e.g. https://mher.onrender.com
                         (several can be separated by commas). Only pages from
                         these addresses may call this server from a browser.
     ADMIN_PASSWORD      the password for the /admin page.
     IP_SALT             any long random text. Used to scramble visitors' IP
                         addresses before they are stored (see "rate limit").
     APPROVAL_REQUIRED   OPTIONAL. Set to  true  and new notes stay hidden
                         until you approve them at /admin. Leave it out and
                         notes appear on the wall straight away.
     IMAGE_STORE_LIMIT_MB OPTIONAL. Stop accepting pictures once this many
                         megabytes of pictures are stored (default 600, which
                         keeps you inside Render's free 1 GB database).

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
const APPROVAL_REQUIRED = /^(1|true|yes|on)$/i.test(process.env.APPROVAL_REQUIRED || "");
const IMAGE_STORE_LIMIT_BYTES = (Number(process.env.IMAGE_STORE_LIMIT_MB) || 600) * 1024 * 1024;

// "https://a.onrender.com, https://b.com/" → ["https://a.onrender.com", "https://b.com"]
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

/* ---------- Limits (EDIT ME if you want different numbers) ---------- */
const RATE_MAX = 3; //          at most 3 notes ...
const RATE_WINDOW_MIN = 10; //  ... per 10 minutes per visitor
const RATE_MAX_PER_DAY = 10; //  ... and at most 10 per day per visitor
const NAME_MAX = 30;
const MESSAGE_MAX = 500;
const MAX_IMAGE_BYTES = 300 * 1024; //  one picture: 300 KB at most
const MAX_IMAGE_SIDE = 2000; //          ... and at most 2000 pixels wide/tall
// Names visitors may NOT use, so nobody can pretend to be you.
const RESERVED_NAMES = ["mher", "mher bezik", "john", "admin", "administrator", "owner", "moderator"];

if (!DATABASE_URL) console.warn("WARNING: DATABASE_URL is not set. Notes cannot be saved.");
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

/* Create the comments table the first time (and every start; "IF NOT EXISTS"
   makes it harmless to repeat). So you never have to run any SQL yourself.
   The picture itself is stored in the "image" column (BYTEA = raw bytes). */
let tableReady = false;
async function ensureTable() {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS comments (
      id         BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      name       TEXT,                       -- empty = "Anonymous"
      github     TEXT,                       -- username only, never a full link
      instagram  TEXT,                       -- username only, never a full link
      message    TEXT NOT NULL,
      image      BYTEA,                      -- optional JPEG picture
      approved   BOOLEAN NOT NULL DEFAULT TRUE,
      ip_hash    TEXT
    )`);
  await pool.query("CREATE INDEX IF NOT EXISTS comments_ip_hash_created_idx ON comments (ip_hash, created_at)");
  await pool.query("CREATE INDEX IF NOT EXISTS comments_approved_id_idx ON comments (approved, id DESC)");
  tableReady = true;
}

/* ---------- The web server ---------- */
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // Render sits in front of us; this makes req.ip the VISITOR's address

// Two "body readers". Normal requests are tiny; a note with a picture is
// bigger (a 300 KB picture becomes about 400 KB of text), so that one route
// gets a bigger allowance. Anything above the limit is refused.
const readBigJson = express.json({ limit: "600kb" });
const readForm = express.urlencoded({ extended: false, limit: "2kb" });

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
// Control characters (except newline and tab) have no business in a note
const BAD_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
// Real GitHub / Instagram usernames look like this (anything else is refused)
const GITHUB_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const INSTAGRAM_RE = /^(?!\.)[A-Za-z0-9._]{1,30}$/;

// One-way scramble of the visitor's IP. We never store the real address.
function hashIp(ip) {
  return crypto.createHash("sha256").update(`${IP_SALT}:${ip}`).digest("hex");
}

// Turns anything into a trimmed string ("" if it isn't text)
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Escape text for safe display inside HTML (used by the /admin page).
// Without this, a note containing <script> could run code in YOUR browser.
function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* Visitors may type "mherbezik", "@mherbezik" or paste the whole profile
   link. We keep ONLY the username, so a stored value can never be something
   nasty like a  javascript:  link. Returns "" for empty, null for invalid. */
function normalizeHandle(raw, site, pattern) {
  let value = clean(raw);
  if (!value) return "";
  const asLink = value.match(new RegExp(`^(?:https?://)?(?:www\\.)?${site.replace(".", "\\.")}/([^/?#\\s]+)/?(?:[?#].*)?$`, "i"));
  if (asLink) value = asLink[1];
  value = value.replace(/^@/, "");
  return pattern.test(value) ? value : null;
}

/* Reads the width/height out of a JPEG file and checks it really is one.
   We only accept JPEGs (the website always converts pictures to JPEG before
   sending). Returns {width, height} or null if it isn't a proper JPEG. */
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null; // must start FFD8FF
  if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) return null; //             must end FFD9
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) { i += 1; continue; } // padding byte
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; } // markers with no length
    const length = buf.readUInt16BE(i + 2);
    if (length < 2) return null;
    // SOF markers hold the picture size (C4, C8 and CC are other things)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

// What the public website is allowed to see about a note (never the IP hash)
function publicNote(row) {
  return {
    id: Number(row.id),
    name: row.name || "",
    github: row.github || "",
    instagram: row.instagram || "",
    message: row.message,
    has_image: Boolean(row.has_image),
    created_at: row.created_at,
  };
}

/* ---------- Admin login (used by /admin and the picture route) ----------
   HTTP "Basic Auth": your browser pops up a login box.
   Username: anything.  Password: the ADMIN_PASSWORD you set on Render. */
const failedLogins = new Map(); // ip → [timestamps] of recent wrong passwords

function passwordMatches(given) {
  // Compare scrambled versions in constant time (avoids timing tricks)
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// Returns "off" | "locked" | "none" | "bad" | "ok"
function adminStatus(req) {
  if (!ADMIN_PASSWORD) return "off";
  // Too many wrong passwords from one place? Slow them down (10 per 15 min)
  const now = Date.now();
  const tries = (failedLogins.get(req.ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (tries.length >= 10) return "locked";

  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) return "none";
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const supplied = decoded.slice(decoded.indexOf(":") + 1); // everything after the first ":"
  if (passwordMatches(supplied)) return "ok";
  failedLogins.set(req.ip, [...tries, now]);
  return "bad";
}

function requireAdmin(req, res, next) {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" });
  const status = adminStatus(req);
  if (status === "ok") return next();
  if (status === "off") return res.status(503).type("text").send("The admin page is switched off. Set ADMIN_PASSWORD on Render to turn it on.");
  if (status === "locked") return res.status(429).type("text").send("Too many wrong passwords. Try again in 15 minutes.");
  res.set("WWW-Authenticate", 'Basic realm="Wall admin", charset="UTF-8"');
  return res.status(401).type("text").send("Password required.");
}

// A secret code printed inside the admin page's buttons. A stranger's web page
// can't know it, so it can't trick your browser into deleting things (CSRF).
function csrfToken() {
  return crypto.createHmac("sha256", ADMIN_PASSWORD || "off").update(`admin-csrf:${IP_SALT}`).digest("hex");
}
function csrfOk(given) {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(csrfToken());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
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

app.get("/", (req, res) => res.type("text").send("Mher's portfolio wall server is running."));

/* ---------- GET /api/comments : the notes shown on the wall ----------
   ?limit=10   how many (1 to 30)
   ?before=57  only notes older than note number 57 (this is "Load more")
   Hidden (not yet approved) notes are never included. */
app.get("/api/comments", async (req, res) => {
  const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const before = /^\d{1,15}$/.test(String(req.query.before || "")) ? Number(req.query.before) : null;
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT id, created_at, name, github, instagram, message, (image IS NOT NULL) AS has_image
       FROM comments
       WHERE approved = TRUE AND ($1::bigint IS NULL OR id < $1)
       ORDER BY id DESC LIMIT $2`,
      [before, limit + 1] // one extra row tells us whether there is a next page
    );
    const total = (await pool.query("SELECT count(*)::int AS n FROM comments WHERE approved = TRUE")).rows[0].n;
    res.set("Cache-Control", "no-cache");
    res.json({ comments: rows.slice(0, limit).map(publicNote), total, hasMore: rows.length > limit });
  } catch (err) {
    console.error("Listing notes failed:", err.message);
    res.status(500).json({ error: "Couldn't load the wall." });
  }
});

/* ---------- GET /api/comments/:id/image : one note's picture ---------- */
app.get("/api/comments/:id/image", async (req, res) => {
  if (!/^\d{1,15}$/.test(req.params.id)) return res.sendStatus(404);
  try {
    await ensureTable();
    const { rows } = await pool.query("SELECT image, approved FROM comments WHERE id = $1", [req.params.id]);
    const row = rows[0];
    // Pictures of notes that are still waiting for approval are for you only
    const visible = row && row.image && (row.approved || adminStatus(req) === "ok");
    if (!visible) return res.sendStatus(404);
    res.set({
      "Content-Type": "image/jpeg", //                always JPEG, never anything a browser could run
      "X-Content-Type-Options": "nosniff", //          browser must not guess a different type
      "Cross-Origin-Resource-Policy": "cross-origin", // lets your website show it
      "Cache-Control": row.approved ? "public, max-age=3600" : "no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    res.end(row.image);
  } catch (err) {
    console.error("Sending a picture failed:", err.message);
    res.sendStatus(500);
  }
});

/* ---------- POST /api/comments : save one note ---------- */
app.post("/api/comments", readBigJson, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};

  // 1) Honeypot: the hidden form field. Humans leave it empty, bots fill it.
  //    Say "ok" so the bot thinks it worked, but save nothing.
  if (clean(body.website)) return res.status(200).json({ ok: true, pending: false, comment: null });

  // 2) Validate every field (the browser checks too, but never trust a browser)
  const fail = (text) => res.status(400).json({ error: text });

  const name = clean(body.name).replace(/\s+/g, " ");
  if (name.length > NAME_MAX) return fail(`Names can be ${NAME_MAX} characters at most.`);
  if (RESERVED_NAMES.includes(name.toLowerCase())) return fail("That name is reserved. Please pick another, or leave it blank.");

  const github = normalizeHandle(body.github, "github.com", GITHUB_RE);
  if (github === null) return fail("That GitHub username doesn't look right.");
  const instagram = normalizeHandle(body.instagram, "instagram.com", INSTAGRAM_RE);
  if (instagram === null) return fail("That Instagram username doesn't look right.");

  const message = clean(body.message).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n");
  if (!message) return fail("Please write something.");
  if (message.length > MESSAGE_MAX) return fail(`Notes can be ${MESSAGE_MAX} characters at most.`);
  if ([name, message].some((t) => BAD_CHARS.test(t))) return fail("Your note contains characters that aren't allowed.");

  // The picture (optional): arrives as base64 text, becomes raw bytes here.
  let image = null;
  if (body.image !== undefined && body.image !== null && body.image !== "") {
    if (typeof body.image !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.image)) return fail("That picture couldn't be read.");
    image = Buffer.from(body.image, "base64");
    if (image.length > MAX_IMAGE_BYTES) return fail("That picture is too big (300 KB at most).");
    const size = jpegSize(image);
    if (!size || size.width < 1 || size.height < 1) return fail("Only JPEG pictures are accepted.");
    if (size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE) return fail("That picture is too large in pixels.");
  }

  try {
    await ensureTable();

    // 3) Rate limit: count this visitor's recent notes (by scrambled IP)
    const ipHash = hashIp(req.ip);
    const recent = await pool.query(
      `SELECT count(*) FILTER (WHERE created_at > now() - ($2 || ' minutes')::interval)::int AS burst,
              count(*)::int AS day
       FROM comments WHERE ip_hash = $1 AND created_at > now() - interval '1 day'`,
      [ipHash, String(RATE_WINDOW_MIN)]
    );
    if (recent.rows[0].burst >= RATE_MAX || recent.rows[0].day >= RATE_MAX_PER_DAY) {
      return res.status(429).json({ error: "Too many notes. Please try again later." });
    }

    // 4) Keep the pictures from filling up the free database
    if (image) {
      const used = (await pool.query("SELECT COALESCE(SUM(octet_length(image)), 0)::bigint AS n FROM comments")).rows[0].n;
      if (Number(used) + image.length > IMAGE_STORE_LIMIT_BYTES) {
        return res.status(507).json({ error: "The wall is out of room for pictures. You can still leave a note without one." });
      }
    }

    // 5) Save it. The $1, $2... placeholders mean the database treats the
    //    visitor's text purely as DATA, never as commands (stops SQL injection).
    const approved = !APPROVAL_REQUIRED;
    const { rows } = await pool.query(
      `INSERT INTO comments (name, github, instagram, message, image, approved, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, created_at, name, github, instagram, message, (image IS NOT NULL) AS has_image`,
      [name || null, github || null, instagram || null, message, image, approved, ipHash]
    );
    res.status(201).json({ ok: true, pending: !approved, comment: approved ? publicNote(rows[0]) : null });
  } catch (err) {
    console.error("Saving a note failed:", err.message);
    res.status(500).json({ error: "Something went wrong on the server. Please try again." });
  }
});

/* ---------- /admin : see everything, approve, delete ----------
   Visitors never see this page. Each note has a Delete button (and an
   Approve button if it is waiting). The buttons carry a secret code so a
   malicious web page can't press them for you. */
app.get("/admin", requireAdmin, async (req, res) => {
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT id, created_at, name, github, instagram, message, approved, (image IS NOT NULL) AS has_image
       FROM comments ORDER BY id DESC LIMIT 100`
    );
    const token = csrfToken();
    const pending = rows.filter((r) => !r.approved).length;

    const items = rows
      .map((c) => {
        const who = c.name ? esc(c.name) : "<em>Anonymous</em>";
        const links = [
          c.github ? `<a href="https://github.com/${encodeURIComponent(c.github)}" target="_blank" rel="noopener noreferrer">GitHub: ${esc(c.github)}</a>` : "",
          c.instagram ? `<a href="https://www.instagram.com/${encodeURIComponent(c.instagram)}/" target="_blank" rel="noopener noreferrer">Instagram: ${esc(c.instagram)}</a>` : "",
        ].join(" ");
        const form = (action, label, cls, ask) => `
          <form method="post" action="/admin/${action}" ${ask ? `onsubmit="return confirm('${ask}')"` : ""}>
            <input type="hidden" name="id" value="${esc(c.id)}"><input type="hidden" name="csrf" value="${token}">
            <button class="${cls}">${label}</button>
          </form>`;
        return `
      <article class="${c.approved ? "" : "pending"}">
        <header>
          <strong>#${esc(c.id)} · ${who}</strong> ${links}
          <time>${esc(new Date(c.created_at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }))} PT</time>
          ${c.approved ? "" : '<span class="badge">WAITING FOR APPROVAL</span>'}
        </header>
        <p class="msg">${esc(c.message)}</p>
        ${c.has_image ? `<p><a href="/api/comments/${esc(c.id)}/image" target="_blank"><img src="/api/comments/${esc(c.id)}/image" alt="Picture attached to note ${esc(c.id)}" loading="lazy"></a></p>` : ""}
        <div class="actions">
          ${c.approved ? "" : form("approve", "Approve", "ok")}
          ${form("delete", "Delete", "danger", "Delete this note for good?")}
        </div>
      </article>`;
      })
      .join("");

    res.type("html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Wall admin</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; background: #05070a; color: #e9eef2; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.3rem; color: #37e0c8; }
  article { background: #0d1217; border-left: 3px solid #8a93ff; padding: .8rem 1rem; margin: 1rem 0; }
  article.pending { border-left-color: #e8b130; }
  header { display: flex; flex-wrap: wrap; gap: .3rem 1rem; align-items: baseline; }
  time { color: #9aa7b2; font-size: .85rem; }
  a { color: #37e0c8; font-size: .9rem; }
  .badge { background: #e8b130; color: #000; font-size: .7rem; font-weight: 700; padding: .1rem .4rem; }
  .msg { white-space: pre-wrap; overflow-wrap: anywhere; }
  img { max-width: 220px; max-height: 220px; display: block; border: 1px solid #333; }
  .actions { display: flex; gap: .6rem; }
  .actions form { margin: 0; }
  button { font: inherit; padding: .3rem .9rem; border: 0; cursor: pointer; }
  button.ok { background: #6fcf7f; } button.danger { background: #ff6b6b; }
</style></head><body>
<h1>Wall admin (${rows.length}${rows.length === 100 ? ", newest 100" : ""}${pending ? `, ${pending} waiting for approval` : ""})</h1>
${APPROVAL_REQUIRED ? "<p>Approval is ON: new notes stay hidden until you press Approve.</p>" : "<p>Approval is OFF: new notes appear straight away. Delete anything you don't want.</p>"}
${items || "<p>No notes yet.</p>"}
</body></html>`);
  } catch (err) {
    console.error("Admin page failed:", err.message);
    res.status(500).type("text").send("Couldn't read the database. Check the server logs on Render.");
  }
});

// The Approve / Delete buttons send a small form here, then go back to /admin.
async function adminAction(req, res, sql) {
  if (!csrfOk(req.body && req.body.csrf)) return res.status(403).type("text").send("That request wasn't valid. Go back to /admin and try again.");
  const id = String((req.body && req.body.id) || "");
  if (!/^\d{1,15}$/.test(id)) return res.status(400).type("text").send("Bad note number.");
  try {
    await pool.query(sql, [id]);
    res.redirect(303, "/admin");
  } catch (err) {
    console.error("Admin action failed:", err.message);
    res.status(500).type("text").send("Couldn't do that. Check the server logs on Render.");
  }
}
app.post("/admin/delete", requireAdmin, readForm, (req, res) => adminAction(req, res, "DELETE FROM comments WHERE id = $1"));
app.post("/admin/approve", requireAdmin, readForm, (req, res) => adminAction(req, res, "UPDATE comments SET approved = TRUE WHERE id = $1"));

/* ---------- Errors: bad JSON, anything unexpected ---------- */
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "That request wasn't valid." });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "That request was too large." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server." });
});

/* ---------- Start ---------- */
app.listen(PORT, () => {
  console.log(`Wall server listening on port ${PORT}`);
  // Try to create the table right away. If the database isn't reachable yet,
  // that's OK: it will try again when the first request arrives.
  ensureTable().catch((err) => console.error("Could not prepare the table yet:", err.message));
});
