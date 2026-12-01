const test = require("node:test");
const assert = require("node:assert");

const { Rooms } = require("../server/rooms.js");
const core = require("../js/core.js");

// Ceas fals: timerele rulează doar când îl avansăm noi.
function fakeClock() {
    let now = 1000;
    let nextId = 1;
    const timers = new Map();
    return {
        now: () => now,
        set(fn, ms) { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
        clear(id) { timers.delete(id); },
        advance(ms) {
            const end = now + ms;
            for (;;) {
                const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                timers.delete(due[0]);
                now = Math.max(now, due[1].at);
                due[1].fn();
            }
            now = end;
        }
    };
}

function setup(cfg) {
    const clock = fakeClock();
    const rooms = new Rooms({ clock, cfg });
    const mk = (id) => {
        const conn = { inbox: [], send(m) { this.inbox.push(m); }, playerId: null, roomCode: null };
        conn.id = id;
        conn.last = (t) => [...conn.inbox].reverse().find((m) => m.t === t);
        conn.all = (t) => conn.inbox.filter((m) => m.t === t);
        return conn;
    };
    return { clock, rooms, mk };
}

const SETTINGS = { pack: "world", mode: "MOVE", time: 0 };
const A = "player-aaaa-0001";
const B = "player-bbbb-0002";
const LOC = (lat, lng) => ({ pano: "PANO_" + Math.round(lat), lat, lng, country: "fr" });

function lobby(ctx) {
    const a = ctx.mk(A);
    const b = ctx.mk(B);
    ctx.rooms.handle(a, { t: "create", id: A, name: "Andrei", settings: SETTINGS });
    const code = a.last("room").code;
    ctx.rooms.handle(b, { t: "join", id: B, name: "Ana", code });
    return { a, b, code };
}

test("creare cameră și intrare cu cod (indiferent de litere mari/mici)", () => {
    const ctx = setup();
    const a = ctx.mk(A);
    ctx.rooms.handle(a, { t: "create", id: A, name: "Andrei", settings: SETTINGS });
    const room = a.last("room");
    assert.match(room.code, /^[A-Z2-9]{5}$/);
    assert.strictEqual(room.hostId, A);
    assert.strictEqual(room.players.length, 1);

    const b = ctx.mk(B);
    ctx.rooms.handle(b, { t: "join", id: B, name: "Ana", code: room.code.toLowerCase() });
    assert.strictEqual(a.last("room").players.length, 2);
    assert.strictEqual(b.last("room").players[1].name, "Ana");
});

test("cod inexistent, id invalid și setări invalide dau erori", () => {
    const ctx = setup();
    const b = ctx.mk(B);
    ctx.rooms.handle(b, { t: "join", id: B, name: "Ana", code: "ZZZZZ" });
    assert.strictEqual(b.last("error").code, "no_room");
    ctx.rooms.handle(b, { t: "create", id: "x", name: "Ana", settings: SETTINGS });
    assert.strictEqual(b.last("error").code, "bad_id");
    ctx.rooms.handle(b, { t: "create", id: B, name: "Ana", settings: { pack: "nu", mode: "MOVE", time: 0 } });
    assert.strictEqual(b.last("error").code, "bad_settings");
});

test("doar gazda pornește jocul și doar cu doi jucători", () => {
    const ctx = setup();
    const a = ctx.mk(A);
    ctx.rooms.handle(a, { t: "create", id: A, name: "Andrei", settings: SETTINGS });
    ctx.rooms.handle(a, { t: "start" });
    assert.strictEqual(a.last("error").code, "need_players");

    const b = ctx.mk(B);
    ctx.rooms.handle(b, { t: "join", id: B, name: "Ana", code: a.last("room").code });
    ctx.rooms.handle(b, { t: "start" });
    assert.strictEqual(a.all("game").length, 0);
    ctx.rooms.handle(a, { t: "start" });
    assert.strictEqual(a.all("game").length, 1);
    assert.strictEqual(b.last("round").n, 1);
});

test("gazda poate schimba setările în lobby, ceilalți nu", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(b, { t: "settings", settings: { pack: "jp", mode: "NMPZ", time: 60 } });
    assert.strictEqual(a.last("room").settings.pack, "world");
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "jp", mode: "NMPZ", time: 60 } });
    assert.deepStrictEqual(b.last("room").settings, core.normalizeSettings({ pack: "jp", mode: "NMPZ", time: 60 }));
});

