/*
 * Logica pură a jocului (fără DOM și fără Google Maps), ca să poată fi testată în Node
 * și folosită și de serverul de multiplayer. Rulează testele cu: node --test
 */
(function (root) {
    "use strict";

    const COUNTRIES = typeof WG_COUNTRIES !== "undefined" ? WG_COUNTRIES : require("./regions.js");
    const COUNTRY_BY_ID = Object.fromEntries(COUNTRIES.map((c) => [c.id, c]));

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

    const MODES = ["MOVE", "NO_MOVE", "NMPZ"];
    const TIMES = [0, 60, 180, 300];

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
        if (!c) return countryId;
        return lang === "en" ? c.en : c.ro;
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

    function scoreFor(distKm, sizeKm) {
        if (distKm < PERFECT_KM) return MAX_SCORE;
        return Math.min(MAX_SCORE, Math.max(0, Math.round(MAX_SCORE * Math.exp((-10 * distKm) / sizeKm))));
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

    function validSettings(s) {
        return Boolean(s) && Boolean(PACKS[s.pack]) && MODES.includes(s.mode) && TIMES.includes(s.time);
    }

    /** Citește ?c=seed&p=pachet&m=mod&t=timp. Returnează null dacă linkul nu e valid. */
    function parseChallenge(search) {
        const params = new URLSearchParams(search || "");
        const seed = params.get("c");
        if (!seed || !SEED_RE.test(seed)) return null;
        const settings = { pack: params.get("p"), mode: params.get("m"), time: Number(params.get("t")) };
        if (!validSettings(settings)) return null;
        return { seed, settings };
    }

    function buildChallengeUrl(base, seed, settings) {
        const params = new URLSearchParams({ c: seed, p: settings.pack, m: settings.mode, t: String(settings.time) });
        return base + "?" + params.toString();
    }

    const api = {
        COUNTRIES, COUNTRY_BY_ID, MAX_ROUNDS, MAX_SCORE, PACKS, REGION_PACK_IDS, COUNTRY_PACK_IDS, MODES, TIMES,
        createRng, candidatesForRound, inCountry, countryName, haversineKm, farFromAll, scoreFor,
        ratingFor, roundMessage, formatDistance, dailySeed, dailyKey, randomSeed, validSettings,
        parseChallenge, buildChallengeUrl
    };

    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.WGCore = api;
})(typeof window !== "undefined" ? window : globalThis);
