/*
 * Logica camerelor de multiplayer. Nu știe nimic despre rețea: primește mesaje JSON prin
 * handle(conn, msg) și răspunde prin conn.send(obj). Astfel poate fi testată fără socket-uri.
 *
 * Serverul decide singur scorurile și trecerea de la o fază la alta. Clienții doar:
 *   - propun locația rundei (prima propunere primită câștigă, ca toți să vadă același loc),
 *   - spun când au încărcat panorama (ready), ghicesc (guess) și cer runda următoare (next).
 */
"use strict";

const Core = require("../js/core.js");

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const MAX_PLAYERS = 4;
const MAX_ROOMS = 300;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const PANO_RE = /^[A-Za-z0-9_\-]{1,120}$/;
const PLACE_RE = /^[a-z0-9]{1,40}$/;
const COUNTRY_RE = /^[a-z]{2}$/;

const DEFAULTS = {
    graceMs: 30000,       // cât timp mai au ceilalți după ce primul jucător a ghicit
    loadTimeoutMs: 25000, // cât așteptăm panorama încărcată la toți
    nextTimeoutMs: 60000, // cât așteptăm după rezultat înainte să trecem la runda următoare
    roundSlackMs: 4000,   // toleranță peste limita de timp a rundei
    reconnectMs: 20000,   // cât îl așteptăm pe cel care a căzut (ex. a reîncărcat pagina) înainte să mergem mai departe fără el
    emptyTtlMs: 10 * 60 * 1000
};

function cleanName(raw) {
    const name = String(raw || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 20);
    return name || "Player";
}

function finite(n) {
    return typeof n === "number" && Number.isFinite(n);
}

function validGuess(g) {
    return g && finite(g.lat) && finite(g.lng) && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180;
}

function validLoc(loc) {
    return loc && typeof loc.pano === "string" && PANO_RE.test(loc.pano) && validGuess(loc) &&
        (loc.country === null || loc.country === undefined || typeof loc.country === "string") &&
        (loc.place === undefined || (typeof loc.place === "string" && PLACE_RE.test(loc.place)));
}

class Room {
    constructor(code, host, settings, manager) {
        this.code = code;
        this.manager = manager;
        this.hostId = host.id;
        this.settings = settings;
        this.players = new Map();
        this.phase = "lobby"; // lobby | loading | playing | result | final
        this.round = 0;
        this.seed = null;
        this.locs = {};
        this.history = [];
        this.lastResult = null;
        this.finalMsg = null;
        this.startedAt = 0;
        this.graceEndsAt = 0;
        this.timers = {};
        this.emptySince = 0;
    }

    // ---------- utilitare ----------

    get cfg() { return this.manager.cfg; }
    maxRounds() { return Core.maxRounds(this.settings); }
    now() { return this.manager.clock.now(); }

    setTimer(name, ms, fn) {
        this.clearTimer(name);
        this.timers[name] = this.manager.clock.set(fn, ms);
    }

    clearTimer(name) {
        if (this.timers[name]) this.manager.clock.clear(this.timers[name]);
        delete this.timers[name];
    }

    // Cronometrele de „jucător căzut" (lost:*) rămân: vor să verifice din nou starea camerei.
    clearAllTimers(all) {
        Object.keys(this.timers).forEach((name) => {
            if (all || !name.startsWith("lost:")) this.clearTimer(name);
        });
    }

    broadcast(msg, exceptId) {
        for (const p of this.players.values()) {
            if (p.conn && p.id !== exceptId) p.conn.send(msg);
        }
    }

    connected() {
        return [...this.players.values()].filter((p) => p.connected);
    }

    // Cei de care mai depinde jocul: conectați sau căzuți de curând (pot reveni).
    present() {
        const now = this.now();
        return [...this.players.values()].filter((p) => p.connected || now - p.lostAt < this.cfg.reconnectMs);
    }

