# Mher's portfolio

A personal website in plain HTML, CSS and a little JavaScript, with a tiny
message server (`server/`) that saves "Say Hi" messages in a Render database.

## What's in the folder

| Path | What it is |
| --- | --- |
| `index.html` | The whole page. Search it for `EDIT ME` to find the spots to change. |
| `css/variables.css` | Colors, fonts, spacing, and the four themes. Change the look here. |
| `css/base.css`, `layout.css`, `components.css`, `animations.css` | The rest of the styling, split by job. |
| `js/main.js` | Page behavior: themes, menu, tabs, scroll effects, contact form. |
| `js/config.js` | **Your settings.** Paste the message server's address into `API_URL`. |
| `js/db.js` | Sends the form's message to the server. |
| `images/posters/` | Put poster / cover images here. |
| `server/` | The message server (Node.js) that Render runs. Not used by the website itself. |
| `favicon*.png`, `favicon.ico`, `apple-touch-icon.png`, `site.webmanifest` | The tab icon. |

## Run it on your own computer (optional)

Double-click `index.html`. The contact form runs in demo mode until `API_URL` is filled in.

## Putting it online

See the step-by-step guide that came with this project (GitHub web upload, then Render).
