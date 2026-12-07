# Relay for online games (Cloudflare TURN)

On mobile data most phones can't connect to each other directly, so online games need a relay (a TURN server).
This folder is a tiny Cloudflare Worker that gives the app short-lived relay credentials. Cloudflare's TURN
service has a generous free allowance (chess uses a few kilobytes per game), runs in Johannesburg and Cape Town
among many other cities, and the relay only ever sees encrypted data — games are end-to-end encrypted (DTLS).

## One-time setup (about 10 minutes)

1. **Cloudflare account** — sign up free at dash.cloudflare.com.
2. **Create a TURN key** — in the dashboard: *Realtime* → *TURN Server* → *Create*. Copy the **Key ID** and the
   **API token** it shows (the token is shown once).
3. **Deploy the Worker** — in a terminal, in this folder:

   ```
   npx wrangler login
   npx wrangler secret put TURN_KEY_ID
   npx wrangler secret put TURN_KEY_API_TOKEN
   npx wrangler deploy
   ```

   Paste the values when asked (they're stored encrypted at Cloudflare, never in this repo). Deploy prints an
   address like `https://chess-turn.<your-name>.workers.dev`.
4. **Tell the app** — put that address in `TURN_URL` in `config.js` (it's not a secret), commit and push.
   Or, just for your own browser, paste it in *Settings → Online play → Relay credentials address*.
5. **Check** — *Settings → Online play → Test relay* should say "Relay works".

If you host the app somewhere else, add that site's address to `ALLOWED_ORIGINS` in `wrangler.toml` and deploy again.

Only one of the two players needs a working relay for a game to connect, but it's most reliable when both have it.