    snapshot() {
        return {
            t: "room",
            v: Core.PROTOCOL_VERSION,
            code: this.code,
            hostId: this.hostId,
            settings: this.settings,
            phase: this.phase,
            players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected, total: p.total, hp: p.hp }))
        };
    }

    sendRoom() {
        this.broadcast(this.snapshot());
    }

    // ---------- membri ----------

    addPlayer(id, name, conn) {
        const player = { id, name, conn, connected: true, lostAt: 0, total: 0, hp: 0, guess: undefined, ready: false, nextReady: false, rematch: false };
        this.players.set(id, player);
        return player;
    }

    attach(player, conn, name) {
        player.conn = conn;
        player.connected = true;
        if (name) player.name = name;
        this.emptySince = 0;
    }

    detach(player) {
        player.conn = null;
        player.connected = false;
        player.lostAt = this.now();
        if (this.connected().length === 0) this.emptySince = this.now();
        // La expirarea răbdării verificăm din nou dacă faza curentă poate continua fără el.
        this.setTimer("lost:" + player.id, this.cfg.reconnectMs + 50, () => this.recheck());
    }

    remove(id) {
        this.players.delete(id);
        if (this.hostId === id) {
            const next = [...this.players.values()].find((p) => p.connected) || [...this.players.values()][0];
            if (next) this.hostId = next.id;
        }
        if (this.players.size === 0) this.clearAllTimers(true);
    }

    // ---------- fazele jocului ----------

    start() {
        this.seed = Core.randomSeed() + Core.randomSeed();
        this.locs = {};
        this.history = [];
        this.lastResult = null;
        this.finalMsg = null;
        this.round = 0;
        this.ended = false;
        for (const p of this.players.values()) { p.total = 0; p.rematch = false; p.hp = this.settings.hp; }
        this.broadcast({ t: "game", seed: this.seed, settings: this.settings, total: this.maxRounds() });
        this.beginRound(1);
    }

    beginRound(n) {
        this.clearAllTimers();
        this.round = n;
        this.phase = "loading";
        this.startedAt = 0;
        this.graceEndsAt = 0;
        for (const p of this.players.values()) { p.guess = undefined; p.ready = false; p.nextReady = false; }
        this.sendRoom();
        this.broadcast({ t: "round", n, total: this.maxRounds(), dmgMult: Core.damageMultiplier(this.settings, n) });
        if (this.locs[n]) this.announceLoc(n);
    }

    announceLoc(n) {
        this.broadcast({ t: "loc", n, loc: this.locs[n] });
        this.setTimer("load", this.cfg.loadTimeoutMs, () => this.go());
    }

    propose(n, loc) {
        if (!Number.isInteger(n) || n < this.round || n > this.maxRounds()) return;
        if (this.phase === "lobby" || this.phase === "final") return;
        if (!validLoc(loc) || this.locs[n]) return;
        this.locs[n] = {
            pano: loc.pano, lat: loc.lat, lng: loc.lng,
            country: COUNTRY_RE.test(loc.country || "") ? loc.country : null
        };
        if (loc.place) this.locs[n].place = loc.place;
        if (n === this.round && this.phase === "loading") this.announceLoc(n);
    }

    markReady(player, n) {
        if (this.phase !== "loading" || n !== this.round || !this.locs[n]) return;
        player.ready = true;
        this.checkAllReady();
    }

    checkAllReady() {
        if (this.phase !== "loading" || !this.locs[this.round]) return;
        const present = this.present();
        if (present.length > 0 && present.every((p) => p.ready)) this.go();
    }

    go() {
        if (this.phase !== "loading" || !this.locs[this.round]) return;
        this.clearTimer("load");
        this.phase = "playing";
        this.startedAt = this.now();
        const durationMs = this.settings.time * 1000;
        this.broadcast({ t: "go", n: this.round, durationMs });
        if (durationMs > 0) this.setTimer("round", durationMs + this.cfg.roundSlackMs, () => this.finishRound());
    }

    guess(player, n, pos) {
        if (this.phase !== "playing" || n !== this.round || player.guess !== undefined) return;
        player.guess = validGuess(pos) ? { lat: pos.lat, lng: pos.lng } : null;
        this.broadcast({ t: "guessed", id: player.id }, player.id);
        if (this.allGuessed()) {
            this.finishRound();
            return;
        }
        if (!this.graceEndsAt) this.startGrace();
    }

    allGuessed() {
        const present = this.present();
        return present.length > 0 && present.every((p) => p.guess !== undefined);
    }

    startGrace() {
        let ms = this.cfg.graceMs;
        if (this.settings.time > 0) {
            const left = this.startedAt + this.settings.time * 1000 - this.now();
            if (left <= ms) return; // timpul rundei se termină oricum mai repede
        }
        this.graceEndsAt = this.now() + ms;
        this.broadcast({ t: "grace", ms });
        this.setTimer("grace", ms + 500, () => this.finishRound());
    }

    finishRound() {
        if (this.phase !== "playing") return;
        this.clearAllTimers();
        const loc = this.locs[this.round];
        const pack = Core.PACKS[this.settings.pack];
        const hpMode = this.settings.hp > 0;
        const entries = [...this.players.values()].map((p) => {
            const guess = p.guess || null;
            const dist = guess ? Core.haversineKm(loc, guess) : 0;
            const points = guess ? Core.scoreFor(dist, pack.sizeKm, this.settings.mult) : 0;
            p.total += points;
            return { p, guess, dist, points };
        });
        // Duelul cu viață: cine a luat mai puține puncte pierde viață egală cu diferența față de cel mai bun scor al rundei.
        const best = Math.max(...entries.map((e) => e.points));
        const dmgMult = hpMode ? Core.damageMultiplier(this.settings, this.round) : 1;
        const results = entries.map(({ p, guess, dist, points }) => {
            const rawDamage = hpMode ? best - points : 0;
            const damage = Math.round(rawDamage * dmgMult);
            if (hpMode) p.hp = Math.max(0, p.hp - damage);
            return { id: p.id, name: p.name, lat: guess ? guess.lat : null, lng: guess ? guess.lng : null, dist, points, none: !guess, rawDamage, damage, hp: p.hp };
        });
        this.history.push({ n: this.round, loc, results });
        const totals = {};
        const hp = {};
        for (const p of this.players.values()) { totals[p.id] = p.total; hp[p.id] = p.hp; }
        const knockout = hpMode && [...this.players.values()].some((p) => p.hp <= 0);
        this.ended = knockout || this.round >= this.maxRounds();
        this.phase = "result";
        this.lastResult = { t: "result", n: this.round, loc, results, totals, hp, hpMode, dmgMult, last: this.ended };
        this.broadcast(this.lastResult);
        this.sendRoom();
        this.setTimer("next", this.cfg.nextTimeoutMs, () => this.advance());
    }

    markNext(player) {
        if (this.phase !== "result" || player.nextReady) return;
        player.nextReady = true;
        this.broadcast({ t: "nextReady", id: player.id });
        this.checkAllNext();
    }

    checkAllNext() {
        if (this.phase !== "result") return;
        const present = this.present();
        if (present.length > 0 && present.every((p) => p.nextReady)) this.advance();
    }

    advance() {
        if (this.phase !== "result") return;
        if (this.ended) this.finalize();
        else this.beginRound(this.round + 1);
    }

    finalize() {
        this.clearAllTimers();
        this.phase = "final";
        const hpMode = this.settings.hp > 0;
        const players = [...this.players.values()].map((p) => ({ id: p.id, name: p.name, total: p.total, hp: p.hp }));
        // Cu viață: câștigă cine are mai multă viață (la egalitate, mai multe puncte). Fără viață: mai multe puncte.
        const key = (p) => (hpMode ? [p.hp, p.total] : [p.total]);
        const cmp = (a, b) => { const x = key(a); const y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
        players.sort(cmp);
        const tie = players.length > 1 && cmp(players[0], players[1]) === 0;
        this.finalMsg = { t: "final", players, winnerId: tie ? null : players[0].id, rounds: this.history, hpMode };
        this.broadcast(this.finalMsg);
        this.sendRoom();
    }

    markRematch(player) {
        if (this.phase !== "final") return;
        player.rematch = true;
        this.broadcast({ t: "rematch", id: player.id });
        const present = this.connected();
        if (present.length >= 2 && present.every((p) => p.rematch)) this.start();
    }

    // Un jucător a căzut sau a revenit: verificăm dacă fazele care așteptau după el pot continua.
    recheck() {
        this.checkAllReady();
        if (this.phase === "playing" && this.allGuessed()) this.finishRound();
        this.checkAllNext();
    }

    /** Retrimite starea curentă unui jucător care s-a reconectat. */
    resume(player) {
        const send = (m) => player.conn && player.conn.send(m);
        send(this.snapshot());
        if (this.phase === "lobby") return;
        send({ t: "game", seed: this.seed, settings: this.settings, total: this.maxRounds(), resumed: true });
        if (this.phase === "final") { send(this.finalMsg); return; }
        if (this.phase === "result") { send(this.lastResult); return; }
        send({ t: "round", n: this.round, total: this.maxRounds(), dmgMult: Core.damageMultiplier(this.settings, this.round) });
        if (this.locs[this.round]) send({ t: "loc", n: this.round, loc: this.locs[this.round] });
        if (this.phase === "playing") {
            const durationMs = this.settings.time * 1000;
            const elapsed = this.now() - this.startedAt;
            send({ t: "go", n: this.round, durationMs: durationMs ? Math.max(1000, durationMs - elapsed) : 0, resumed: true });
            for (const p of this.players.values()) {
                if (p.guess !== undefined && p.id !== player.id) send({ t: "guessed", id: p.id });
            }
            if (this.graceEndsAt) send({ t: "grace", ms: Math.max(0, this.graceEndsAt - this.now()) });
            if (player.guess !== undefined) send({ t: "guessed", id: player.id, self: true });
        }
    }
}

