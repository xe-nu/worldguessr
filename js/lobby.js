/*
 * Lobby-ul de multiplayer: creare și intrare în cameră, lista jucătorilor, setările gazdei,
 * plus reacția la mesajele serverului legate de cameră și conexiune.
 */
(function () {
    "use strict";

    const WG = window.WG;
    const Core = window.WGCore;
    const Net = window.WGNet;
    const { $, setHidden, t, store, sess, state, KEYS } = WG;

    const CODE_RE = /^[A-Za-z0-9]{5}$/;
    const myId = () => WG.clientId();
    const names = {}; // id -> nume, ca să putem anunța cine a plecat
    let resuming = false; // am cerut reintrarea într-o cameră după o reîncărcare a paginii

    function playerName() {
        const typed = $("player-name").value.trim();
        const name = typed || store.get(KEYS.name) || "Player";
        if (typed) store.set(KEYS.name, typed);
        return name.slice(0, 20);
    }

    function showError(text) {
        const box = $("lobby-error");
        box.textContent = text || "";
        box.hidden = !text;
    }

    function errorText(code) {
        const key = "net.error." + code;
        const text = t(key);
        return text === key ? t("net.error.generic") : text;
    }

    function setBusy(busy) {
        $("create-room-btn").disabled = busy;
        $("join-room-btn").disabled = busy;
    }

    async function ensureConnected() {
        if (Net.isOpen()) return true;
        showError("");
        setBusy(true);
        try {
            await Net.connect();
            return true;
        } catch (e) {
            showError(t("net.failed"));
            return false;
        } finally {
            setBusy(false);
        }
    }

    // ============================================================
    // Ecranul
    // ============================================================

    function open(prefillCode) {
        WG.showScreen("lobby");
        $("player-name").value = store.get(KEYS.name) || "";
        if (prefillCode) $("join-code").value = String(prefillCode).toUpperCase();
        showError("");
        render();
    }

    const LOBBY_IDS = { pack: "lobby-pack", time: "lobby-time", mode: "lobby-mode", mult: "lobby-mult", flash: "lobby-flash", flashGroup: "lobby-flash-group", hp: "lobby-hp", dmgStart: "lobby-dmg-start", dmgStep: "lobby-dmg-step" };

    function buildPackSelect() {
        WG.fillPackSelect($("lobby-pack"));
    }

    function refreshLabels() {
        WG.refreshPackSelect($("lobby-pack"), state.room ? state.room.settings.pack : null);
    }

    function render() {
        const room = state.room;
        setHidden("lobby-entry", Boolean(room));
        setHidden("lobby-room", !room);
        if (!room) return;

        $("room-code").textContent = room.code;
        const isHost = room.hostId === myId();

        const list = $("lobby-players");
        list.textContent = "";
        const me = myId();
        let othersSeen = 0;
        room.players.forEach((p) => {
            const isMe = p.id === me;
            const color = WG.playerColor(isMe ? 0 : othersSeen, isMe);
            if (!isMe) othersSeen++;
            const li = document.createElement("li");
            const avatar = document.createElement("span");
            avatar.className = "avatar";
            avatar.style.setProperty("--c", color);
            avatar.textContent = (p.name || "?").charAt(0).toUpperCase();
            const name = document.createElement("span");
            name.className = "pname";
            name.textContent = p.name;
            li.append(avatar, name);
            const addTag = (text, extra) => {
                const tag = document.createElement("span");
                tag.className = "tag" + (extra ? " " + extra : "");
                tag.textContent = text;
                li.appendChild(tag);
            };
            if (p.id === room.hostId) addTag(t("lobby.host"));
            if (isMe) addTag(t("lobby.you"));
            if (!p.connected) addTag(t("lobby.offline"), "tag-off");
            list.appendChild(li);
        });
        if (room.players.length < 2) {
            const li = document.createElement("li");
            li.className = "empty";
            li.textContent = t("lobby.empty");
            list.appendChild(li);
        }

        // Setările: gazda le poate schimba, ceilalți le văd.
        WG.renderSettingsControls(LOBBY_IDS, room.settings, isHost);

        const connected = room.players.filter((p) => p.connected).length;
        setHidden("lobby-start-btn", !isHost);
        $("lobby-start-btn").disabled = connected < 2;
        $("lobby-wait").textContent = isHost ? (connected < 2 ? t("lobby.needPlayer") : "") : t("lobby.hostStarts");
    }

    // ============================================================
    // Acțiuni
    // ============================================================

    async function createRoom() {
        if (!(await ensureConnected())) return;
        Net.send({ t: "create", id: myId(), name: playerName(), settings: state.settings });
    }

    async function joinRoom(code) {
        const clean = String(code || "").trim().toUpperCase();
        if (!CODE_RE.test(clean)) { showError(errorText("no_room")); return; }
        if (!(await ensureConnected())) return;
        Net.send({ t: "join", id: myId(), name: playerName(), code: clean });
    }

    function changeSettings(patch) {
        const room = state.room;
        if (!room || room.hostId !== myId()) return;
        Net.send({ t: "settings", settings: { ...room.settings, ...patch } });
    }

    function leave() {
        if (state.room) Net.send({ t: "leave" });
        state.room = null;
        sess.remove(KEYS.room);
        Net.close();
    }

    function inviteLink() {
        const base = window.location.href.split(/[?#]/)[0];
        return base + "?room=" + state.room.code;
    }

    /** După o reîncărcare a paginii: revenim în camera în care eram, dacă mai există. */
    async function tryResume() {
        const saved = sess.get(KEYS.room);
        if (!saved || !CODE_RE.test(String(saved.code || ""))) return false;
        try {
            await Net.connect();
        } catch (e) {
            sess.remove(KEYS.room);
            return false;
        }
        resuming = true;
        setTimeout(() => { resuming = false; }, 5000);
        Net.send({ t: "join", id: myId(), name: store.get(KEYS.name) || "Player", code: saved.code });
        return true;
    }

    // ============================================================
    // Banner de conexiune
    // ============================================================

    let bannerTimer;
    function banner(text, ok, sticky) {
        const el = $("conn-banner");
        clearTimeout(bannerTimer);
        if (!text) { el.hidden = true; return; }
        el.textContent = text;
        el.classList.toggle("ok", Boolean(ok));
        el.hidden = false;
        if (ok && !sticky) bannerTimer = setTimeout(() => { el.hidden = true; }, 2200);
    }

    // ============================================================
    // Mesaje de la server
    // ============================================================

    function bindNet() {
        Net.on("room", (msg) => {
            // Serverul pornit înainte de o actualizare nu știe setările noi: spunem clar ce trebuie făcut.
            if (msg.v !== Core.PROTOCOL_VERSION) banner(t("net.outdated"), false, true);
            msg.players.forEach((p) => { names[p.id] = p.name; });
            state.room = msg;
            sess.set(KEYS.room, { code: msg.code });
            if (state.screen === "lobby") { showError(""); render(); }
            else if (resuming && state.screen === "menu" && msg.phase === "lobby") { resuming = false; open(); }
        });

        Net.on("left", (msg) => {
            if (msg.id !== myId() && names[msg.id]) WG.toast(t("net.left", { name: names[msg.id] }));
        });

        Net.on("abandoned", () => {
            WG.toast(t("net.abandoned"));
            WG.game.abort();
            WG.hideLoader();
            open();
        });

        Net.on("error", (msg) => {
            if (msg.code === "replaced") {
                Net.close();
                state.room = null;
                sess.remove(KEYS.room);
                WG.game.abort();
                WG.leaveToMenu(true);
                WG.toast(t("net.replaced"));
                return;
            }
            if ((msg.code === "no_room" || msg.code === "started") && state.screen !== "lobby") {
                // Încercare de reintrare după reîncărcare, dar camera nu mai există.
                state.room = null;
                sess.remove(KEYS.room);
                if (state.game && state.game.mp) { WG.game.abort(); WG.leaveToMenu(true); }
                return;
            }
            if (state.screen === "lobby") showError(errorText(msg.code));
            else WG.toast(errorText(msg.code));
        });

        Net.on("down", () => banner(t("net.lost"), false));
        Net.on("up", () => {
            banner(t("net.back"), true);
            // Serverul ne ține locul câteva secunde: ne reînscriem și primim starea curentă.
            if (state.room) Net.send({ t: "join", id: myId(), name: store.get(KEYS.name) || "Player", code: state.room.code });
        });
    }

    function bind() {
        buildPackSelect();
        bindNet();

        $("lobby-back").addEventListener("click", () => { leave(); WG.leaveToMenu(true); });
        $("create-room-btn").addEventListener("click", createRoom);
        $("join-room-btn").addEventListener("click", () => joinRoom($("join-code").value));
        $("join-code").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom($("join-code").value); });
        $("join-code").addEventListener("input", (e) => {
            e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
        });
        $("player-name").addEventListener("change", () => { const v = $("player-name").value.trim(); if (v) store.set(KEYS.name, v); });

        $("copy-link-btn").addEventListener("click", () => {
            if (state.room) WG.copyText(inviteLink(), t("lobby.copied"), t("share.prompt"));
        });
        $("leave-room-btn").addEventListener("click", () => { leave(); render(); });
        $("lobby-start-btn").addEventListener("click", () => Net.send({ t: "start" }));

        WG.bindSettingsControls(LOBBY_IDS, changeSettings);
    }

    WG.lobby = { bind, open, render, refreshLabels, leave, tryResume };
})();
