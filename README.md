# Mher's portfolio

A personal website in plain HTML, CSS and a little JavaScript, with a tiny
server (`server/`) that saves the "Say Hi" wall (visitors' public notes, with
an optional picture) in a Render database.

## What's in the folder

| Path | What it is |
| --- | --- |
| `index.html` | The whole page. Search it for `EDIT ME` to find the spots to change. |
| `css/variables.css` | Colors, fonts, spacing, and the four themes. Change the look here. |
| `css/base.css`, `layout.css`, `components.css`, `animations.css` | The rest of the styling, split by job. |
| `css/wall.css` | Styling for the Say Hi wall (form + forum-style note list). |
| `js/main.js` | Page behavior: themes, menu, tabs, scroll effects. |
| `js/wall.js` | The Say Hi wall: loads notes, shrinks pictures, posts new notes. |
| `js/config.js` | **Your settings.** Paste the wall server's address into `API_URL`. |
| `js/db.js` | Talks to the server (list notes, post a note, picture addresses). |
| `images/posters/` | Put poster / cover images here. |
| `server/` | The wall server (Node.js) that Render runs. It also hosts the password-protected `/admin` page for deleting notes. |
| `favicon*.png`, `favicon.ico`, `apple-touch-icon.png`, `site.webmanifest` | The tab icon. |

## Run it on your own computer (optional)

Double-click `index.html`. The wall runs in demo mode (sample notes, nothing saved) until `API_URL` is filled in.

## Putting it online

See the step-by-step guide that came with this project (GitHub web upload, then Render).
