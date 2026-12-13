/* ==========================================================================
   main.js  —  SMALL BITS OF INTERACTIVITY
   --------------------------------------------------------------------------
   Course idea: HTML = structure, CSS = style, JS = interactivity.
   Best practice used here: JS doesn't style anything directly. It only adds
   or removes CLASS NAMES, and the CSS decides what those classes look like.
   Everything is wrapped in small, separate functions so you can delete
   any feature you don't want.
   ========================================================================== */

/* Tell CSS that JavaScript is running (see .js .reveal in animations.css) */
document.documentElement.classList.add("js");

/* --------------------------------------------------------------------------
   1. THEME SWITCHER
   -------------------------------------------------------------------------- */
// EDIT ME: list of theme names. Each must match a [data-theme="..."] block in
// css/variables.css. "hud" is the default :root theme (no block needed).
const THEMES = ["hud", "amber", "violet", "daylight"];

function initThemeSwitcher() {
  const button = document.querySelector("#theme-toggle");
  if (!button) return;

  // localStorage remembers the choice between visits. try/catch protects
  // against browsers that block storage.
  let current = "hud";
  try {
    current = localStorage.getItem("theme") || "hud";
    // Ignore a saved theme that no longer exists in THEMES
    if (!THEMES.includes(current)) current = "hud";
  } catch (e) {}

  applyTheme(current);

  button.addEventListener("click", () => {
    // Move to the next theme in the list, wrapping back to the start.
    const nextIndex = (THEMES.indexOf(current) + 1) % THEMES.length;
    current = THEMES[nextIndex];
    applyTheme(current);
    try {
      localStorage.setItem("theme", current);
    } catch (e) {}
  });

  function applyTheme(name) {
    // Setting data-theme on <html> activates the matching CSS variables.
    document.documentElement.setAttribute("data-theme", name);
    button.setAttribute("aria-label", `Theme: ${name}. Click to change.`);
    button.title = `Theme: ${name}`;
  }
}

/* --------------------------------------------------------------------------
   2. STICKY HEADER: transparent at the top, solid after scrolling
   -------------------------------------------------------------------------- */
function initStickyHeader() {
  const header = document.querySelector(".header");
  if (!header) return;

  function update() {
    // window.scrollY = how many pixels we've scrolled down.
    // classList.toggle(name, true/false) adds or removes the class.
    header.classList.toggle("header--transparent", window.scrollY < 20);
  }

  update(); // run once on page load
  window.addEventListener("scroll", update, { passive: true });
}

/* --------------------------------------------------------------------------
   2b. NAV SCROLL-SPY: highlight the tab for the section you're viewing
   Reuses IntersectionObserver. The CSS class .is-active does the styling.
   -------------------------------------------------------------------------- */
function initScrollSpy() {
  const links = document.querySelectorAll(".nav__list a");
  const sections = [];
  links.forEach((link) => {
    const target = document.querySelector(link.getAttribute("href"));
    if (target) sections.push({ link, target });
  });
  if (!sections.length || !("IntersectionObserver" in window)) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        sections.forEach(({ link, target }) =>
          link.classList.toggle("is-active", target === entry.target)
        );
      });
    },
    // The thin band in the middle of the screen counts as "current"
    { rootMargin: "-45% 0px -50% 0px" }
  );

  sections.forEach(({ target }) => observer.observe(target));
}

/* --------------------------------------------------------------------------
   3. MOBILE MENU (hamburger)
   -------------------------------------------------------------------------- */
function initMobileMenu() {
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.querySelector(".nav");
  if (!toggle || !nav) return;

  toggle.addEventListener("click", () => {
    const isOpen = nav.classList.toggle("nav--open");
    // aria-expanded tells screen readers whether the menu is open.
    toggle.setAttribute("aria-expanded", String(isOpen));
  });

  // Close the menu after tapping a link
  nav.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      nav.classList.remove("nav--open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
}

/* --------------------------------------------------------------------------
   4. REVEAL ON SCROLL
   IntersectionObserver tells us when an element enters the screen.
   -------------------------------------------------------------------------- */
function initRevealOnScroll() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    // Very old browser: just show everything.
    items.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target); // animate only once
        }
      });
    },
    { threshold: 0.15 } // fire when 15% of the element is visible
  );

  items.forEach((el) => observer.observe(el));
}

/* --------------------------------------------------------------------------
   5. FOOTER YEAR (so you never have to update the copyright year)
   -------------------------------------------------------------------------- */
function initYear() {
  const el = document.querySelector("#year");
  if (el) el.textContent = new Date().getFullYear();
}

/* --------------------------------------------------------------------------
   6. INTEREST TABS (poster shelves)
   The HTML has one tab BUTTON per shelf, and one shelf (role="tabpanel").
   We show the selected shelf by removing the HTML  hidden  attribute from it
   and adding  hidden  to the others. If this script fails to load, every
   shelf just stays visible, so nothing is lost (progressive enhancement).
   -------------------------------------------------------------------------- */
