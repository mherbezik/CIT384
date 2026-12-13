/* ==========================================================================
   wall.js  —  THE "SAY HI" WALL (the old-forum-style comment section)
   --------------------------------------------------------------------------
   What this file does:
     1. Loads the notes people left (from your server, through db.js) and
        draws them as a list, newest first, with a "Load more" button.
     2. Handles the form: checks it, shrinks the optional picture, sends the
        note, and adds it to the top of the list.

   Safety rules this file follows (don't break these if you edit it):
     • Visitor text is ALWAYS put on the page with  textContent  (never
       innerHTML), so a note containing <script> is shown as plain words
       instead of running.
     • GitHub / Instagram are kept as USERNAMES and the links are built here
       from a fixed start (https://github.com/...), so a visitor can never
       sneak in a  javascript:  link.

   Demo mode: until js/config.js has your server's address, the wall shows a
   few sample notes and new notes stay in the visitor's browser tab only.
   ========================================================================== */

(function () {
  "use strict";

  /* ---------- Settings you may want to change ---------- */
  const PAGE_SIZE = 10; //            notes loaded per click on "Load more"
  const IMAGE_MAX_SIDE = 800; //      pictures are shrunk to at most 800 px wide/tall
  const IMAGE_MAX_BYTES = 250 * 1024; // ...and to at most about 250 KB
  const INPUT_MAX_BYTES = 25 * 1024 * 1024; // refuse to even open files bigger than 25 MB
  const SAMPLE_NOTES = [
    { name: "Sample visitor", github: "", instagram: "", message: "This is a sample note. Once your server is connected, real notes from visitors show up here instead." },
    { name: "", github: "", instagram: "", message: "Anonymous notes look like this. Visitors can leave their name blank." },
  ];

  /* The same username rules the server uses */
  const GITHUB_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
  const INSTAGRAM_RE = /^(?!\.)[A-Za-z0-9._]{1,30}$/;

  /* ---------- Tiny helpers ---------- */

  // Make an element with a class and (safe) text
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Show a message line and let CSS color it (data-kind="ok" or "error")
  function setStatus(element, text, kind) {
    element.textContent = text;
    element.dataset.kind = kind || "";
  }

  // Visitors may type "name", "@name" or a whole profile link. Keep the name.
  // Returns "" (empty), a clean username, or null (looks wrong).
  function cleanHandle(raw, site, pattern) {
    let value = String(raw || "").trim();
    if (!value) return "";
    const link = value.match(new RegExp("^(?:https?://)?(?:www\\.)?" + site.replace(".", "\\.") + "/([^/?#\\s]+)/?(?:[?#].*)?$", "i"));
    if (link) value = link[1];
    value = value.replace(/^@/, "");
    return pattern.test(value) ? value : null;
  }

  // "Dec 13, 8:17 AM" (the year is added for older notes)
  function formatDate(iso) {
    const date = new Date(iso);
    if (isNaN(date)) return "";
    const options = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    if (date.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
    return date.toLocaleString(undefined, options);
  }

  // Anti-spam cooldown: remembers (in this browser only) when a visitor last
  // posted. The length of the wait is COOLDOWN_SECONDS in js/config.js.
  const COOLDOWN_KEY = "wallLastPost";
  function secondsUntilAllowed() {
    const waitMs = (Number((window.SITE_CONFIG || {}).COOLDOWN_SECONDS) || 0) * 1000;
    try {
      const last = Number(localStorage.getItem(COOLDOWN_KEY)) || 0;
      return Math.max(0, Math.ceil((last + waitMs - Date.now()) / 1000));
    } catch (e) {
      return 0; // storage blocked: skip the cooldown rather than break the form
    }
  }
  function markPosted() {
    try {
      localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    } catch (e) {}
  }

  /* ---------- Pictures: shrink + convert to JPEG in the browser ----------
     Why: (1) keeps the free database small, (2) strips hidden data like the
     GPS location that phone photos carry, (3) the server only accepts JPEG. */

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
      img.src = url;
    });
  }

  async function shrinkToJpeg(file) {
    let source = null;
    if (window.createImageBitmap) {
      try { source = await createImageBitmap(file); } catch (e) {}
    }
    if (!source) source = await loadImageElement(file);

    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (!width || !height) throw new Error("unreadable");

    let scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(width, height));
    let quality = 0.82;
    let blob = null;
    // Try, and if the file is still too big, shrink a little more.
    for (let attempt = 0; attempt < 6; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff"; // see-through PNGs become white instead of black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= IMAGE_MAX_BYTES) return blob;
      quality = Math.max(0.5, quality - 0.1);
      scale *= 0.85;
    }
    throw new Error("too big");
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(new Error("unreadable"));
      reader.readAsDataURL(blob);
    });
  }

  /* ==========================================================================
     The wall itself
     ========================================================================== */
  function initWall() {
    const form = document.querySelector("#wall-form");
    const list = document.querySelector("#wall-list");
    if (!form || !list) return;

    const status = document.querySelector("#wall-status");
    const note = document.querySelector("#wall-note");
    const countLabel = document.querySelector("#wall-total");
    const moreButton = document.querySelector("#wall-more");
    const messageBox = document.querySelector("#wall-message");
    const messageCounter = document.querySelector("#wall-chars");
    const fileInput = document.querySelector("#wall-image");
    const preview = document.querySelector("#wall-preview");
    const previewImg = document.querySelector("#wall-preview-img");
    const previewRemove = document.querySelector("#wall-preview-remove");

    const demoMode = !(window.PortfolioDB && PortfolioDB.isConfigured());

    let total = 0; //          how many notes exist (the server tells us)
    let oldestId = null; //     "Load more" asks for notes older than this
    let picture = null; //      the picked picture: { base64, previewUrl }
    let loading = false;

    /* ----- Drawing one note ----- */
    function buildNote(data) {
      const item = el("li", "note" + (data.name ? "" : " note--anon"));

      // A plain icon tile: commenters don't have profile pictures, so everyone gets the same one.
      const avatar = el("div", "note__avatar");
      avatar.setAttribute("aria-hidden", "true");
      avatar.append(el("i", "fa-solid " + (data.name ? "fa-user" : "fa-ghost")));

      const body = el("div", "note__body");
      const head = el("header", "note__head");
      const displayName = data.name || "Anonymous";
      head.append(el("strong", "note__name", displayName));

      // Optional profile links (built here from the username, never taken as-is)
      const links = el("span", "note__links");
      const addLink = (username, pattern, url, iconClass, label) => {
        if (!username || !pattern.test(username)) return;
        const a = el("a", "note__link");
        a.href = url + encodeURIComponent(username) + (iconClass.includes("instagram") ? "/" : "");
        a.target = "_blank";
        a.rel = "noopener noreferrer nofollow ugc";
        a.setAttribute("aria-label", `${displayName}'s ${label} (opens in a new tab)`);
        a.title = `${label}: ${username}`;
        a.append(el("i", iconClass));
        links.append(a);
      };
      addLink(data.github, GITHUB_RE, "https://github.com/", "fa-brands fa-github", "GitHub");
      addLink(data.instagram, INSTAGRAM_RE, "https://www.instagram.com/", "fa-brands fa-instagram", "Instagram");
      if (links.childNodes.length) head.append(links);

      const time = el("time", "note__time", formatDate(data.created_at));
      time.dateTime = data.created_at;
      head.append(time);

      body.append(head, el("p", "note__text", data.message));

      // Optional picture: a thumbnail that opens the full picture in a new tab
      const src = data.image_src || (data.has_image ? PortfolioDB.imageUrl(data.id) : "");
      if (src) {
        const a = el("a", "note__image");
        a.href = src;
        a.target = "_blank";
        a.rel = "noopener";
        const img = el("img");
        img.src = src;
        img.alt = `Picture shared by ${displayName}`;
        img.loading = "lazy";
        a.append(img);
        body.append(a);
      }

      item.append(avatar, body);
      return item;
    }

    function refreshHeading() {
      countLabel.textContent = total === 1 ? "1 note" : `${total} notes`;
      if (!list.children.length && !loading && note.dataset.kind !== "error") {
        setStatus(note, "No notes yet. Be the first to leave one!", "");
      }
    }

    /* ----- Loading notes from the server ----- */
    async function loadNotes() {
      if (loading) return;
      loading = true;
      moreButton.hidden = true;
      setStatus(note, "Loading the wall...", "");
      // A sleeping free server needs up to a minute: tell the visitor.
      const slowTimer = setTimeout(() => setStatus(note, "Still loading... the server was asleep and is waking up (up to a minute).", ""), 6000);
      try {
        const data = await PortfolioDB.listComments({ before: oldestId, limit: PAGE_SIZE });
        data.comments.forEach((c) => {
          list.append(buildNote(c));
          oldestId = c.id;
        });
        total = data.total;
        setStatus(note, "", "");
        moreButton.textContent = "Load more notes";
        moreButton.dataset.mode = "more";
        moreButton.hidden = !data.hasMore;
      } catch (e) {
        setStatus(note, "Couldn't load the wall right now.", "error");
        moreButton.textContent = "Try again";
        moreButton.dataset.mode = "retry";
        moreButton.hidden = false;
      } finally {
        clearTimeout(slowTimer);
        loading = false;
        refreshHeading();
      }
    }

    moreButton.addEventListener("click", loadNotes);

    /* ----- Start: real notes, or samples in demo mode ----- */
    if (demoMode) {
      const now = Date.now();
      SAMPLE_NOTES.forEach((sample, i) => {
        list.append(buildNote({ ...sample, id: -(i + 1), has_image: false, created_at: new Date(now - (i + 1) * 3600e3).toISOString() }));
      });
      total = SAMPLE_NOTES.length;
      setStatus(note, "Demo mode: the server isn't connected yet, so these are samples and new notes aren't saved.", "");
      refreshHeading();
    } else {
      PortfolioDB.wake(); // wake a sleeping free server while the visitor reads
      loadNotes();
    }

    /* ----- Message length counter ----- */
    const max = Number(messageBox.getAttribute("maxlength")) || 500;
    function updateCounter() {
      messageCounter.textContent = `${messageBox.value.length} / ${max}`;
    }
    messageBox.addEventListener("input", updateCounter);
    updateCounter();

    /* ----- Picking a picture ----- */
    function clearPicture() {
      if (picture && picture.previewUrl) URL.revokeObjectURL(picture.previewUrl);
      picture = null;
      fileInput.value = "";
      preview.hidden = true;
      previewImg.removeAttribute("src");
    }
    previewRemove.addEventListener("click", clearPicture);

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return clearPicture();
      if (!/^image\//.test(file.type)) {
        clearPicture();
        return setStatus(status, "Please choose a picture file (JPG, PNG, WebP...).", "error");
      }
      if (file.size > INPUT_MAX_BYTES) {
        clearPicture();
        return setStatus(status, "That picture file is too big. Try one under 25 MB.", "error");
      }
      setStatus(status, "Preparing your picture...", "");
      try {
        const blob = await shrinkToJpeg(file);
        const base64 = await blobToBase64(blob);
        if (picture && picture.previewUrl) URL.revokeObjectURL(picture.previewUrl);
        picture = { base64, previewUrl: URL.createObjectURL(blob) };
        previewImg.src = picture.previewUrl;
        preview.hidden = false;
        setStatus(status, "", "");
      } catch (e) {
        clearPicture();
        setStatus(status, "Sorry, I couldn't read that picture. Try a different one.", "error");
      }
    });

    /* ----- Sending a note ----- */
    form.addEventListener("submit", async (event) => {
      event.preventDefault(); // stop the page from reloading
      const button = form.querySelector("button[type='submit']");
      const data = new FormData(form);

      // Honeypot filled in = a bot. Pretend it worked, send nothing.
      if (data.get("website")) {
        setStatus(status, "Thanks! Your note is on the wall.", "ok");
        form.reset();
        return;
      }

      const message = String(data.get("message") || "").trim();
      if (!message) return setStatus(status, "Please write something first.", "error");

      const github = cleanHandle(data.get("github"), "github.com", GITHUB_RE);
      if (github === null) return setStatus(status, "That GitHub username doesn't look right. Use just the username, like octocat.", "error");
      const instagram = cleanHandle(data.get("instagram"), "instagram.com", INSTAGRAM_RE);
      if (instagram === null) return setStatus(status, "That Instagram username doesn't look right. Use just the username.", "error");

      const wait = secondsUntilAllowed();
      if (wait > 0) return setStatus(status, `Please wait ${wait}s before leaving another note.`, "error");

      const fields = {
        name: String(data.get("name") || "").trim().replace(/\s+/g, " "), // tidy extra spaces
        github,
        instagram,
        message,
        image: picture ? picture.base64 : "",
        website: "", // honeypot value (the server checks it too)
      };

      /* Demo mode: add the note to the list in this browser only */
      if (demoMode) {
        list.prepend(buildNote({ ...fields, id: -Date.now(), has_image: false, image_src: picture ? picture.previewUrl : "", created_at: new Date().toISOString() }));
        total += 1;
        picture = null; // the list now owns the preview address, so don't revoke it
        markPosted();
        form.reset();
        clearPicture();
        updateCounter();
        setStatus(note, "Demo mode: the server isn't connected yet, so these are samples and new notes aren't saved.", "");
        refreshHeading();
        return setStatus(status, "Demo mode: your note is only shown here, nothing was saved.", "");
      }

      button.disabled = true;
      setStatus(status, "Posting...", "");
      // If the free server was asleep, the first post can take up to a minute.
      const slowTimer = setTimeout(() => setStatus(status, "Still posting... the server was asleep and is waking up (up to a minute).", ""), 6000);

      try {
        const result = await PortfolioDB.postComment(fields);
        markPosted();
        form.reset();
        clearPicture();
        updateCounter();
        if (result.comment) {
          list.prepend(buildNote(result.comment));
          total += 1;
          setStatus(note, "", "");
          refreshHeading();
          setStatus(status, "Thanks! Your note is on the wall.", "ok");
        } else if (result.pending) {
          setStatus(status, "Thanks! Your note will appear once it has been approved.", "ok");
        } else {
          setStatus(status, "Thanks! Your note was sent.", "ok");
        }
      } catch (error) {
        if (error.status === 429) {
          setStatus(status, "That's a lot of notes! Please try again in a little while.", "error");
        } else if ((error.status === 400 || error.status === 507) && error.message) {
          setStatus(status, error.message, "error"); // e.g. "That name is reserved."
        } else if (error.status === 413) {
          setStatus(status, "That picture is too big. Try a smaller one.", "error");
        } else {
          setStatus(status, "Sorry, that didn't go through. Please try again.", "error");
        }
      } finally {
        clearTimeout(slowTimer);
        button.disabled = false; // runs whether it worked or failed
      }
    });
  }

  document.addEventListener("DOMContentLoaded", initWall);
})();
