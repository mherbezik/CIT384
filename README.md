# Personal Portfolio

A plain HTML/CSS/JS site. No build step, no frameworks.

## Run it locally
Open `index.html` in a browser, or use the VS Code **Live Server** extension for auto-refresh.

## Host on GitHub Pages
1. Create a GitHub repo and push this folder (keep `index.html` at the top level).
2. Repo **Settings → Pages → Deploy from a branch → `main` / root**.
3. Your site appears at `https://<username>.github.io/<repo>/`.

## Folder map
```
index.html          ← all content (search for "EDIT ME")
css/
  variables.css     ← THEME: colors, fonts, spacing, angles, extra themes
  base.css          ← reset + global defaults
  layout.css        ← header, sections, grids, media queries
  components.css    ← buttons, cards, forms, table, etc.
  animations.css    ← keyframes + scroll reveal
js/main.js          ← theme switcher, sticky header, menu, reveal
images/             ← create this folder for your own photos
```

## Easy customizations
- **Change colors/fonts:** edit `css/variables.css`.
- **Add a new theme:** copy a `[data-theme="..."]` block in `variables.css`, rename it, then add the name to the `THEMES` list in `js/main.js`. Included: `hud` (default), `amber`, `violet`, `daylight`.
- **Use your own background photo:** put it in `images/` and set `--bg-image: url("../images/background.jpg");` in `variables.css`. A dark overlay keeps text readable.
- **Change the angled look:** adjust `--slant` and `--cut` in `variables.css` (set both to `0px` for a flat, boxy look).
- **Add/remove sections:** each `<section>` in `index.html` is independent. Delete one and remove its link from the nav.
- **Add a card, tile, or table row:** copy an existing one and paste it beside it.
- **Don't want a feature?** Delete its function call at the bottom of `main.js`.

## Techniques used (from the course outline)
Semantic HTML5, meta tags, forms and input types, datalist, details/summary, popover, progress, tables, figure/figcaption, inline emphasis tags, Google Fonts, Font Awesome, CSS custom properties, box model and reset, flexbox, CSS grid, media queries, container queries and container units, rem/em/vh/vw units, calc(), gradients, box-shadow, filters, transitions, keyframes, smooth scroll, sticky nav with JS class toggling, native CSS nesting, BEM naming, Git/GitHub deployment.
