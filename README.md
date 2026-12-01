# WorldGuessr

A GeoGuessr-style game built with vanilla JavaScript, the Google Maps / Street View API and a tiny Node WebSocket server.
You are dropped somewhere on Earth, look around, and pin your guess on the map. Five rounds, closer guesses score more.
Play solo, take the daily challenge, or **duel a friend online** (1v1 with the same locations and live scores).

The interface is available in Romanian and English (it follows the browser the first time) and has five color themes.

## Features

- **5 rounds** of Street View with a result map after each round and a summary map at the end
- **Duel mode (online multiplayer)**: create a room, send the code or link, both players get the same location each round. The server computes scores, so nobody can cheat by editing the page. If one player reloads the page or loses connection they rejoin the running game
- **28 maps**: World, Europe, Americas, Asia & Oceania, four themed maps (**Capitals**, **Wonders of the world** such as the Taj Mahal, Christ the Redeemer, Angkor Wat, the Statue of Liberty and the Great Wall, **Urban areas** and **Rural world**) and 20 single-country maps (Romania, Japan, Israel, France, Germany, Italy, Spain, UK, USA, Canada, Brazil, Argentina, Mexico, Australia, India, South Korea, Turkey, Poland, Thailand, South Africa)
- **Varied locations**: points are picked at random inside country regions (not from a list of cities), the nearest official panorama is used, and recently seen places and countries are avoided, so you do not keep landing in capitals
- **Navigation helpers**: save a checkpoint (`C`), jump back to it (`V`), return to the starting spot (`R`), and a circular compass that rotates with your view (click it to face north)
- **Game modes**: Move, No Move, NMPZ (no move, pan or zoom) and **Flash** (you see the location for only 0.1 s, or any duration you set from 0.1 to 30 s, then guess from memory), with optional 1, 3 or 5 minute timers. The compass is shown in every mode
- **Distance multiplier** (0.1 to 10): the distance is multiplied before scoring, so above 1 is stricter and below 1 is more forgiving
- **Duel with health points**: set a starting health (for example 6000). Each round the player with the lower score loses health equal to the score difference times the round's **damage multiplier**, which grows every round like in GeoGuessr (1.0, 1.3, 1.6, 1.9... both the starting value and the step are settable). Players are shown in the top corners with health bars and a damage animation, and the duel runs until someone reaches 0. Leave it at 0 for the classic 5 rounds on points
- **Change settings after a game** (map, timer, mode, multiplier, health) from the results screen, solo or in a duel (the host decides), then rematch without going back to the menu
- **Daily challenge** and **challenge links** (a shared seed gives a friend the exact same five locations, no backend needed)
- **Scoring inspired by GeoGuessr**: `5000 · e^(−10·d / size)`, where `size` depends on the map, so a 50 km miss costs far more in Israel than on the world map
- The guess map is locked to the world (no grey area below Antarctica or beyond the date line)
- Personal best and history stored locally; responsive layout; keyboard shortcuts (`Space` guess, `Enter` next round)

## Run it

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project, enable **Maps JavaScript API** and create an API key.
2. Install and start the server:

   ```bash
   npm install
   npm start
   ```

3. Open `http://localhost:3000`. The game asks for your key on first launch and keeps it in your browser's `localStorage`.

To skip the prompt (and to let friends play without their own key), provide the key to the server: copy `.env.example` to `.env`, fill in `GOOGLE_MAPS_API_KEY`, restart. The server hands it to the page through `/config.js`.

> A key that the browser receives can be copied by anyone who opens the page. In Google Cloud restrict it to **HTTP referrers** (your site's domain only) and set a **budget / quota limit**.

Solo play also works with any static server (`python -m http.server`), but multiplayer needs `npm start`.

## Play 1v1 with a friend

Open the game, press **Duel with a friend**, enter a name and **Create room**. Send the room code or the invite link; your friend opens it, enters a name and joins. The host picks the map, time limit and mode, then starts the duel.

Your friend must be able to reach your server. Pick one:

**A) Tonight, from your own laptop (no account needed).** Run the game, then in a second terminal start a free Cloudflare quick tunnel ([install cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)):

```bash
cloudflared tunnel --url http://localhost:3000
```

It prints an address like `https://something-random.trycloudflare.com`. Send that to your friend. Then, because Google checks the website address of your key, add `https://*.trycloudflare.com/*` to the key's **HTTP referrers** in Google Cloud (a quick tunnel gets a new address every time). Your laptop must stay on and the game running.

**B) Always available: deploy to Render (free).** Push the repo to GitHub, create a new **Blueprint** on [render.com](https://render.com) from it (`render.yaml` is included), set the `GOOGLE_MAPS_API_KEY` environment variable and add `https://<your-service>.onrender.com/*` to the key's referrers. The free plan sleeps after ~15 idle minutes, so the first load can take a minute.

**C) Same Wi-Fi.** Open `http://<your-laptop-ip>:3000` on the other device (add that address to the key's referrers).

Vercel is not suitable for the server part: it runs short-lived serverless functions and cannot keep WebSocket connections open. Static hosting such as GitHub Pages or Vercel can still serve the page, with `serverUrl` in `config.js` pointing to a server hosted elsewhere (for example `wss://worldguessr.onrender.com/ws`).

## Tests

Game logic (`core.js`), translations, the multiplayer room logic and the HTTP/WebSocket server run in plain Node:

```bash
npm test
```

Street View itself needs a real API key and is not covered by the automated tests. For UI work without a key, start the server with `WG_MOCK=1 npm start`: the page then uses `tests/mock-maps.js`, a fake Maps API that draws a grid and coloured panoramas.

## Project structure

```
index.html          markup and screens
css/style.css       design tokens (5 themes) and components
config.js           optional API key / serverUrl
server.js           static files + WebSocket server
server/rooms.js     room and round logic for multiplayer (tested)
js/regions.js       countries and the regions random points are drawn from
js/places.js        hand-picked capitals, big cities and wonders for the themed maps
js/core.js          pure game logic: seeded randomness, scoring, packs (tested, shared with the server)
js/i18n.js          translations (ro, en)
js/util.js          storage, screens, toast, shared state
js/gmaps.js         Google Maps loading, map options, pins, Street View location search
js/game.js          rounds, guess map, navigation, results, multiplayer round flow
js/lobby.js         room lobby and connection handling
js/net.js           WebSocket client with automatic reconnect
js/backdrop.js      the dotted world map behind the menu
js/app.js           menu, themes, language, boot
tests/              Node tests and the mock Maps API
```

## Ideas for later

- Replace the legacy `google.maps.Marker` with `AdvancedMarkerElement`
- Rounds with a health bar (damage based on the score difference), like GeoGuessr duels
- Accounts, a public leaderboard, spectating a room
