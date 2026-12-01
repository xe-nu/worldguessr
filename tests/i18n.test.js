const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const i18n = require("../js/i18n.js");
const core = require("../js/core.js");

const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort().join(",");

test("română și engleza au exact aceleași chei", () => {
    const ro = Object.keys(i18n.STRINGS.ro).sort();
    const en = Object.keys(i18n.STRINGS.en).sort();
    assert.deepStrictEqual(en, ro);
});

test("niciun text tradus nu e gol", () => {
    for (const lang of i18n.LANGUAGES) {
        for (const [key, value] of Object.entries(i18n.STRINGS[lang])) {
            assert.ok(value.trim().length > 0, lang + ":" + key + " e gol");
        }
    }
});

test("textele au aceiași parametri {nume} în ambele limbi", () => {
    for (const key of Object.keys(i18n.STRINGS.ro)) {
        assert.strictEqual(
            placeholders(i18n.STRINGS.en[key]),
            placeholders(i18n.STRINGS.ro[key]),
            "parametri diferiți la " + key
        );
    }
});

test("t() înlocuiește parametrii și cade pe cheie dacă lipsește textul", () => {
    i18n.setLanguage("en");
    assert.strictEqual(i18n.t("grace.text", { name: "Ana", s: 12 }), "Ana guessed! 12s left");
    assert.strictEqual(i18n.t("cheie.inexistenta"), "cheie.inexistenta");
    i18n.setLanguage("ro");
    assert.strictEqual(i18n.t("grace.text", { name: "Ana", s: 12 }), "Ana a ghicit! Mai ai 12 s");
});

test("limba necunoscută cade pe engleză", () => {
    assert.strictEqual(i18n.setLanguage("fr"), "en");
    i18n.setLanguage("ro");
});

test("detectLanguage: salvată, apoi limba browserului", () => {
    assert.strictEqual(i18n.detectLanguage("ro", ["en-US"]), "ro");
    assert.strictEqual(i18n.detectLanguage("en", ["ro-RO"]), "en");
    assert.strictEqual(i18n.detectLanguage(null, ["ro-RO", "en"]), "ro");
    assert.strictEqual(i18n.detectLanguage(null, ["en-GB"]), "en");
    assert.strictEqual(i18n.detectLanguage("xx", ["de-DE"]), "en");
    assert.strictEqual(i18n.detectLanguage(undefined, []), "en");
});

test("cheile folosite de core.js există în dicționare", () => {
    for (const total of [0, 11000, 16000, 21000, 25000]) {
        assert.ok(i18n.STRINGS.ro[core.ratingFor(total)], core.ratingFor(total));
    }
    for (const points of [0, 10, 1500, 3000, 4200, 5000]) {
        assert.ok(i18n.STRINGS.ro[core.roundMessage(points)], core.roundMessage(points));
    }
    for (const id of [...core.REGION_PACK_IDS, ...core.SPECIAL_PACK_IDS]) assert.ok(i18n.STRINGS.ro["pack." + id], "pack." + id);
    for (const mode of core.MODES) {
        assert.ok(i18n.STRINGS.ro["mode." + mode] && i18n.STRINGS.ro["modedesc." + mode], mode);
    }
});

test("fiecare cheie data-i18n din index.html există în dicționar", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    const keys = new Set();
    for (const m of html.matchAll(/data-i18n(?:-html|-aria|-title|-placeholder)?="([^"]+)"/g)) keys.add(m[1]);
    assert.ok(keys.size > 40);
    for (const key of keys) assert.ok(i18n.STRINGS.ro[key], "lipsește cheia " + key);
});

test("fiecare țară are nume în română și engleză", () => {
    for (const c of core.COUNTRIES) {
        assert.ok(c.ro && c.en, c.id);
        assert.notStrictEqual(core.countryName(c.id, "en"), c.id);
    }
});