test("joc complet: aceeași locație pentru toți, scoruri calculate pe server, câștigător", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });

    for (let n = 1; n <= core.MAX_ROUNDS; n++) {
        const loc = LOC(40 + n, 10 + n);
        // Ambii propun locația; prima câștigă.
        ctx.rooms.handle(b, { t: "loc", n, loc });
        ctx.rooms.handle(a, { t: "loc", n, loc: LOC(-10, -10) });
        assert.deepStrictEqual(a.last("loc").loc, b.last("loc").loc);
        assert.strictEqual(a.last("loc").loc.lat, 40 + n);

        ctx.rooms.handle(a, { t: "ready", n });
        assert.strictEqual(a.all("go").filter((m) => m.n === n).length, 0);
        ctx.rooms.handle(b, { t: "ready", n });
        assert.strictEqual(a.last("go").n, n);

        // A ghicește exact, B departe.
        ctx.rooms.handle(a, { t: "guess", n, lat: loc.lat, lng: loc.lng });
        assert.strictEqual(b.last("guessed").id, A);
        ctx.rooms.handle(b, { t: "guess", n, lat: -30, lng: 150 });

        const res = a.last("result");
        assert.strictEqual(res.n, n);
        const ra = res.results.find((r) => r.id === A);
        const rb = res.results.find((r) => r.id === B);
        assert.strictEqual(ra.points, 5000);
        assert.ok(rb.points < 100);
        assert.strictEqual(res.totals[A], 5000 * n);

        ctx.rooms.handle(a, { t: "next" });
        ctx.rooms.handle(b, { t: "next" });
    }
    const fin = b.last("final");
    assert.strictEqual(fin.winnerId, A);
    assert.strictEqual(fin.players[0].id, A);
    assert.strictEqual(fin.players[0].total, 25000);
    assert.strictEqual(fin.rounds.length, core.MAX_ROUNDS);
});

test("după primul ghici, ceilalți au un timp limitat; fără ghicire = 0 puncte", () => {
    const ctx = setup({ graceMs: 5000 });
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });

    ctx.rooms.handle(a, { t: "guess", n: 1, lat: 48, lng: 2 });
    assert.strictEqual(b.last("grace").ms, 5000);
    ctx.clock.advance(4000);
    assert.strictEqual(b.all("result").length, 0);
    ctx.clock.advance(2000);
    const res = b.last("result");
    assert.ok(res);
    assert.strictEqual(res.results.find((r) => r.id === B).none, true);
    assert.strictEqual(res.results.find((r) => r.id === B).points, 0);
});

test("cu limită de timp, runda se încheie singură", () => {
    const ctx = setup({ roundSlackMs: 1000 });
    const a = ctx.mk(A);
    const b = ctx.mk(B);
    ctx.rooms.handle(a, { t: "create", id: A, name: "A", settings: { pack: "world", mode: "MOVE", time: 60 } });
    ctx.rooms.handle(b, { t: "join", id: B, name: "B", code: a.last("room").code });
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });
    assert.strictEqual(a.last("go").durationMs, 60000);
    ctx.clock.advance(59000);
    assert.strictEqual(a.all("result").length, 0);
    ctx.clock.advance(3000);
    assert.strictEqual(a.all("result").length, 1);
});

test("dacă panorama nu se încarcă la unul, jocul pornește după timeout", () => {
    const ctx = setup({ loadTimeoutMs: 8000 });
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.clock.advance(9000);
    assert.strictEqual(b.last("go").n, 1);
});

test("locații prefetch pentru runda următoare sunt păstrate", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "loc", n: 2, loc: LOC(35, 139) });
    assert.strictEqual(b.all("loc").length, 1); // runda 2 nu e anunțată încă
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });
    ctx.rooms.handle(a, { t: "guess", n: 1, lat: 1, lng: 1 });
    ctx.rooms.handle(b, { t: "guess", n: 1, lat: 1, lng: 1 });
    ctx.rooms.handle(a, { t: "next" });
    ctx.rooms.handle(b, { t: "next" });
    assert.strictEqual(b.last("loc").n, 2);
    assert.strictEqual(b.last("loc").loc.lat, 35);
});

