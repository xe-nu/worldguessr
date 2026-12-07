# WorldGuessr

A GeoGuessr-style game written in vanilla JavaScript, with the Google Maps / Street View API and a small Node WebSocket server. You land somewhere on Earth, look around, and pin your guess on the map. A game is five rounds, and the closer your guess, the higher the score. You can play solo, take the daily challenge, or duel a friend online with the same locations and live scores.

The interface comes in Romanian and English (it follows the browser on the first visit) and has five color themes.

## Features

Maps

- 28 maps: World, Europe, Americas, Asia & Oceania, four themed maps and 20 single-country maps. The themed maps are Capitals, Wonders of the world (the Taj Mahal, Christ the Redeemer, Angkor Wat, the Statue of Liberty and the Great Wall, among others), Urban areas and Rural world. The country maps are Romania, Japan, Israel, France, Germany, Italy, Spain, UK, USA, Canada, Brazil, Argentina, Mexico, Australia, India, South Korea, Turkey, Poland, Thailand and South Africa.
- Start points are picked at random inside country regions instead of from a city list. The game uses the nearest official panorama and avoids places and countries you saw recently, so you stop landing in capitals.
- The guess map is locked to the world, with no grey area below Antarctica or past the date line.

Playing

- Each round ends with a result map, and a summary map closes the game.
- Four modes: Move, No Move, NMPZ (no move, pan or zoom) and Flash. In Flash you see the location for 0.1 s, or any time from 0.1 to 30 s, then guess from memory. Timers of 1, 3 or 5 minutes are optional.
- Press `C` to save a checkpoint, `V` to jump back to it and `R` to return to the starting spot. A round compass turns with your view, and clicking it faces north. The compass shows in every mode.
- The daily challenge and challenge links work without a backend: a shared seed gives a friend the same five locations.
- Your personal best and game history are stored locally. The layout is responsive, `Space` confirms a guess and `Enter` starts the next round.

Scoring

- The score is `5000 · e^(−10·d·m / size)`, inspired by GeoGuessr. Here `d` is the distance, `m` is the distance multiplier and `size` depends on the map, so a 50 km miss costs far more in Israel than on the world map.
- The distance multiplier goes from 0.1 to 10 and defaults to 1. Above 1 the game is stricter, below 1 it is more forgiving.

Duels

- Create a room and send the code or the link. Both players get the same location each round. The server computes the scores, so editing the page cannot change them, and a player who reloads or loses connection rejoins the running game.
- With health points, you set a starting health, for example 6000. Each round the player with the lower score loses health equal to the score difference times that round's damage multiplier. The multiplier grows every round like in GeoGuessr (1.0, 1.3, 1.6, 1.9 by default), and both the starting value and the step are settable. Players appear in the top corners with health bars and a damage animation, and the duel ends when someone reaches 0. With health set to 0 you get the classic five rounds on points.
- After a game you can change the map, timer, mode, multiplier or health from the results screen, solo or in a duel (the host decides), and rematch without going back to the menu.

## Run it

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project, enable **Maps JavaScript API** and create an API key.
2. Install and start the server:

   ```bash
   npm install
   npm start
   ```

3. Open `http://localhost:3000`. The game asks for your key on first launch and keeps it in your browser's `localStorage`.

To skip the prompt, and to let friends play without their own key, give the key to the server: copy `.env.example` to `.env`, fill in `GOOGLE_MAPS_API_KEY` and restart. The server hands it to the page through `/config.js`.

> Anyone who opens the page can copy the key the browser receives. In Google Cloud, restrict it to **HTTP referrers** (your site's domain only) and set a **budget / quota limit**.

Solo play also works with any static server (`python -m http.server`), but multiplayer needs `npm start`. Node reads the server code once at startup, so restart `npm start` after changing anything in `server.js`, `server/` or `js/core.js`. The game shows a banner when the page is newer than the running server.

## Play 1v1 with a friend

Open the game, press **Duel with a friend**, enter a name and press **Create room**. Send the room code or the invite link. Your friend opens it, enters a name and joins, and the host picks the map, time limit and mode and starts the duel.

Your friend has to reach your server, and there are three ways to arrange that.

**Tonight, from your own laptop (no account needed).** Run the game, then in a second terminal start a free Cloudflare quick tunnel ([install cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)):

```bash
cloudflared tunnel --url http://localhost:3000
```

It prints an address like `https://something-random.trycloudflare.com`, which you send to your friend. Google checks the website address of your key, so add `https://*.trycloudflare.com/*` to the key's **HTTP referrers** in Google Cloud. A quick tunnel gets a new address every time, and your laptop has to stay on with the game running.

**Always available, on Render (free).** Push the repo to GitHub, create a new Blueprint on [render.com](https://render.com) from it (`render.yaml` is included), set the `GOOGLE_MAPS_API_KEY` environment variable and add `https://<your-service>.onrender.com/*` to the key's referrers. The free plan sleeps after about 15 idle minutes, so the first load can take a minute.

**Same Wi-Fi.** Open `http://<your-laptop-ip>:3000` on the other device and add that address to the key's referrers.

Vercel cannot host the server part: it runs short-lived serverless functions and cannot keep WebSocket connections open. Static hosting such as GitHub Pages or Vercel can still serve the page, with `serverUrl` in `config.js` pointing to a server hosted elsewhere (for example `wss://worldguessr.onrender.com/ws`).

## Tests

The game logic (`core.js`), the translations, the multiplayer room logic and the HTTP/WebSocket server run in plain Node:

```bash
npm test
```

Street View needs a real API key, so the automated tests do not cover it. For UI work without a key, start the server with `WG_MOCK=1 npm start`. The page then uses `tests/mock-maps.js`, a fake Maps API that draws a grid and coloured panoramas.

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
- Accounts, a public leaderboard and spectating a room
