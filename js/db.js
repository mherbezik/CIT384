/* ==========================================================================
   db.js  —  TALKS TO YOUR WALL SERVER
   --------------------------------------------------------------------------
   Uses the browser's built-in fetch() function (nothing to install) to call
   these addresses on your server:
       GET  {API_URL}/health                → "are you awake?"
       GET  {API_URL}/api/comments          → the notes on the wall
       POST {API_URL}/api/comments          → leave one note (JSON body)
       GET  {API_URL}/api/comments/7/image  → note number 7's picture
                                              (used as an <img src="...">)

   Everything is wrapped in one object, PortfolioDB, so wall.js can simply
   call PortfolioDB.listComments(...). The server address comes from
   js/config.js.
   ========================================================================== */

window.PortfolioDB = (function () {
  const cfg = window.SITE_CONFIG || {};

  /** The server address without a trailing slash (or "" if not set yet) */
  const base = String(cfg.API_URL || "").trim().replace(/\/+$/, "");

  /** True only when API_URL has been filled in config.js */
  function isConfigured() {
    return base !== "";
  }

  /**
   * Make an Error that also carries the HTTP status number (400, 429, ...),
   * so wall.js can show a different message for each kind of problem.
   */
  function failure(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
  }

  /**
   * Wake the server. Free Render servers sleep after ~15 minutes without
   * visitors, and waking takes about a minute. Calling this when the page
   * loads gives the server a head start. We ignore the answer on purpose.
   */
  function wake() {
    if (!isConfigured()) return;
    fetch(`${base}/health`).catch(() => {});
  }

  /**
   * Shared helper: call the server, give up after 90 seconds, and turn
   * problems into an Error with a .status number.
   */
  async function call(path, options) {
    if (!isConfigured()) throw failure("NOT_CONFIGURED", 0);

    // AbortController lets us give up if the server takes over 90 seconds.
    const controller = new AbortController();
    const giveUp = setTimeout(() => controller.abort(), 90000);

    let response;
    try {
      response = await fetch(`${base}${path}`, { ...options, signal: controller.signal });
    } catch (e) {
      throw failure("Network error", 0);
    } finally {
      clearTimeout(giveUp);
    }

    if (!response.ok) {
      // The server sends back JSON like {"error":"Please write something."}
      let detail = "";
      try {
        detail = (await response.json()).error || "";
      } catch (e) {}
      throw failure(detail, response.status);
    }
    return response.json();
  }

  /** READ: one page of notes. options = { before: noteNumber, limit: 10 } */
  function listComments(options) {
    const opts = options || {};
    const query = new URLSearchParams({ limit: String(opts.limit || 10) });
    if (opts.before) query.set("before", String(opts.before));
    return call(`/api/comments?${query}`);
  }

  /** CREATE: leave one note. fields = { name, github, instagram, message, image, website } */
  function postComment(fields) {
    return call("/api/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
  }

  /** The web address of a note's picture (for <img src>) */
  function imageUrl(id) {
    return `${base}/api/comments/${encodeURIComponent(id)}/image`;
  }

  // Only these functions are visible to other files.
  return { isConfigured, wake, listComments, postComment, imageUrl };
})();
