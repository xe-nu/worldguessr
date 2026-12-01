/*
 * Logica pură a jocului (fără DOM și fără Google Maps), ca să poată fi testată în Node
 * și folosită și de serverul de multiplayer. Rulează testele cu: node --test
 */
(function (root) {
    "use strict";

    const COUNTRIES = typeof WG_COUNTRIES !== "undefined" ? WG_COUNTRIES : require("./regions.js");
    const COUNTRY_BY_ID = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));
    const PLACES_RAW = typeof WG_PLACES !== "undefined" ? WG_PLACES : require("./places.js");
    const EXTRA_COUNTRIES = PLACES_RAW.EXTRA_COUNTRIES;

    const toPlace = ([id, en, ro, c, lat, lng, r]) => ({ id, en, ro, c, lat, lng, r: r || 0 });
    const CAPITALS = PLACES_RAW.CAPITALS.map(toPlace);
    const URBAN = PLACES_RAW.URBAN.map(toPlace);
    const WONDERS = PLACES_RAW.WONDERS.map(toPlace);
    const PLACE_BY_ID = Object.fromEntries([...CAPITALS, ...URBAN, ...WONDERS].map((p) => [p.id, p]));
    // Orașele (capitale + zone urbane): hărțile rurale se țin departe de ele.
    const CITY_POINTS = [...CAPITALS, ...URBAN].map((p) => ({ lat: p.lat, lng: p.lng }));

    // Crește când se schimbă protocolul de multiplayer: clientul avertizează dacă serverul pornit e mai vechi.
    const PROTOCOL_VERSION = 2;
    const MAX_ROUNDS = 5;
    const MAX_SCORE = 5000;
    const PERFECT_KM = 0.025;
    const EARTH_RADIUS_KM = 6371;

    /*
     * Pachete de hărți. sizeKm e „mărimea” hărții folosită la scor (ca în GeoGuessr, scorul depinde
     * de cât de mare e zona). Sunt valori alese pentru joc, nu date oficiale.
     * sepKm = distanța minimă dintre două locații ale aceluiași joc.
     */
    const REGION_PACKS = {
        world: { conts: null, sizeKm: 14916.862, sepKm: 400 },
        europa: { conts: ["EU"], sizeKm: 4500, sepKm: 200 },
        americi: { conts: ["NA", "SA"], sizeKm: 12000, sepKm: 300 },
        asia: { conts: ["AS", "OC"], sizeKm: 12000, sepKm: 300 }
    };

    // Țările care au pachet propriu, în ordinea în care apar în meniu.
    const COUNTRY_PACK_IDS = ["ro", "jp", "il", "fr", "de", "it", "es", "gb", "us", "ca", "br", "ar", "mx", "au", "in", "kr", "tr", "pl", "th", "za"];

    const PACKS = {};
    for (const [id, def] of Object.entries(REGION_PACKS)) {
        PACKS[id] = {
            id,
            kind: "region",
            countries: COUNTRIES.filter((c) => !def.conts || def.conts.includes(c.cont)),
            sizeKm: def.sizeKm,
            sepKm: def.sepKm
        };
    }
    for (const id of COUNTRY_PACK_IDS) {
        const country = COUNTRY_BY_ID[id];
        PACKS[id] = {
            id,
            kind: "country",
            countries: [country],
            sizeKm: country.size,
            sepKm: Math.max(4, Math.round(country.size / 25))
        };
    }
    const REGION_PACK_IDS = Object.keys(REGION_PACKS);

    // Hărți tematice: locuri alese una câte una (capitale, minuni, orașe) sau zone rurale.
    const RURAL_COUNTRY_IDS = ["us", "ca", "mx", "br", "ar", "cl", "au", "nz", "za", "fr", "de", "es", "pt", "it", "gb", "ie", "pl", "ro",
        "se", "no", "fi", "is", "bg", "gr", "tr", "hu", "cz", "at", "in", "th", "id", "jp", "kr", "co", "pe", "uy", "hr", "sk", "si",
        "ee", "lv", "lt", "dk", "nl", "ch"];
    const WORLD_SIZE_KM = 14916.862;
    const SPECIAL_PACK_IDS = ["capitals", "wonders", "urban", "rural"];
    PACKS.capitals = { id: "capitals", kind: "places", places: CAPITALS, countries: [], sizeKm: WORLD_SIZE_KM, sepKm: 300, jitterKm: 3, radius: 4000 };
    PACKS.wonders = { id: "wonders", kind: "places", places: WONDERS, countries: [], sizeKm: WORLD_SIZE_KM, sepKm: 250, jitterKm: 0, radius: 500 };
    PACKS.urban = { id: "urban", kind: "places", places: URBAN, countries: [], sizeKm: WORLD_SIZE_KM, sepKm: 300, jitterKm: 9, radius: 1500 };
    PACKS.rural = {
        id: "rural", kind: "rural", countries: COUNTRIES.filter((c) => RURAL_COUNTRY_IDS.includes(c.id)),
        sizeKm: WORLD_SIZE_KM, sepKm: 400, avoidKm: 25
    };

    const MODES = ["MOVE", "NO_MOVE", "NMPZ", "FLASH"];
    const TIMES = [0, 60, 180, 300];

    // Setări de joc. mult = multiplicator de distanță (distanța se înmulțește cu el înainte de scor),
    // flash = cât timp vezi locul în modul Flash (secunde), hp = viața din duel (0 = 5 runde pe puncte).
    const DEFAULT_SETTINGS = { pack: "world", time: 0, mode: "MOVE", mult: 1, flash: 0.1, hp: 0, dmgStart: 1, dmgStep: 0.3 };
    const LIMITS = { mult: [0.1, 10], flash: [0.1, 30], hp: [500, 100000], dmgStart: [0.1, 10], dmgStep: [0, 5] };
    const HP_MAX_ROUNDS = 40;

    const round2 = (n) => Math.round(Number(n) * 100) / 100;

    /** Completează setările lipsă (de exemplu din linkuri vechi) cu valorile implicite. */
    function normalizeSettings(s) {
        const o = { ...DEFAULT_SETTINGS, ...(s || {}) };
        o.time = Number(o.time);
        o.mult = round2(o.mult);
        o.flash = round2(o.flash);
        o.hp = Math.round(Number(o.hp));
        o.dmgStart = round2(o.dmgStart);
        o.dmgStep = round2(o.dmgStep);
        return o;
    }

    /**
     * Multiplicatorul de daune al unei runde în duelul cu viață, ca în GeoGuessr: crește în fiecare rundă.
     * Cu valorile implicite: runda 1 = 1.0, runda 2 = 1.3, runda 3 = 1.6, runda 4 = 1.9...
     */
    function damageMultiplier(settings, round) {
        const s = normalizeSettings(settings);
        return round2(s.dmgStart + s.dmgStep * (Math.max(1, round) - 1));
    }

    /** Numărul maxim de runde: 5, iar în duelul cu viață până cade cineva (cu o limită de siguranță). */
    function maxRounds(settings) {
        return settings && settings.hp > 0 ? HP_MAX_ROUNDS : MAX_ROUNDS;
    }

    // ---------- Generator pseudo-aleator cu seed (aceleași locații pentru toți cu același seed) ----------

    function xmur3(str) {
        let h = 1779033703 ^ str.length;
        for (let i = 0; i < str.length; i++) {
            h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
            h = (h << 13) | (h >>> 19);
        }
        return function () {
            h = Math.imul(h ^ (h >>> 16), 2246822507);
            h = Math.imul(h ^ (h >>> 13), 3266489909);
            return (h ^= h >>> 16) >>> 0;
        };
    }

    function mulberry32(a) {
        return function () {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function createRng(seed) {
        return mulberry32(xmur3(String(seed))());
    }

    // ---------- Alegerea punctelor de start ----------

    function rectWeight(rect) {
        const [s, w, n, e] = rect;
        const midLat = ((s + n) / 2) * (Math.PI / 180);
        const area = (n - s) * (e - w) * Math.max(Math.cos(midLat), 0.2);
        // Rădăcina pătrată: orașele (dreptunghiuri mici) nu dispar, dar nici nu domină.
        return Math.sqrt(area);
    }

    function pickWeighted(items, weightOf, rng) {
        let total = 0;
        const weights = items.map((item) => { const w = weightOf(item); total += w; return w; });
        let roll = rng() * total;
        for (let i = 0; i < items.length; i++) {
            roll -= weights[i];
            if (roll <= 0) return items[i];
        }
        return items[items.length - 1];
    }

    /**
     * Puncte candidate pentru o rundă: o țară (după pondere), un dreptunghi din ea și un punct la
     * întâmplare în dreptunghi. `attempt` schimbă șirul la reîncercări. `avoid` = țări văzute
     * recent (ponderea lor scade, ca să nu primești mereu aceleași locuri).
     */
    function candidatesForRound(pack, seed, roundIndex, attempt, count, avoid) {
        const rng = createRng([seed, pack.id, roundIndex, attempt || 0].join("|"));
        const avoided = new Set(avoid || []);
        if (pack.places) {
            const placeWeight = (p) => (avoided.has(p.c) && pack.places.length > 8 ? 0.2 : 1);
            const list = [];
            for (let i = 0; i < count; i++) {
                const place = pickWeighted(pack.places, placeWeight, rng);
                let lat = place.lat;
                let lng = place.lng;
                if (pack.jitterKm) {
                    const dist = pack.jitterKm * Math.sqrt(rng());
                    const angle = rng() * 2 * Math.PI;
                    lat += (dist * Math.cos(angle)) / 111.32;
                    lng += (dist * Math.sin(angle)) / (111.32 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
                }
                list.push({ lat, lng, country: place.c, place: place.id, radius: place.r || pack.radius });
            }
            return list;
        }
        const countryWeight = (c) => c.w * (avoided.has(c.id) && pack.countries.length > 3 ? 0.15 : 1);
        const out = [];
        for (let i = 0; i < count; i++) {
            const country = pickWeighted(pack.countries, countryWeight, rng);
            const rect = pickWeighted(country.rects, rectWeight, rng);
            const lat = rect[0] + rng() * (rect[2] - rect[0]);
            const lng = rect[1] + rng() * (rect[3] - rect[1]);
            out.push({ lat, lng, country: country.id, radius: country.r });
        }
        return out;
    }

    function inCountry(countryId, lat, lng) {
        const country = COUNTRY_BY_ID[countryId];
        if (!country) return false;
        return country.rects.some(([s, w, n, e]) => lat >= s && lat <= n && lng >= w && lng <= e);
    }

    function countryName(countryId, lang) {
        const c = COUNTRY_BY_ID[countryId];
        if (c) return lang === "en" ? c.en : c.ro;
        const extra = EXTRA_COUNTRIES[countryId];
        if (extra) return lang === "en" ? extra[0] : extra[1];
        return countryId;
    }

    function placeName(placeId, lang) {
        const p = PLACE_BY_ID[placeId];
        if (!p) return placeId;
        return lang === "en" ? p.en : p.ro;
    }

    /** Textul locului pentru ecranul de rezultat: "Taj Mahal, India" sau doar țara. */
    function locationLabel(loc, lang) {
        const country = countryName(loc.country, lang);
        return loc.place && PLACE_BY_ID[loc.place] ? placeName(loc.place, lang) + ", " + country : country;
    }

    // ---------- Distanță și scor ----------

    function haversineKm(a, b) {
        const rad = Math.PI / 180;
        const dLat = (b.lat - a.lat) * rad;
        const dLng = (b.lng - a.lng) * rad;
        const h =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
        return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }

    /** True dacă locația e la cel puțin minKm de toate celelalte (listă de {lat,lng}). */
    function farFromAll(loc, others, minKm) {
        return others.every((o) => haversineKm(loc, o) >= minKm);
    }

    function scoreFor(distKm, sizeKm, mult) {
        const d = distKm * (mult || 1);
        if (d < PERFECT_KM) return MAX_SCORE;
        return Math.min(MAX_SCORE, Math.max(0, Math.round(MAX_SCORE * Math.exp((-10 * d) / sizeKm))));
    }

    /** Cheia de traducere pentru rangul final (textul vine din i18n.js). */
    function ratingFor(total) {
        if (total > 24000) return "rating.god";
        if (total > 20000) return "rating.master";
        if (total > 15000) return "rating.explorer";
        if (total > 10000) return "rating.traveler";
        return "rating.lost";
    }

    /** Cheia de traducere pentru mesajul de după o rundă, în funcție de puncte. */
    function roundMessage(points) {
        if (points >= 4900) return "msg.perfect";
        if (points >= 4000) return "msg.excellent";
        if (points >= 2500) return "msg.great";
        if (points >= 1000) return "msg.ok";
        if (points > 0) return "msg.low";
        return "msg.zero";
    }

    function formatDistance(km, locale) {
        const loc = locale || "ro-RO";
        if (km < 1) return Math.round(km * 1000) + " m";
        if (km < 10) return km.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " km";
        return Math.round(km).toLocaleString(loc) + " km";
    }

    // ---------- Seed-uri și linkuri de provocare ----------

    function dailySeed(date) {
        return "daily-" + dailyKey(date);
    }

    function dailyKey(date) {
        return (date || new Date()).toISOString().slice(0, 10);
    }

    function randomSeed() {
        return Math.random().toString(36).slice(2, 8);
    }

    const SEED_RE = /^[A-Za-z0-9_-]{1,40}$/;

    function inRange(v, [min, max]) {
        return Number.isFinite(v) && v >= min && v <= max;
    }

    function validSettings(input) {
        if (!input) return false;
        const s = normalizeSettings(input);
        return Boolean(PACKS[s.pack]) && MODES.includes(s.mode) && TIMES.includes(s.time) &&
            inRange(s.mult, LIMITS.mult) && inRange(s.flash, LIMITS.flash) && inRange(s.dmgStart, LIMITS.dmgStart) && inRange(s.dmgStep, LIMITS.dmgStep) &&
            Number.isInteger(s.hp) && (s.hp === 0 || inRange(s.hp, LIMITS.hp));
    }

    /** Citește ?c=seed&p=pachet&m=mod&t=timp&x=multiplicator&f=flash. Returnează null dacă linkul nu e valid. */
    function parseChallenge(search) {
        const params = new URLSearchParams(search || "");
        const seed = params.get("c");
        if (!seed || !SEED_RE.test(seed)) return null;
        const settings = normalizeSettings({
            pack: params.get("p"), mode: params.get("m"), time: Number(params.get("t")),
            mult: params.has("x") ? Number(params.get("x")) : 1,
            flash: params.has("f") ? Number(params.get("f")) : DEFAULT_SETTINGS.flash,
            hp: 0
        });
        if (!validSettings(settings)) return null;
        return { seed, settings };
    }

    function buildChallengeUrl(base, seed, settingsIn) {
        const settings = normalizeSettings(settingsIn);
        const params = new URLSearchParams({ c: seed, p: settings.pack, m: settings.mode, t: String(settings.time) });
        if (settings.mult !== 1) params.set("x", String(settings.mult));
        if (settings.mode === "FLASH") params.set("f", String(settings.flash));
        return base + "?" + params.toString();
    }

    const api = {
        COUNTRIES, COUNTRY_BY_ID, CAPITALS, URBAN, WONDERS, PLACE_BY_ID, CITY_POINTS, EXTRA_COUNTRIES,
        PROTOCOL_VERSION, MAX_ROUNDS, MAX_SCORE, DEFAULT_SETTINGS, LIMITS, HP_MAX_ROUNDS, normalizeSettings, maxRounds, damageMultiplier, PACKS, REGION_PACK_IDS, SPECIAL_PACK_IDS, COUNTRY_PACK_IDS, MODES, TIMES,
        createRng, candidatesForRound, inCountry, countryName, placeName, locationLabel, haversineKm, farFromAll, scoreFor,
        ratingFor, roundMessage, formatDistance, dailySeed, dailyKey, randomSeed, validSettings,
        parseChallenge, buildChallengeUrl
    };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.WGCore = api;
})(typeof window !== "undefined" ? window : globalThis);