class Rooms {
    constructor(opts) {
        const o = opts || {};
        this.cfg = { ...DEFAULTS, ...(o.cfg || {}) };
        this.clock = o.clock || { now: () => Date.now(), set: setTimeout, clear: clearTimeout };
        this.rooms = new Map();
        this.byPlayer = new Map(); // id jucător -> cod cameră
    }

    newCode() {
        for (let tries = 0; tries < 50; tries++) {
            let code = "";
            for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
            if (!this.rooms.has(code)) return code;
        }
        throw new Error("no code");
    }

    error(conn, code) {
        conn.send({ t: "error", code });
    }

    handle(conn, msg) {
        if (!msg || typeof msg.t !== "string") return;
        switch (msg.t) {
            case "ping": conn.send({ t: "pong" }); return;
            case "create": this.create(conn, msg); return;
            case "join": this.join(conn, msg); return;
            default: break;
        }

        const room = conn.roomCode && this.rooms.get(conn.roomCode);
        const player = room && room.players.get(conn.playerId);
        if (!room || !player) { this.error(conn, "no_room"); return; }

        switch (msg.t) {
            case "settings":
                if (room.hostId !== player.id || (room.phase !== "lobby" && room.phase !== "final")) return;
                if (!Core.validSettings(msg.settings)) { this.error(conn, "bad_settings"); return; }
                room.settings = Core.normalizeSettings(msg.settings);
                if (room.phase === "final") {
                    // Setările s-au schimbat: cererile de revanșă făcute înainte nu mai sunt valabile.
                    for (const p of room.players.values()) p.rematch = false;
                    room.broadcast({ t: "rematchReset" });
                }
                room.sendRoom();
                break;
            case "start":
                if (room.hostId !== player.id || (room.phase !== "lobby" && room.phase !== "final")) return;
                if (room.connected().length < 2) { this.error(conn, "need_players"); return; }
                room.start();
                break;
            case "loc": room.propose(msg.n, msg.loc); break;
            case "ready": room.markReady(player, msg.n); break;
            case "guess": room.guess(player, msg.n, msg.none ? null : msg); break;
            case "next": room.markNext(player); break;
            case "rematch": room.markRematch(player); break;
            case "leave": this.leave(conn); break;
            default: break;
        }
    }

