const test = require("node:test");
const assert = require("node:assert");

const core = require("../js/core.js");

test("țările au câmpuri complete și dreptunghiuri valide", () => {
    const ids = new Set();
    for (const c of core.COUNTRIES) {
        assert.ok(!ids.has(c.id), "id duplicat: " + c.id);
        ids.add(c.id);
        assert.ok(c.ro && c.en && c.cont, "câmpuri lipsă la " + c.id);
        assert.ok(["EU", "NA", "SA", "AS", "OC", "AF"].includes(c.cont), "continent invalid la " + c.id);
        assert.ok(c.w > 0 && c.size > 0 && c.r >= 1000, "numere invalide la " + c.id);
        assert.ok(c.rects.length > 0, "fără dreptunghiuri: " + c.id);
        for (const [s, w, n, e] of c.rects) {
            assert.ok(s < n && w < e, c.id + ": dreptunghi inversat " + [s, w, n, e]);
            assert.ok(s >= -60 && n <= 72 && w >= -180 && e <= 180, c.id + ": coordonate în afara limitelor " + [s, w, n, e]);
            assert.ok(n - s <= 12 && e - w <= 18, c.id + ": dreptunghi suspect de mare " + [s, w, n, e]);
        }
    }
    assert.ok(core.COUNTRIES.length >= 60);
});

test("fiecare țară din meniu are pachet, inclusiv Japonia și Israel", () => {
    assert.ok(core.COUNTRY_PACK_IDS.length >= 10 && core.COUNTRY_PACK_IDS.length <= 25);
    for (const id of core.COUNTRY_PACK_IDS) {
        assert.ok(core.PACKS[id], "lipsește pachetul " + id);
        assert.strictEqual(core.PACKS[id].countries.length, 1);
    }
    assert.ok(core.PACKS.jp && core.PACKS.il && core.PACKS.ro);
    for (const id of core.REGION_PACK_IDS) assert.ok(core.PACKS[id].countries.length >= 5, id);
});

test("pachetele regionale conțin țările potrivite", () => {
    assert.ok(core.PACKS.europa.countries.every((c) => c.cont === "EU"));
    assert.ok(core.PACKS.americi.countries.every((c) => c.cont === "NA" || c.cont === "SA"));
    assert.ok(core.PACKS.asia.countries.every((c) => c.cont === "AS" || c.cont === "OC"));
    assert.ok(core.PACKS.world.countries.length === core.COUNTRIES.length);
});

test("același seed dă aceleași puncte, seed/rundă/încercare diferită dă altele", () => {
    const p = core.PACKS.world;
    const a = core.candidatesForRound(p, "abc", 0, 0, 20);
    assert.deepStrictEqual(a, core.candidatesForRound(p, "abc", 0, 0, 20));
    assert.notDeepStrictEqual(a, core.candidatesForRound(p, "xyz", 0, 0, 20));
    assert.notDeepStrictEqual(a, core.candidatesForRound(p, "abc", 1, 0, 20));
    assert.notDeepStrictEqual(a, core.candidatesForRound(p, "abc", 0, 1, 20));
});

test("punctele candidate cad mereu în țara lor", () => {
    for (const id of ["world", "europa", "americi", "asia", "jp", "il", "us"]) {
        for (let r = 0; r < 5; r++) {
            for (const c of core.candidatesForRound(core.PACKS[id], "t" + r, r, 0, 60)) {
                assert.ok(core.inCountry(c.country, c.lat, c.lng), id + ": " + JSON.stringify(c));
                assert.ok(core.PACKS[id].countries.some((x) => x.id === c.country));
            }
        }
    }
});

test("pachetul unei țări dă doar puncte din țara respectivă", () => {
    for (const c of core.candidatesForRound(core.PACKS.jp, "x", 2, 0, 80)) assert.strictEqual(c.country, "jp");
    for (const c of core.candidatesForRound(core.PACKS.il, "x", 2, 0, 80)) assert.strictEqual(c.country, "il");
});

test("pachetul Lume e variat: multe țări, nicio țară nu domină", () => {
    const counts = {};
    let total = 0;
    for (let r = 0; r < 40; r++) {
        for (const c of core.candidatesForRound(core.PACKS.world, "var" + r, r % 5, 0, 50)) {
            counts[c.country] = (counts[c.country] || 0) + 1;
            total++;
        }
    }
    assert.ok(Object.keys(counts).length >= 55, "doar " + Object.keys(counts).length + " țări");
    const max = Math.max(...Object.values(counts));
    assert.ok(max / total < 0.1, "o țară are " + Math.round((max / total) * 100) + "% din puncte");
});

test("țările văzute recent apar mult mai rar", () => {
    const share = (avoid) => {
        let hit = 0;
        for (let r = 0; r < 20; r++) {
            for (const c of core.candidatesForRound(core.PACKS.europa, "av" + r, 0, 0, 50, avoid)) if (c.country === "fr") hit++;
        }
        return hit;
    };
    assert.ok(share(["fr"]) < share([]) / 2);
});

