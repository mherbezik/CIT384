/* ==========================================================================
   config.js  —  YOUR SETTINGS (the only JS file you need to edit)
   --------------------------------------------------------------------------
   How the "Say Hi" wall works:
     This website is just files (HTML/CSS/JS), and files can't store anything.
     So the wall asks a tiny SERVER program (the /server folder of this
     project), which runs on Render, for the notes people left, and hands it
     each new note to save in a Render Postgres database:

        visitor's browser  <--->  your server on Render  <--->  database

     Your browser can't talk to the database directly (that would mean
     putting a secret password in a public file), so the server is the
     go-between and the only thing that knows the password.

   WHAT TO DO:
     1. Follow the guide to deploy the server on Render.
     2. Render gives it an address like  https://mher-portfolio-api.onrender.com
     3. Paste that address between the quotes on the API_URL line below.
        (No slash on the end. This address is public; that's fine. It is NOT
        a password.)
   Leave API_URL empty ("") and the wall runs in harmless DEMO MODE: it shows
   a few sample notes, and anything typed stays in the visitor's own browser
   tab and disappears on reload.
   ========================================================================== */

window.SITE_CONFIG = {
  // EDIT ME: the web address of your server on Render
  API_URL: "https://mher-portfolio-api.onrender.com",

  // How long (seconds) one browser must wait between notes.
  // This is a friendly speed bump; the server enforces its own limit too.
  COOLDOWN_SECONDS: 60,
};