    attachConn(conn, id) {
        conn.playerId = id;
    }

    create(conn, msg) {
        if (!ID_RE.test(String(msg.id || ""))) { this.error(conn, "bad_id"); return; }
        if (this.rooms.size >= MAX_ROOMS) { this.error(conn, "busy"); return; }
        if (!Core.validSettings(msg.settings)) { this.error(conn, "bad_settings"); return; }
        this.leave(conn);
        this.dropPlayerFromOldRoom(msg.id);
        const code = this.newCode();
        const room = new Room(code, { id: msg.id }, Core.normalizeSettings(msg.settings), this);
        this.rooms.set(code, room);
        const player = room.addPlayer(msg.id, cleanName(msg.name), conn);
        this.byPlayer.set(msg.id, code);
        conn.playerId = msg.id;
        conn.roomCode = code;
        room.sendRoom();
    }

    join(conn, msg) {
        if (!ID_RE.test(String(msg.id || ""))) { this.error(conn, "bad_id"); return; }
        const code = String(msg.code || "").toUpperCase().trim();
        const room = this.rooms.get(code);
        if (!room) { this.error(conn, "no_room"); return; }

        const existing = room.players.get(msg.id);
        if (existing) {
            // Reconectare (pagină reîncărcată sau internet căzut).
            if (existing.conn && existing.conn !== conn) existing.conn.send({ t: "error", code: "replaced" });
            room.attach(existing, conn, msg.name ? cleanName(msg.name) : null);
            conn.playerId = msg.id;
            conn.roomCode = code;
            room.resume(existing);
            room.sendRoom();
            room.recheck();
            return;
        }
        if (room.phase !== "lobby") { this.error(conn, "started"); return; }
        if (room.players.size >= MAX_PLAYERS) { this.error(conn, "full"); return; }
        this.leave(conn);
        this.dropPlayerFromOldRoom(msg.id);
        room.addPlayer(msg.id, cleanName(msg.name), conn);
        this.byPlayer.set(msg.id, code);
        conn.playerId = msg.id;
        conn.roomCode = code;
        room.sendRoom();
    }