test("intrări invalide sunt ignorate", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: { pano: "<script>", lat: 1, lng: 1 } });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: { pano: "ok", lat: 999, lng: 1 } });
    ctx.rooms.handle(a, { t: "loc", n: 9, loc: LOC(1, 1) });
    assert.strictEqual(b.all("loc").length, 0);
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });
    ctx.rooms.handle(a, { t: "guess", n: 2, lat: 1, lng: 1 }); // altă rundă
    ctx.rooms.handle(a, { t: "guess", n: 1, lat: "x", lng: 1 }); // numere false => fără ghicire
    assert.strictEqual(b.all("guessed").length, 1);
    ctx.rooms.handle(a, { t: "guess", n: 1, lat: 5, lng: 5 }); // a doua ghicire e ignorată
    ctx.rooms.handle(b, { t: "guess", n: 1, lat: 48, lng: 2 });
    const res = a.last("result");
    assert.strictEqual(res.results.find((r) => r.id === A).none, true);
});

test("reconectare în mijlocul rundei: primește locația, timpul rămas și starea ghicirilor", () => {
    const ctx = setup();
    const { a, b, code } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "guess", n: 1, lat: 1, lng: 1 });

    ctx.rooms.disconnect(a);
    assert.strictEqual(b.last("room").players.find((p) => p.id === A).connected, false);

    const a2 = ctx.mk(A);
    ctx.rooms.handle(a2, { t: "join", id: A, name: "Andrei", code });
    assert.strictEqual(a2.last("round").n, 1);
    assert.strictEqual(a2.last("loc").loc.lat, 48);
    assert.ok(a2.last("go").resumed);
    assert.strictEqual(a2.last("guessed").id, B);
    assert.strictEqual(a2.all("game").length, 1);
});

test("dacă adversarul cade, jucătorul rămas poate încheia runda", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: LOC(48, 2) });
    ctx.rooms.handle(a, { t: "ready", n: 1 });
    ctx.rooms.handle(b, { t: "ready", n: 1 });
    ctx.rooms.handle(a, { t: "guess", n: 1, lat: 1, lng: 1 });
    ctx.rooms.disconnect(b);
    assert.strictEqual(a.all("result").length, 0); // îl mai așteptăm puțin
    ctx.clock.advance(21000);
    assert.strictEqual(a.all("result").length, 1);
});

test("cine părăsește jocul: ceilalți primesc anunț și gazda se mută", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "leave" });
    assert.ok(b.last("left"));
    assert.ok(b.last("abandoned"));
    assert.strictEqual(b.last("room").hostId, B);
    assert.strictEqual(b.last("room").phase, "lobby");
});

test("revanșă: pornește un joc nou când toți o cer", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    for (let n = 1; n <= core.MAX_ROUNDS; n++) {
        ctx.rooms.handle(a, { t: "loc", n, loc: LOC(10 + n, 10) });
        ctx.rooms.handle(a, { t: "ready", n });
        ctx.rooms.handle(b, { t: "ready", n });
        ctx.rooms.handle(a, { t: "guess", n, lat: 0, lng: 0 });
        ctx.rooms.handle(b, { t: "guess", n, lat: 0, lng: 0 });
        ctx.rooms.handle(a, { t: "next" });
        ctx.rooms.handle(b, { t: "next" });
    }
    assert.ok(a.last("final"));
    assert.strictEqual(a.last("final").winnerId, null); // egalitate
    const gamesBefore = a.all("game").length;
    ctx.rooms.handle(a, { t: "rematch" });
    assert.strictEqual(a.all("game").length, gamesBefore);
    ctx.rooms.handle(b, { t: "rematch" });
    assert.strictEqual(a.all("game").length, gamesBefore + 1);
    assert.strictEqual(a.last("round").n, 1);
});

test("camerele abandonate sunt șterse", () => {
    const ctx = setup({ emptyTtlMs: 1000 });
    const { a, b } = lobby(ctx);
    ctx.rooms.disconnect(a);
    ctx.rooms.disconnect(b);
    ctx.clock.advance(2000);
    ctx.rooms.sweep();
    assert.strictEqual(ctx.rooms.rooms.size, 0);
});

