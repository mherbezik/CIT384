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
});
