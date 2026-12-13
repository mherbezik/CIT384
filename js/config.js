/* ==========================================================================
   config.js  —  YOUR SETTINGS (the only JS file you need to edit)
   --------------------------------------------------------------------------
   How the message form works:
     This website is just files (HTML/CSS/JS), and files can't store anything.
     So the "Say Hi" form sends each message to a tiny SERVER program (the
     /server folder of this project), which runs on Render and saves the
     message in a Render Postgres database:

        visitor's browser  --->  your server on Render  --->  database

     Your browser can't talk to the database directly (that would mean
     putting a secret password in a public file), so the server is the
     go-between and the only thing that knows the password.

   WHAT TO DO:
     1. Follow the guide to deploy the server on Render.
     2. Render gives it an address like  https://mher-portfolio-api.onrender.com
     3. Paste that address between the quotes on the API_URL line below.
        (No slash on the end. This address is public; that's fine. It is NOT
        a password.)
   Leave API_URL empty ("") and the form runs in harmless DEMO MODE.
   ========================================================================== */

window.SITE_CONFIG = {
  // EDIT ME: the web address of your server on Render
  API_URL: "",

  // How long (seconds) one browser must wait between messages.
  // This is a friendly speed bump; the server enforces its own limit too.
  COOLDOWN_SECONDS: 60,
};