const HP_SETTINGS = { pack: "world", mode: "MOVE", time: 0, hp: 6000, mult: 1, flash: 0.1 };

function playRound(ctx, a, b, n, guessA, guessB, loc) {
    ctx.rooms.handle(a, { t: "loc", n, loc: loc || LOC(40, 10) });
    ctx.rooms.handle(a, { t: "ready", n });
    ctx.rooms.handle(b, { t: "ready", n });
    ctx.rooms.handle(a, { t: "guess", n, lat: guessA.lat, lng: guessA.lng });
    ctx.rooms.handle(b, { t: "guess", n, lat: guessB.lat, lng: guessB.lng });
}

test("duel cu viață: pierzi diferența de scor, jocul continuă peste 5 runde până cade cineva", () => {
    const ctx = setup();
    const a = ctx.mk(A);
    const b = ctx.mk(B);
    ctx.rooms.handle(a, { t: "create", id: A, name: "Andrei", settings: HP_SETTINGS });
    ctx.rooms.handle(b, { t: "join", id: B, name: "Ana", code: a.last("room").code });
    ctx.rooms.handle(a, { t: "start" });
    assert.strictEqual(a.last("room").players.find((p) => p.id === A).hp, 6000);

    let round = 0;
    let hpB = 6000;
    for (; round < 10; round++) {
        const n = round + 1;
        playRound(ctx, a, b, n, { lat: 40, lng: 10 }, { lat: -30, lng: 150 });
        const res = a.last("result");
        const ra = res.results.find((r) => r.id === A);
        const rb = res.results.find((r) => r.id === B);
        assert.strictEqual(ra.damage, 0);
        const mult = core.damageMultiplier(core.normalizeSettings(HP_SETTINGS), n);
        assert.strictEqual(res.dmgMult, mult);
        assert.strictEqual(rb.rawDamage, ra.points - rb.points);
        assert.strictEqual(rb.damage, Math.round((ra.points - rb.points) * mult));
        hpB = Math.max(0, hpB - rb.damage);
        assert.strictEqual(res.hp[B], hpB);
        if (res.last) break;
        ctx.rooms.handle(a, { t: "next" });
        ctx.rooms.handle(b, { t: "next" });
    }
    assert.ok(round >= 1 && round < 9, "a durat " + (round + 1) + " runde");
    assert.ok(round + 1 > 0);
    ctx.rooms.handle(a, { t: "next" });
    ctx.rooms.handle(b, { t: "next" });
    const fin = a.last("final");
    assert.strictEqual(fin.hpMode, true);
    assert.strictEqual(fin.winnerId, A);
    assert.strictEqual(fin.players.find((p) => p.id === B).hp, 0);
});

test("duel cu viață: egalitate la punctaj = nicio pierdere de viață", () => {
    const ctx = setup();
    const a = ctx.mk(A);
    const b = ctx.mk(B);
    ctx.rooms.handle(a, { t: "create", id: A, name: "A", settings: HP_SETTINGS });
    ctx.rooms.handle(b, { t: "join", id: B, name: "B", code: a.last("room").code });
    ctx.rooms.handle(a, { t: "start" });
    playRound(ctx, a, b, 1, { lat: 41, lng: 11 }, { lat: 41, lng: 11 });
    const res = a.last("result");
    assert.strictEqual(res.hp[A], 6000);
    assert.strictEqual(res.hp[B], 6000);
});

test("multiplicatorul de distanță se aplică scorului calculat de server", () => {
    const run = (mult) => {
        const ctx = setup();
        const a = ctx.mk(A);
        const b = ctx.mk(B);
        ctx.rooms.handle(a, { t: "create", id: A, name: "A", settings: { pack: "world", mode: "MOVE", time: 0, mult } });
        ctx.rooms.handle(b, { t: "join", id: B, name: "B", code: a.last("room").code });
        ctx.rooms.handle(a, { t: "start" });
        playRound(ctx, a, b, 1, { lat: 45, lng: 10 }, { lat: 45, lng: 10 });
        return a.last("result").results[0].points;
    };
    assert.ok(run(3) < run(1));
    assert.ok(run(0.2) > run(1));
});