function initInterestTabs() {
  const tabs = Array.from(document.querySelectorAll(".tabs__btn"));
  if (!tabs.length) return;

  // Which tab button goes with which shelf? aria-controls holds the shelf's id.
  function select(selectedTab) {
    tabs.forEach((tab) => {
      const isSelected = tab === selectedTab;
      tab.setAttribute("aria-selected", String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1; // only the current tab is in the Tab-key order
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !isSelected;
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));

    // Keyboard: Left/Right arrows move between tabs (standard tab behavior)
    tab.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
      if (next) {
        event.preventDefault();
        select(next);
        next.focus();
      }
    });
  });

  // Start on whichever tab the HTML marks aria-selected="true" (the first one)
  select(tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0]);
}

/* --------------------------------------------------------------------------
   7. FORM HELPERS
   -------------------------------------------------------------------------- */

// Show a message under a form. The data-kind attribute lets CSS color it
// (see .form__status[data-kind="error"] in components.css).
function setStatus(element, text, kind) {
  element.textContent = text;
  element.dataset.kind = kind || "";
}

// Anti-spam cooldown: remembers (in this browser only) when a visitor last
// submitted, and returns how many seconds they still have to wait.
// The length of the wait is COOLDOWN_SECONDS in js/config.js.
function secondsUntilAllowed(storageKey) {
  const waitMs = (Number((window.SITE_CONFIG || {}).COOLDOWN_SECONDS) || 0) * 1000;
  try {
    const last = Number(localStorage.getItem(storageKey)) || 0;
    return Math.max(0, Math.ceil((last + waitMs - Date.now()) / 1000));
  } catch (e) {
    return 0; // storage blocked: skip the cooldown rather than break the form
  }
}
function markSubmitted(storageKey) {
  try {
    localStorage.setItem(storageKey, String(Date.now()));
  } catch (e) {}
}

/* --------------------------------------------------------------------------
   8. CONTACT FORM
   Sends the message to the server in /server (which saves it in the Render
   database). Visitors can only SEND messages; only you can read them (at
   your server's /admin page). Until js/config.js has your server's address,
   this runs in demo mode and nothing is sent.
   -------------------------------------------------------------------------- */
function initContactForm() {
  const form = document.querySelector("#contact-form");
  const status = document.querySelector("#form-message");
  if (!form || !status) return;

  // Free Render servers go to sleep when nobody uses them. Pinging the server
  // as soon as the page loads wakes it up while the visitor is still typing.
  if (window.PortfolioDB) PortfolioDB.wake();

  form.addEventListener("submit", async (event) => {
    event.preventDefault(); // stop the page from reloading
    const button = form.querySelector("button[type='submit']");
    const data = new FormData(form);

    // Honeypot filled in = a bot. Pretend it worked, send nothing.
    if (data.get("website")) {
      setStatus(status, "Thanks! Your message was sent.", "ok");
      form.reset();
      return;
    }

    const wait = secondsUntilAllowed("contactLastPost");
    if (wait > 0) {
      setStatus(status, `Please wait ${wait}s before sending another message.`, "error");
      return;
    }

    if (!window.PortfolioDB || !PortfolioDB.isConfigured()) {
      setStatus(status, "Demo mode: the message server isn't connected yet, so nothing was sent.", "");
      form.reset();
      return;
    }

    button.disabled = true;
    setStatus(status, "Sending...", "");

    // If the free server was asleep, the first send can take up to a minute.
    // After 6 seconds, tell the visitor so they don't think it's broken.
    const slowTimer = setTimeout(() => {
      setStatus(status, "Still sending... the server was asleep and is waking up (up to a minute).", "");
    }, 6000);

    try {
      await PortfolioDB.sendMessage({
        name: String(data.get("name")).trim(),
        email: String(data.get("email")).trim(),
        topic: String(data.get("topic") || "").trim() || null, // empty → null
        mood: data.get("mood"),
        reply_by: data.get("reply"),
        message: String(data.get("message")).trim(),
        website: "", // honeypot value (the server checks it too)
      });
      markSubmitted("contactLastPost");
      setStatus(status, "Thanks! Your message was sent.", "ok");
      form.reset();
    } catch (error) {
      if (error.status === 429) {
        setStatus(status, "That's a lot of messages! Please try again in a few minutes.", "error");
      } else if (error.status === 400 && error.message) {
        setStatus(status, error.message, "error"); // e.g. "Email looks invalid."
      } else {
        setStatus(status, "Sorry, that didn't go through. Please try again.", "error");
      }
    } finally {
      clearTimeout(slowTimer);
      button.disabled = false; // runs whether it worked or failed
    }
  });
}

/* --------------------------------------------------------------------------
   Start everything once the page's HTML has loaded
   -------------------------------------------------------------------------- */
document.addEventListener("DOMContentLoaded", () => {
  initThemeSwitcher();
  initStickyHeader();
  initScrollSpy();
  initMobileMenu();
  initRevealOnScroll();
  initYear();
  initInterestTabs();
  initContactForm();
});