    dropPlayerFromOldRoom(id) {
        const oldCode = this.byPlayer.get(id);
        if (!oldCode) return;
        const old = this.rooms.get(oldCode);
        this.byPlayer.delete(id);
        if (!old) return;
        old.remove(id);
        if (old.players.size === 0) this.rooms.delete(oldCode);
        else { old.sendRoom(); old.recheck(); }
    }

    /** Jucătorul iese definitiv din cameră. */
    leave(conn) {
        const room = conn.roomCode && this.rooms.get(conn.roomCode);
        if (!room) { conn.roomCode = null; return; }
        const id = conn.playerId;
        conn.roomCode = null;
        if (!room.players.has(id)) return;
        this.byPlayer.delete(id);
        room.remove(id);
        if (room.players.size === 0) {
            this.rooms.delete(room.code);
            return;
        }
        if (room.phase !== "lobby" && room.connected().length < 2 && room.phase !== "final") {
            // Dacă a rămas unul singur, jocul nu mai are sens: îl anunțăm și revenim în lobby.
            room.clearAllTimers(true);
            room.phase = "lobby";
            room.broadcast({ t: "abandoned" });
        }
        room.broadcast({ t: "left", id });
        room.sendRoom();
        room.recheck();
    }

    /** Socket-ul s-a închis: păstrăm jucătorul în cameră ca să se poată reconecta. */
    disconnect(conn) {
        const room = conn.roomCode && this.rooms.get(conn.roomCode);
        if (!room) return;
        const player = room.players.get(conn.playerId);
        if (!player || player.conn !== conn) return;
        room.detach(player);
        room.sendRoom();
        room.recheck();
    }

    /** Șterge camerele abandonate (toți jucătorii deconectați de mult timp). */
    sweep() {
        for (const [code, room] of this.rooms) {
            if (room.emptySince && this.clock.now() - room.emptySince > this.cfg.emptyTtlMs) {
                room.clearAllTimers(true);
                for (const id of room.players.keys()) this.byPlayer.delete(id);
                this.rooms.delete(code);
            }
        }
    }
}

module.exports = { Rooms, Room, DEFAULTS, cleanName };
