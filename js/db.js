/* ==========================================================================
   db.js  —  TALKS TO YOUR MESSAGE SERVER
   --------------------------------------------------------------------------
   Uses the browser's built-in fetch() function (nothing to install) to call
   two addresses on your server:
       GET  {API_URL}/health         → "are you awake?"
       POST {API_URL}/api/messages   → save one message (JSON body)

   Everything is wrapped in one object, PortfolioDB, so main.js can simply
   call PortfolioDB.sendMessage(...). The server address comes from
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
   * so main.js can show a different message for each kind of problem.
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

  /** CREATE: send one contact-form message to the server */
  async function sendMessage(fields) {
    if (!isConfigured()) throw failure("NOT_CONFIGURED", 0);

    // AbortController lets us give up if the server takes over 90 seconds.
    const controller = new AbortController();
    const giveUp = setTimeout(() => controller.abort(), 90000);

    let response;
    try {
      response = await fetch(`${base}/api/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
        signal: controller.signal,
      });
    } catch (e) {
      throw failure("Network error", 0);
    } finally {
      clearTimeout(giveUp);
    }

    if (!response.ok) {
      // The server sends back JSON like {"error":"Email looks invalid."}
      let detail = "";
      try {
        detail = (await response.json()).error || "";
      } catch (e) {}
      throw failure(detail, response.status);
    }
    return response.json();
  }

  // Only these functions are visible to other files.
  return { isConfigured, wake, sendMessage };
})();
