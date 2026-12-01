/*
 * Traduceri (română și engleză). Fără dependențe de DOM, ca să poată fi testat în Node: node --test
 * Textele cu {nume} primesc parametri prin t("cheie", { nume: valoare }).
 * Numele țărilor sunt în regions.js și se iau prin Core.countryName(id, limbă).
 */
(function (root) {
    "use strict";

    const STRINGS = {
        ro: {
            "locale": "ro-RO",
            "meta.description": "Joc de ghicit locații cu Google Street View: solo, provocarea zilei și duel online cu un prieten.",

            "picker.theme": "Temă",
            "picker.lang": "Limbă",
            "theme.burgundy": "Burgundy",
            "theme.aqua": "Aqua",
            "theme.violet": "Deep Purple",
            "theme.golden": "Golden",
            "theme.pinkyellow": "Roz și galben",
            "lang.ro": "Română",
            "lang.en": "English",

            "setup.title": "Aproape gata de joc",
            "setup.intro": "Ai nevoie de propria cheie Google Maps. Rămâne doar în browserul tău.",
            "setup.hint": "În Google Cloud Console activează <strong>Maps JavaScript API</strong> și creează o cheie. Dacă vrei s-o folosești public, restricționeaz-o la domeniul site-ului.",
            "setup.save": "Salvează și pornește",

            "hero.title": "Unde pe Pământ<br>ești?",
            "hero.sub": "Cinci runde Street View și un pin pe hartă. Cu cât ești mai aproape, cu atât scorul e mai mare.",

            "challenge.title": "Ai primit o provocare",
            "challenge.clear": "Joacă liber",
            "challenge.noTime": "fără limită de timp",

            "group.regions": "Regiuni",
            "group.countries": "Țări",
            "group.map": "Harta",
            "pack.world": "Lume",
            "pack.europa": "Europa",
            "pack.americi": "Americi",
            "pack.asia": "Asia și Oceania",
            "group.special": "Hărți tematice",
            "pack.capitals": "Capitale",
            "pack.wonders": "Minuni ale lumii",
            "pack.urban": "Zone urbane",
            "pack.rural": "Lumea rurală",

            "group.time": "Limită de timp",
            "time.none": "Nelimitat",
            "time.min": "{n} min",

            "group.mode": "Mod de joc",
            "mode.MOVE": "Move",
            "mode.NO_MOVE": "No Move",
            "mode.NMPZ": "NMPZ",
            "mode.FLASH": "Flash",
            "modedesc.FLASH": "Vezi locul doar {s} s, apoi ghicești din memorie.",
            "setting.mult": "Multiplicator distanță",
            "setting.mult.hint": "Distanța se înmulțește cu valoarea aleasă înainte de scor: peste 1 e mai strict, sub 1 e mai blând.",
            "setting.flash": "Secunde de vizibilitate",
            "setting.hp": "Viață în duel",
            "setting.hp.hint": "0 = 5 runde pe puncte. Altfel pierzi viață egală cu diferența de scor înmulțită cu multiplicatorul rundei, până cade cineva la 0.",
            "setting.dmgStart": "Daune: runda 1",
            "setting.dmgStep": "Creștere pe rundă",
            "duel.dmg": "Daune ×{m}",
            "result.mult": "Multiplicator distanță ×{m}: se socotește ca {d}",
            "flash.hidden": "Locul a dispărut. Ghicește din memorie.",
            "hp.unit": "HP",
            "modedesc.MOVE": "Te poți deplasa liber.",
            "modedesc.NO_MOVE": "Doar rotire și zoom.",
            "modedesc.NMPZ": "Fără mișcare, rotire sau zoom.",

            "start.free": "Joacă solo",
            "start.challenge": "Joacă provocarea",
            "daily.title": "Provocarea zilei",
            "daily.sub": "Aceleași locații pentru toți",
            "daily.done": "Scorul tău azi: {score}",
            "duel.title": "Duel cu un prieten",
            "duel.sub": "Aceeași locație, scor în direct",
            "stat.best": "Cel mai bun scor",
            "stat.games": "Jocuri jucate",
            "footer.source": "Cod sursă",
            "footer.reset": "Resetează cheia API",

            "hud.round": "Runda",
            "hud.score": "Scor",
            "hud.quit": "Înapoi la meniu",
            "map.expand": "Mărește harta",
            "map.shrink": "Micșorează harta",
            "sv.label": "Vedere Street View",
            "guess.placeholder": "Alege un punct pe hartă",
            "guess.ready": "Ghicește!",
            "guess.sent": "Ghicire trimisă",

            "nav.north": "Orientează spre nord",
            "nav.spawn": "Start",
            "nav.checkpoint": "Checkpoint",
            "nav.rollback": "La checkpoint",
            "nav.spawnTip": "Înapoi la locul de start (R)",
            "nav.checkpointTip": "Salvează un checkpoint aici (C)",
            "nav.rollbackTip": "Înapoi la checkpoint (V)",
            "nav.spawned": "Ai revenit la locul de start",
            "nav.saved": "Checkpoint salvat",
            "nav.rolled": "Ai revenit la checkpoint",
            "nav.none": "Nu ai niciun checkpoint încă",

            "result.total": "Scor total",
            "ring.of": "din 5.000",
            "result.noGuess": "Fără ghicire",
            "result.in": "Locația: {country}",
            "next.next": "Runda următoare",
            "next.final": "Vezi rezultatele",
            "next.waiting": "Aștept: {names}",
            "msg.perfect": "Perfect!",
            "msg.excellent": "Excelent!",
            "msg.great": "Foarte bine!",
            "msg.ok": "Nu e rău",
            "msg.low": "Mai încearcă",
            "msg.zero": "Poate data viitoare",

            "final.title": "Joc terminat",
            "final.win": "Ai câștigat!",
            "final.lose": "{name} a câștigat",
            "final.draw": "Egalitate",
            "final.rematch": "Revanșă",
            "final.rematchWait": "Aștept ceilalți jucători…",
            "rating.god": "Zeul Geografiei",
            "rating.master": "Maestru",
            "rating.explorer": "Explorator",
            "rating.traveler": "Călător",
            "rating.lost": "Turist Rătăcit",
            "record.new": "Record personal nou! Înainte: {score}",
            "record.tied": "Ai egalat recordul personal.",
            "final.again": "Joacă din nou",
            "final.settings": "Setări",
            "final.settingsGuest": "Doar gazda poate schimba setările.",
            "final.share": "Copiază linkul provocării",
            "ui.menu": "Meniu",
            "share.done": "Link copiat. Trimite-l cuiva ca să joace aceleași locații.",
            "share.prompt": "Copiază linkul:",
            "ui.you": "Tu",

            "lobby.name": "Numele tău",
            "lobby.name.ph": "Andrei",
            "lobby.create": "Creează o cameră",
            "lobby.create.sub": "Tu alegi harta, prietenul intră cu un cod.",
            "lobby.create.btn": "Creează camera",
            "lobby.join": "Intră într-o cameră",
            "lobby.join.sub": "Ai primit un cod sau un link?",
            "lobby.join.btn": "Intră",
            "lobby.roomCode": "Cod cameră",
            "lobby.copyLink": "Copiază linkul",
            "lobby.copied": "Link copiat. Trimite-l prietenului tău.",
            "lobby.players": "Jucători",
            "lobby.host": "gazdă",
            "lobby.you": "tu",
            "lobby.offline": "deconectat",
            "lobby.empty": "Aștept un adversar…",
            "lobby.start": "Începe duelul",
            "lobby.needPlayer": "Mai e nevoie de încă un jucător.",
            "lobby.hostStarts": "Gazda pornește jocul.",
            "lobby.leave": "Părăsește camera",

            "net.connecting": "Se conectează la server…",
            "net.outdated": "Serverul rulează o versiune veche. Oprește-l (Ctrl+C) și pornește-l din nou cu npm start.",
            "net.failed": "Nu mă pot conecta la serverul de joc. Multiplayer-ul are nevoie de serverul Node (npm start).",
            "net.lost": "Conexiunea s-a pierdut. Reîncerc…",
            "net.back": "Conexiune restabilită",
            "net.replaced": "Ai deschis jocul în altă filă. Această filă s-a deconectat.",
            "net.abandoned": "Adversarul a plecat. Ai revenit în cameră.",
            "net.left": "{name} a părăsit camera.",
            "net.error.no_room": "Camera nu există sau a expirat.",
            "net.error.full": "Camera e plină.",
            "net.error.started": "Jocul din această cameră a început deja.",
            "net.error.need_players": "Mai e nevoie de încă un jucător.",
            "net.error.generic": "Ceva n-a mers. Încearcă din nou.",
            "mp.waitLoc": "Se așteaptă locația…",
            "mp.waitOthers": "Se așteaptă ceilalți jucători…",
            "mp.guessed": "a ghicit",
            "mp.thinking": "se gândește",
            "mp.offline": "offline",
            "grace.text": "{name} a ghicit! Mai ai {s} s",

            "loader.default": "Se încarcă...",
            "loader.connect": "Se conectează la Google Maps…",
            "loader.find": "Se caută o locație…",
            "loader.prepare": "Se pregătește runda…",
            "err.retry": "Încearcă din nou",
            "err.api": "Serviciul Street View nu răspunde ({status}). Verifică cheia, cota și conexiunea.",
            "err.coverage": "Nu am găsit o locație cu acoperire Street View. Mai încearcă o dată.",
            "err.pano": "Panorama nu a putut fi afișată. Încearcă din nou.",
            "err.maps": "Nu m-am putut conecta la Google Maps. Verifică conexiunea la internet și cheia API.",
            "err.authConfig": "Cheia din config.js a fost respinsă de Google. Verifică restricțiile și dacă Maps JavaScript API e activat.",
            "err.authSetup": "Google a respins cheia. Verifică dacă Maps JavaScript API e activat pe proiect, dacă facturarea e configurată și dacă restricțiile permit acest site.",
            "err.keyInvalid": "Cheia introdusă nu pare validă. O găsești în Google Cloud Console, la Credentials.",
            "confirm.resetKey": "Ștergi cheia API salvată? Va trebui s-o introduci din nou.",
            "confirm.quit": "Ieși din joc? Progresul se pierde.",
            "confirm.quitMp": "Ieși din duel? Adversarul va continua fără tine.",

            "compass": "N,NE,E,SE,S,SV,V,NV"
        },

        en: {
            "locale": "en-US",
            "meta.description": "A location guessing game built on Google Street View: solo, daily challenge and online duels with a friend.",

            "picker.theme": "Theme",
            "picker.lang": "Language",
            "theme.burgundy": "Burgundy",
            "theme.aqua": "Aqua",
            "theme.violet": "Deep Purple",
            "theme.golden": "Golden",
            "theme.pinkyellow": "Pink & Yellow",
            "lang.ro": "Română",
            "lang.en": "English",

            "setup.title": "Almost ready to play",
            "setup.intro": "You need your own Google Maps key. It stays in your browser only.",
            "setup.hint": "In Google Cloud Console enable <strong>Maps JavaScript API</strong> and create a key. If you plan to use it publicly, restrict it to your site's domain.",
            "setup.save": "Save and start",

            "hero.title": "Where on Earth<br>are you?",
            "hero.sub": "Five Street View rounds and one pin on the map. The closer you land, the more you score.",

            "challenge.title": "You received a challenge",
            "challenge.clear": "Play freely",
            "challenge.noTime": "no time limit",

            "group.regions": "Regions",
            "group.countries": "Countries",
            "group.map": "Map",
            "pack.world": "World",
            "pack.europa": "Europe",
            "pack.americi": "Americas",
            "pack.asia": "Asia & Oceania",
            "group.special": "Themed maps",
            "pack.capitals": "Capitals",
            "pack.wonders": "Wonders of the world",
            "pack.urban": "Urban areas",
            "pack.rural": "Rural world",

            "group.time": "Time limit",
            "time.none": "Unlimited",
            "time.min": "{n} min",

            "group.mode": "Game mode",
            "mode.MOVE": "Move",
            "mode.NO_MOVE": "No Move",
            "mode.NMPZ": "NMPZ",
            "mode.FLASH": "Flash",
            "modedesc.FLASH": "You see the location for only {s} s, then guess from memory.",
            "setting.mult": "Distance multiplier",
            "setting.mult.hint": "Distance is multiplied by this value before scoring: above 1 is stricter, below 1 is more forgiving.",
            "setting.flash": "Seconds of visibility",
            "setting.hp": "Duel health",
            "setting.hp.hint": "0 = 5 rounds on points. Otherwise you lose health equal to the score difference times the round's multiplier, until someone hits 0.",
            "setting.dmgStart": "Damage: round 1",
            "setting.dmgStep": "Increase per round",
            "duel.dmg": "Damage ×{m}",
            "result.mult": "Distance multiplier ×{m}: counted as {d}",
            "flash.hidden": "The location is gone. Guess from memory.",
            "hp.unit": "HP",
            "modedesc.MOVE": "Move around freely.",
            "modedesc.NO_MOVE": "Look around and zoom only.",
            "modedesc.NMPZ": "No moving, panning or zooming.",

            "start.free": "Play solo",
            "start.challenge": "Play the challenge",
            "daily.title": "Daily challenge",
            "daily.sub": "Same locations for everyone",
            "daily.done": "Your score today: {score}",
            "duel.title": "Duel with a friend",
            "duel.sub": "Same location, live scores",
            "stat.best": "Best score",
            "stat.games": "Games played",
            "footer.source": "Source code",
            "footer.reset": "Reset API key",

            "hud.round": "Round",
            "hud.score": "Score",
            "hud.quit": "Back to menu",
            "map.expand": "Enlarge map",
            "map.shrink": "Shrink map",
            "sv.label": "Street View",
            "guess.placeholder": "Pick a point on the map",
            "guess.ready": "Guess!",
            "guess.sent": "Guess sent",

            "nav.north": "Face north",
            "nav.spawn": "Start",
            "nav.checkpoint": "Checkpoint",
            "nav.rollback": "To checkpoint",
            "nav.spawnTip": "Back to the starting spot (R)",
            "nav.checkpointTip": "Save a checkpoint here (C)",
            "nav.rollbackTip": "Back to your checkpoint (V)",
            "nav.spawned": "Back at the starting spot",
            "nav.saved": "Checkpoint saved",
            "nav.rolled": "Back at your checkpoint",
            "nav.none": "No checkpoint yet",

            "result.total": "Total score",
            "ring.of": "of 5,000",
            "result.noGuess": "No guess",
            "result.in": "Location: {country}",
            "next.next": "Next round",
            "next.final": "See results",
            "next.waiting": "Waiting for {names}",
            "msg.perfect": "Perfect!",
            "msg.excellent": "Excellent!",
            "msg.great": "Very good!",
            "msg.ok": "Not bad",
            "msg.low": "Keep trying",
            "msg.zero": "Maybe next time",

            "final.title": "Game over",
            "final.win": "You won!",
            "final.lose": "{name} won",
            "final.draw": "It's a draw",
            "final.rematch": "Rematch",
            "final.rematchWait": "Waiting for the other players…",
            "rating.god": "Geography God",
            "rating.master": "Master",
            "rating.explorer": "Explorer",
            "rating.traveler": "Traveler",
            "rating.lost": "Lost Tourist",
            "record.new": "New personal best! Before: {score}",
            "record.tied": "You matched your personal best.",
            "final.again": "Play again",
            "final.settings": "Settings",
            "final.settingsGuest": "Only the host can change the settings.",
            "final.share": "Copy challenge link",
            "ui.menu": "Menu",
            "share.done": "Link copied. Send it to someone to play the same locations.",
            "share.prompt": "Copy the link:",
            "ui.you": "You",

            "lobby.name": "Your name",
            "lobby.name.ph": "Alex",
            "lobby.create": "Create a room",
            "lobby.create.sub": "You pick the map, your friend joins with a code.",
            "lobby.create.btn": "Create room",
            "lobby.join": "Join a room",
            "lobby.join.sub": "Got a code or a link?",
            "lobby.join.btn": "Join",
            "lobby.roomCode": "Room code",
            "lobby.copyLink": "Copy link",
            "lobby.copied": "Link copied. Send it to your friend.",
            "lobby.players": "Players",
            "lobby.host": "host",
            "lobby.you": "you",
            "lobby.offline": "offline",
            "lobby.empty": "Waiting for an opponent…",
            "lobby.start": "Start the duel",
            "lobby.needPlayer": "One more player is needed.",
            "lobby.hostStarts": "The host starts the game.",
            "lobby.leave": "Leave room",

            "net.connecting": "Connecting to the server…",
            "net.outdated": "The server is running an old version. Stop it (Ctrl+C) and start it again with npm start.",
            "net.failed": "Can't reach the game server. Multiplayer needs the Node server (npm start).",
            "net.lost": "Connection lost. Reconnecting…",
            "net.back": "Connection restored",
            "net.replaced": "You opened the game in another tab. This tab was disconnected.",
            "net.abandoned": "Your opponent left. You're back in the lobby.",
            "net.left": "{name} left the room.",
            "net.error.no_room": "That room doesn't exist or has expired.",
            "net.error.full": "The room is full.",
            "net.error.started": "The game in this room has already started.",
            "net.error.need_players": "One more player is needed.",
            "net.error.generic": "Something went wrong. Try again.",
            "mp.waitLoc": "Waiting for the location…",
            "mp.waitOthers": "Waiting for the other players…",
            "mp.guessed": "guessed",
            "mp.thinking": "thinking",
            "mp.offline": "offline",
            "grace.text": "{name} guessed! {s}s left",

            "loader.default": "Loading...",
            "loader.connect": "Connecting to Google Maps…",
            "loader.find": "Finding a location…",
            "loader.prepare": "Preparing the round…",
            "err.retry": "Try again",
            "err.api": "The Street View service is not responding ({status}). Check your key, quota and connection.",
            "err.coverage": "Could not find a location with Street View coverage. Try again.",
            "err.pano": "The panorama could not be displayed. Try again.",
            "err.maps": "Could not connect to Google Maps. Check your internet connection and API key.",
            "err.authConfig": "Google rejected the key in config.js. Check its restrictions and that Maps JavaScript API is enabled.",
            "err.authSetup": "Google rejected the key. Check that Maps JavaScript API is enabled on the project, that billing is set up and that the restrictions allow this site.",
            "err.keyInvalid": "The key you entered does not look valid. You can find it in Google Cloud Console under Credentials.",
            "confirm.resetKey": "Delete the saved API key? You will need to enter it again.",
            "confirm.quit": "Leave the game? Your progress will be lost.",
            "confirm.quitMp": "Leave the duel? Your opponent will carry on without you.",

            "compass": "N,NE,E,SE,S,SW,W,NW"
        }
    };

    const LANGUAGES = ["ro", "en"];
    const DEFAULT_LANGUAGE = "en";
    let current = "ro";

    function setLanguage(lang) {
        current = LANGUAGES.includes(lang) ? lang : DEFAULT_LANGUAGE;
        return current;
    }

    function getLanguage() {
        return current;
    }

    /** Limba salvată dacă e validă, altfel română pentru browsere în română și engleză pentru restul. */
    function detectLanguage(saved, browserLanguages) {
        if (LANGUAGES.includes(saved)) return saved;
        const list = browserLanguages && browserLanguages.length ? browserLanguages : [];
        const first = String(list[0] || "").toLowerCase();
        return first.startsWith("ro") ? "ro" : DEFAULT_LANGUAGE;
    }

    function t(key, params) {
        let text = (STRINGS[current] && STRINGS[current][key]) || STRINGS.ro[key] || key;
        if (params) {
            text = text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? params[name] : match));
        }
        return text;
    }

    function locale() {
        return t("locale");
    }

    function formatNumber(n) {
        return n.toLocaleString(locale());
    }

    const api = { STRINGS, LANGUAGES, DEFAULT_LANGUAGE, setLanguage, getLanguage, detectLanguage, t, locale, formatNumber };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.WGI18n = api;
})(typeof window !== "undefined" ? window : globalThis);