test("setările noi sunt validate și păstrate (flash, multiplicator, viață)", () => {
    const ctx = setup();
    const { a } = lobby(ctx);
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "wonders", mode: "FLASH", time: 0, mult: 2, flash: 0.5, hp: 4000 } });
    assert.deepStrictEqual(a.last("room").settings, core.normalizeSettings({ pack: "wonders", mode: "FLASH", time: 0, mult: 2, flash: 0.5, hp: 4000 }));
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "world", mode: "MOVE", time: 0, mult: 99 } });
    assert.strictEqual(a.last("error").code, "bad_settings");
    assert.strictEqual(a.last("room").settings.pack, "wonders");
});

test("locații cu loc tematic păstrează id-ul locului", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    ctx.rooms.handle(a, { t: "loc", n: 1, loc: { pano: "TAJ1", lat: 27.17, lng: 78.04, country: "in", place: "tajmahal" } });
    assert.strictEqual(b.last("loc").loc.place, "tajmahal");
    assert.strictEqual(b.last("loc").loc.country, "in");
});

test("schimbarea setărilor pe ecranul final anulează cererile de revanșă", () => {
    const ctx = setup();
    const { a, b } = lobby(ctx);
    ctx.rooms.handle(a, { t: "start" });
    for (let n = 1; n <= core.MAX_ROUNDS; n++) {
        playRound(ctx, a, b, n, { lat: 0, lng: 0 }, { lat: 0, lng: 0 }, LOC(10 + n, 10));
        ctx.rooms.handle(a, { t: "next" });
        ctx.rooms.handle(b, { t: "next" });
    }
    ctx.rooms.handle(b, { t: "rematch" });
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "jp", mode: "MOVE", time: 0 } });
    assert.ok(a.last("rematchReset") && b.last("rematchReset"));
    const games = a.all("game").length;
    ctx.rooms.handle(a, { t: "rematch" });
    assert.strictEqual(a.all("game").length, games); // b trebuie să ceară din nou
    ctx.rooms.handle(b, { t: "rematch" });
    assert.strictEqual(a.all("game").length, games + 1);
    assert.strictEqual(a.last("game").settings.pack, "jp");
});

test("daunele cresc în fiecare rundă: 1.0, 1.3, 1.6, 1.9", () => {
    const s = core.normalizeSettings({ hp: 6000 });
    assert.deepStrictEqual([1, 2, 3, 4].map((r) => core.damageMultiplier(s, r)), [1, 1.3, 1.6, 1.9]);
    const custom = core.normalizeSettings({ hp: 6000, dmgStart: 2, dmgStep: 0.5 });
    assert.deepStrictEqual([1, 2, 3].map((r) => core.damageMultiplier(custom, r)), [2, 2.5, 3]);
    assert.strictEqual(core.damageMultiplier(core.normalizeSettings({ dmgStep: 0 }), 9), 1);
});

test("runda anunță multiplicatorul de daune curent", () => {
    const ctx = setup();
    const a = ctx.mk(A);
    const b = ctx.mk(B);
    ctx.rooms.handle(a, { t: "create", id: A, name: "A", settings: { ...HP_SETTINGS, hp: 20000, dmgStart: 1, dmgStep: 0.3 } });
    ctx.rooms.handle(b, { t: "join", id: B, name: "B", code: a.last("room").code });
    ctx.rooms.handle(a, { t: "start" });
    assert.strictEqual(a.last("round").dmgMult, 1);
    playRound(ctx, a, b, 1, { lat: 40, lng: 10 }, { lat: 41, lng: 11 });
    ctx.rooms.handle(a, { t: "next" });
    ctx.rooms.handle(b, { t: "next" });
    assert.strictEqual(b.last("round").dmgMult, 1.3);
});

test("setările de daune sunt validate", () => {
    const ctx = setup();
    const { a } = lobby(ctx);
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "world", mode: "MOVE", time: 0, hp: 6000, dmgStart: 1.5, dmgStep: 0.2 } });
    assert.strictEqual(a.last("room").settings.dmgStart, 1.5);
    assert.strictEqual(a.last("room").settings.dmgStep, 0.2);
    ctx.rooms.handle(a, { t: "settings", settings: { pack: "world", mode: "MOVE", time: 0, dmgStep: 9 } });
    assert.strictEqual(a.last("error").code, "bad_settings");
});
