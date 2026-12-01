/*
 * Utilitare comune: acces la DOM, localStorage, ecrane, mesaje și starea aplicației.
 * Toate modulele (gmaps, game, lobby, app) le iau din window.WG.
 */
(function () {
    "use strict";

    const I18n = window.WGI18n;

    const KEYS = {
        api: "wg_api_key", settings: "wg_settings", stats: "wg_stats", theme: "wg_theme", lang: "wg_lang",
        name: "wg_name", seen: "wg_seen", id: "wg_client_id", room: "wg_room"
    };

    function makeStore(storage) {
        return {
            get(key) {
                try { return JSON.parse(storage().getItem(key)); } catch (e) { return null; }
            },
            set(key, value) {
                try { storage().setItem(key, JSON.stringify(value)); } catch (e) { /* mod privat sau date blocate */ }
            },
            remove(key) {
                try { storage().removeItem(key); } catch (e) { /* ignorat */ }
            }
        };
    }

    // localStorage pentru setări; sessionStorage pentru identitatea din multiplayer (fiecare filă = un jucător).
    const store = makeStore(() => localStorage);
    const sess = makeStore(() => sessionStorage);

    const $ = (id) => document.getElementById(id);
    const setHidden = (id, hidden) => { $(id).hidden = hidden; };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const t = (key, params) => I18n.t(key, params);
    const fmt = (n) => I18n.formatNumber(n);

    const state = {
        settings: null,
        challenge: null,
        game: null,
        room: null,        // starea camerei de multiplayer (primită de la server)
        retryHandler: null,
        screen: "loading"
    };

    // ---------- ecrane ----------

    const SCREENS = { setup: "setup-screen", menu: "menu-screen", lobby: "lobby-screen", game: "game-ui" };

    function showScreen(name) {
        state.screen = name;
        for (const [key, id] of Object.entries(SCREENS)) setHidden(id, key !== name);
        if (name !== "game") {
            setHidden("round-summary", true);
            setHidden("final-screen", true);
        }
        if (name !== "loading") setHidden("loader-overlay", true);
    }

    function showLoader(text) {
        $("loading-text").textContent = text || t("loader.default");
        setHidden("loading-text", false);
        setHidden("spinner", false);
        setHidden("loading-error", true);
        setHidden("loading-actions", true);
        setHidden("loader-overlay", false);
    }

    function hideLoader() {
        setHidden("loader-overlay", true);
    }

    function showLoaderError(message, onRetry, canGoToMenu) {
        setHidden("spinner", true);
        setHidden("loading-text", true);
        $("loading-error").textContent = message;
        setHidden("loading-error", false);
        state.retryHandler = onRetry;
        $("retry-btn").hidden = !onRetry;
        $("error-menu-btn").hidden = canGoToMenu === false;
        setHidden("loading-actions", false);
        setHidden("loader-overlay", false);
    }

    let toastTimer;
    function toast(message) {
        const el = $("toast");
        el.textContent = message;
        el.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
    }

    function copyText(text, doneMessage, promptLabel) {
        const done = () => toast(doneMessage);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, () => window.prompt(promptLabel, text));
        } else {
            window.prompt(promptLabel, text);
        }
    }

    function clientId() {
        let id = sess.get(KEYS.id);
        if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
            id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
                : Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
            sess.set(KEYS.id, id);
        }
        return id;
    }

    function themeColors() {
        const css = getComputedStyle(document.documentElement);
        const pick = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
        return { me: pick("--me", "#ff5c93"), them: pick("--them", "#46b6ff"), gold: pick("--gold", "#ffc83d"), accent: pick("--accent-hi", "#ef5879") };
    }

    // Culori pentru jucători: eu = culoarea temei, ceilalți pe rând.
    function playerColor(index, isMe) {
        const c = themeColors();
        if (isMe) return c.me;
        const others = [c.them, "#7bdc6b", "#c58bff", "#ffa94d"];
        return others[index % others.length];
    }

    const Core = window.WGCore;

    /** Numele unui pachet de hartă în limba curentă (regiune sau țară). */
    function packLabel(id) {
        const pack = Core.PACKS[id];
        if (!pack) return id;
        return pack.kind === "country" ? Core.countryName(id, I18n.getLanguage()) : t("pack." + id);
    }

    /** Steag (imagine, pentru că emoji-urile cu steaguri nu se văd pe Windows). */
    function flagImg(id) {
        const img = document.createElement("img");
        img.className = "flag";
        img.alt = "";
        img.loading = "lazy";
        img.width = 22;
        img.height = 16;
        img.src = "https://flagcdn.com/w40/" + id + ".png";
        img.srcset = "https://flagcdn.com/w80/" + id + ".png 2x";
        img.addEventListener("error", () => { img.style.visibility = "hidden"; });
        return img;
    }

    // ---------- setări de joc (hartă, timp, mod) folosite în lobby și pe ecranul final ----------

    /** Umple un <select> cu toate hărțile, grupate. */
    function fillPackSelect(select) {
        select.textContent = "";
        const groups = [["regions", Core.REGION_PACK_IDS], ["special", Core.SPECIAL_PACK_IDS], ["countries", Core.COUNTRY_PACK_IDS]];
        groups.forEach(([key, ids]) => {
            const group = document.createElement("optgroup");
            group.dataset.group = key;
            ids.forEach((id) => {
                const option = document.createElement("option");
                option.value = id;
                group.appendChild(option);
            });
            select.appendChild(group);
        });
        refreshPackSelect(select);
    }

    function refreshPackSelect(select, value) {
        select.querySelectorAll("option").forEach((o) => { o.textContent = packLabel(o.value); });
        select.querySelectorAll("optgroup").forEach((g) => { g.label = t("group." + g.dataset.group); });
        if (value) select.value = value;
    }

    /**
     * ids = { pack, time, mode, mult, flash, flashGroup, hp } (id-urile elementelor; cele lipsă se sar).
     * Folosit în meniu, în lobby și pe ecranul final.
     */
    function renderSettingsControls(ids, settings, editable) {
        const get = (id) => (id ? document.getElementById(id) : null);
        const pack = get(ids.pack);
        if (pack) { pack.value = settings.pack; pack.disabled = !editable; }
        document.querySelectorAll("#" + ids.time + " .chip").forEach((b) => {
            b.setAttribute("aria-pressed", String(Number(b.dataset.time) === settings.time));
            b.disabled = !editable;
        });
        document.querySelectorAll("#" + ids.mode + " .chip").forEach((b) => {
            b.setAttribute("aria-pressed", String(b.dataset.mode === settings.mode));
            b.disabled = !editable;
        });
        const numbers = [[ids.mult, settings.mult], [ids.flash, settings.flash], [ids.hp, settings.hp], [ids.dmgStart, settings.dmgStart], [ids.dmgStep, settings.dmgStep]];
        numbers.forEach(([id, value]) => {
            const input = get(id);
            if (!input) return;
            if (document.activeElement !== input) input.value = value === undefined ? "" : String(value);
            input.disabled = !editable;
        });
        const flashGroup = get(ids.flashGroup);
        if (flashGroup) flashGroup.hidden = settings.mode !== "FLASH";
    }

    function numberFrom(input, [min, max], fallback, decimals) {
        const v = parseFloat(String(input.value).replace(",", "."));
        if (!Number.isFinite(v)) return fallback;
        const f = Math.pow(10, decimals);
        return Math.min(max, Math.max(min, Math.round(v * f) / f));
    }

    function bindSettingsControls(ids, onChange) {
        const get = (id) => (id ? document.getElementById(id) : null);
        const pack = get(ids.pack);
        if (pack) pack.addEventListener("change", (e) => onChange({ pack: e.target.value }));
        $(ids.time).addEventListener("click", (e) => {
            const btn = e.target.closest(".chip");
            if (btn && !btn.disabled) onChange({ time: Number(btn.dataset.time) });
        });
        $(ids.mode).addEventListener("click", (e) => {
            const btn = e.target.closest(".chip");
            if (btn && !btn.disabled) onChange({ mode: btn.dataset.mode });
        });
        const mult = get(ids.mult);
        if (mult) mult.addEventListener("change", () => onChange({ mult: numberFrom(mult, Core.LIMITS.mult, 1, 2) }));
        const flash = get(ids.flash);
        if (flash) flash.addEventListener("change", () => onChange({ flash: numberFrom(flash, Core.LIMITS.flash, Core.DEFAULT_SETTINGS.flash, 2) }));
        const dmgStart = get(ids.dmgStart);
        if (dmgStart) dmgStart.addEventListener("change", () => onChange({ dmgStart: numberFrom(dmgStart, Core.LIMITS.dmgStart, Core.DEFAULT_SETTINGS.dmgStart, 2) }));
        const dmgStep = get(ids.dmgStep);
        if (dmgStep) dmgStep.addEventListener("change", () => onChange({ dmgStep: numberFrom(dmgStep, Core.LIMITS.dmgStep, Core.DEFAULT_SETTINGS.dmgStep, 2) }));
        const hp = get(ids.hp);
        if (hp) {
            hp.addEventListener("change", () => {
                const v = parseInt(hp.value, 10);
                onChange({ hp: !Number.isFinite(v) || v <= 0 ? 0 : Math.min(Core.LIMITS.hp[1], Math.max(Core.LIMITS.hp[0], v)) });
            });
        }
    }

    window.WG = { fillPackSelect, refreshPackSelect, renderSettingsControls, bindSettingsControls, KEYS, store, sess, $, setHidden, sleep, t, fmt, state, showScreen, showLoader, hideLoader, showLoaderError, toast, copyText, clientId, themeColors, playerColor, packLabel, flagImg, maps: {}, game: null, lobby: null };
})();