test("farFromAll respectă distanța minimă", () => {
    const paris = { lat: 48.85, lng: 2.35 };
    assert.ok(core.farFromAll({ lat: 51.5, lng: -0.12 }, [paris], 300));
    assert.ok(!core.farFromAll({ lat: 48.9, lng: 2.4 }, [paris], 300));
    assert.ok(core.farFromAll(paris, [], 300));
});

test("inCountry și numele țărilor", () => {
    assert.ok(core.inCountry("jp", 35.68, 139.7));
    assert.ok(!core.inCountry("jp", 48.85, 2.35));
    assert.ok(!core.inCountry("nu-exista", 0, 0));
    assert.strictEqual(core.countryName("gb", "en"), "United Kingdom");
    assert.strictEqual(core.countryName("gb", "ro"), "Marea Britanie");
});

test("haversine: Paris–Londra ≈ 344 km, aceeași poziție = 0", () => {
    const paris = { lat: 48.8566, lng: 2.3522 };
    const london = { lat: 51.5074, lng: -0.1278 };
    assert.ok(Math.abs(core.haversineKm(paris, london) - 344) < 5);
    assert.strictEqual(core.haversineKm(paris, paris), 0);
});

test("scorul: maxim aproape de țintă, scade cu distanța, nu depășește 5000", () => {
    const size = core.PACKS.world.sizeKm;
    assert.strictEqual(core.scoreFor(0, size), 5000);
    assert.strictEqual(core.scoreFor(0.01, size), 5000);
    assert.ok(core.scoreFor(100, size) < 5000);
    assert.ok(core.scoreFor(100, size) > core.scoreFor(1000, size));
    assert.ok(core.scoreFor(20000, size) >= 0);
});

test("scorul depinde de mărimea hărții", () => {
    assert.ok(core.scoreFor(50, core.PACKS.ro.sizeKm) < core.scoreFor(50, core.PACKS.world.sizeKm));
    assert.ok(core.scoreFor(30, core.PACKS.il.sizeKm) < core.scoreFor(30, core.PACKS.us.sizeKm));
});

test("ratingFor respectă pragurile", () => {
    assert.strictEqual(core.ratingFor(25000), "rating.god");
    assert.strictEqual(core.ratingFor(21000), "rating.master");
    assert.strictEqual(core.ratingFor(16000), "rating.explorer");
    assert.strictEqual(core.ratingFor(11000), "rating.traveler");
    assert.strictEqual(core.ratingFor(0), "rating.lost");
});

test("roundMessage respectă pragurile", () => {
    assert.strictEqual(core.roundMessage(5000), "msg.perfect");
    assert.strictEqual(core.roundMessage(4200), "msg.excellent");
    assert.strictEqual(core.roundMessage(3000), "msg.great");
    assert.strictEqual(core.roundMessage(1500), "msg.ok");
    assert.strictEqual(core.roundMessage(10), "msg.low");
    assert.strictEqual(core.roundMessage(0), "msg.zero");
});

test("formatDistance", () => {
    assert.strictEqual(core.formatDistance(0.25), "250 m");
    assert.strictEqual(core.formatDistance(3.456), "3,5 km");
    assert.strictEqual(core.formatDistance(3.456, "en-US"), "3.5 km");
    assert.match(core.formatDistance(1234), /km$/);
    assert.strictEqual(core.formatDistance(1234, "en-US"), "1,234 km");
});

test("seed zilnic: format și stabilitate în aceeași zi", () => {
    const d = new Date("2026-11-25T10:00:00Z");
    assert.strictEqual(core.dailySeed(d), "daily-2026-11-25");
    assert.strictEqual(core.dailySeed(new Date("2026-11-25T23:59:00Z")), "daily-2026-11-25");
});

test("link de provocare: construire și citire (inclusiv pachete de țări)", () => {
    for (const pack of ["europa", "jp", "il"]) {
        const settings = { pack, mode: "NMPZ", time: 60 };
        const url = core.buildChallengeUrl("https://exemplu.ro/", "ab12", settings);
        assert.deepStrictEqual(core.parseChallenge(url.slice(url.indexOf("?"))), { seed: "ab12", settings });
    }
});

test("link de provocare invalid este respins", () => {
    assert.strictEqual(core.parseChallenge(""), null);
    assert.strictEqual(core.parseChallenge("?c=ab&p=nuexista&m=MOVE&t=0"), null);
    assert.strictEqual(core.parseChallenge("?c=ab&p=world&m=ALTCEVA&t=0"), null);
    assert.strictEqual(core.parseChallenge("?c=ab&p=world&m=MOVE&t=7"), null);
    assert.strictEqual(core.parseChallenge("?c=<script>&p=world&m=MOVE&t=0"), null);
});

test("validSettings", () => {
    assert.ok(core.validSettings({ pack: "jp", mode: "MOVE", time: 0 }));
    assert.ok(!core.validSettings({ pack: "zz", mode: "MOVE", time: 0 }));
    assert.ok(!core.validSettings(null));
});
