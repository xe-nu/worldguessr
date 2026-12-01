/*
 * Pornirea aplicației: cheia API, meniul principal, tema și limba.
 * Jocul e în game.js, multiplayer-ul în lobby.js și net.js, Google Maps în gmaps.js.
 */
(function () {
    "use strict";

    const WG = window.WG;
    const Core = window.WGCore;
    const I18n = window.WGI18n;
    const { $, setHidden, t, fmt, store, state, KEYS } = WG;
    const CONFIG = window.WG_CONFIG || {};

    const THEME_IDS = ["burgundy", "aqua", "violet", "golden", "pinkyellow"];
    const DEFAULT_THEME = "burgundy";
    const DEFAULT_SETTINGS = Core.DEFAULT_SETTINGS;
    const MENU_IDS = { time: "time-options", mode: "mode-options", mult: "mult-input", flash: "flash-input", flashGroup: "flash-group" };

    let currentTheme = DEFAULT_THEME;

    // ============================================================
    // Cheie API
    // ============================================================

    // Google apelează funcția asta când cheia e respinsă. Trebuie definită înainte să se încarce scriptul.
    window.gm_authFailure = function () {
        if (CONFIG.apiKey) {
            WG.showLoaderError(t("err.authConfig"), null, false);
        } else {
            store.remove(KEYS.api);
            showSetup(t("err.authSetup"));
        }
    };

    function showSetup(message) {
        WG.showScreen("setup");
        const err = $("setup-error");
        err.hidden = !message;
        err.textContent = message || "";
    }

    function saveKey() {
        const key = $("input-api-key").value.trim();
        if (key.length < 20 || /\s/.test(key)) {
            showSetup(t("err.keyInvalid"));
            return;
        }
        store.set(KEYS.api, key);
        window.location.reload();
    }

    // ============================================================
    // Liste derulante (temă și limbă)
    // ============================================================

    const dropdowns = [];

    function bindDropdown(name, onSelect) {
        const dd = {
            picker: $(name + "-picker"),
            trigger: $(name + "-trigger"),
            list: $(name + "-list"),
            setOpen(open) {
                dd.list.hidden = !open;
                dd.trigger.setAttribute("aria-expanded", String(open));
            }
        };
        dd.trigger.addEventListener("click", () => dd.setOpen(dd.list.hidden));
        dd.list.addEventListener("click", (e) => {
            const option = e.target.closest(".dd-option");
            if (!option) return;
            onSelect(option);
            dd.setOpen(false);
            dd.trigger.focus();
        });
        dropdowns.push(dd);
    }

    function bindDropdownDismiss() {
        document.addEventListener("click", (e) => {
            dropdowns.forEach((dd) => { if (!dd.picker.contains(e.target)) dd.setOpen(false); });
        });
        document.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            dropdowns.forEach((dd) => {
                if (!dd.list.hidden) {
                    dd.setOpen(false);
                    dd.trigger.focus();
                }
            });
        });
    }

    // ============================================================
    // Temă și limbă
    // ============================================================

    function applyTheme(id, persist) {
        if (!THEME_IDS.includes(id)) id = DEFAULT_THEME;
        currentTheme = id;
        document.documentElement.setAttribute("data-theme", id);
        document.querySelectorAll("#theme-list .dd-option").forEach((o) => o.setAttribute("aria-selected", String(o.dataset.theme === id)));
        $("theme-current").textContent = t("theme." + id);
        $("theme-swatch").setAttribute("data-theme", id);
        const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg-0").trim();
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta && bg) meta.setAttribute("content", bg);
        if (persist) store.set(KEYS.theme, id);
    }

    function applyI18nDom() {
        document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
        document.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
        document.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
        document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.setAttribute("title", t(el.dataset.i18nTitle)); });
        document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder)); });
    }

    function applyLanguage(lang, persist) {
        lang = I18n.setLanguage(lang);
        document.documentElement.setAttribute("lang", lang);
        applyI18nDom();

        document.querySelectorAll("#lang-list .dd-option").forEach((o) => o.setAttribute("aria-selected", String(o.dataset.lang === lang)));
        $("lang-current").textContent = t("lang." + lang);
        $("lang-badge").textContent = lang.toUpperCase();
        const description = document.querySelector('meta[name="description"]');
        if (description) description.setAttribute("content", t("meta.description"));

        // Textele fără atribut data-i18n se reafișează manual.
        applyTheme(currentTheme, false);
        renderMenu();
        WG.lobby.refreshLabels();
        WG.lobby.render();
        WG.game.onLanguageChange();

        if (persist) store.set(KEYS.lang, lang);
    }

    function startupLanguage() {
        return I18n.detectLanguage(store.get(KEYS.lang), navigator.languages || [navigator.language]);
    }

    // ============================================================
    // Meniu
    // ============================================================

    function loadSettings() {
        const saved = store.get(KEYS.settings) || {};
        const s = Core.normalizeSettings({ ...DEFAULT_SETTINGS, ...saved, hp: 0 });
        return Core.validSettings(s) ? s : Core.normalizeSettings({ ...DEFAULT_SETTINGS });
    }

    function persistSettings() {
        if (!state.challenge) store.set(KEYS.settings, state.settings);
    }

    function makeTile(id, iconId) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tile";
        btn.dataset.pack = id;
        btn.setAttribute("aria-pressed", "false");
        if (iconId) {
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("class", "icon");
            const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
            use.setAttribute("href", "#" + iconId);
            svg.appendChild(use);
            btn.appendChild(svg);
        } else {
            btn.appendChild(WG.flagImg(id));
        }
        const label = document.createElement("span");
        label.className = "tile-label";
        btn.appendChild(label);
        return btn;
    }

    const SPECIAL_ICONS = { capitals: "i-crown", wonders: "i-landmark", urban: "i-building", rural: "i-tree" };

    function buildPackTiles() {
        Core.REGION_PACK_IDS.forEach((id) => $("pack-regions").appendChild(makeTile(id, "i-globe")));
        Core.SPECIAL_PACK_IDS.forEach((id) => $("pack-special").appendChild(makeTile(id, SPECIAL_ICONS[id])));
        Core.COUNTRY_PACK_IDS.forEach((id) => $("pack-countries").appendChild(makeTile(id, null)));
    }

    function settingsSummary(s) {
        const time = s.time ? t("time.min", { n: s.time / 60 }) : t("time.none");
        const mode = s.mode === "FLASH" ? t("mode.FLASH") + " " + s.flash + " s" : t("mode." + s.mode);
        let text = WG.packLabel(s.pack) + " · " + mode + " · " + time;
        if (s.mult !== 1) text += " · ×" + s.mult;
        if (s.hp > 0) text += " · " + s.hp + " " + t("hp.unit");
        return text;
    }

    function renderMenu() {
        const challenge = state.challenge;
        if (challenge) state.settings = { ...challenge.settings };
        const s = state.settings;

        document.querySelectorAll("#pack-group .tile").forEach((b) => {
            b.setAttribute("aria-pressed", String(b.dataset.pack === s.pack));
            b.querySelector(".tile-label").textContent = WG.packLabel(b.dataset.pack);
        });
        WG.renderSettingsControls(MENU_IDS, s, !challenge);
        $("mode-hint").textContent = t("modedesc." + s.mode, { s: s.flash });

        document.querySelectorAll("#menu-screen .setup .group").forEach((g) => g.classList.toggle("locked", Boolean(challenge)));
        setHidden("challenge-banner", !challenge);
        if (challenge) $("challenge-info").textContent = settingsSummary(challenge.settings);
        $("start-label").textContent = t(challenge ? "start.challenge" : "start.free");
        $("start-sub").textContent = settingsSummary(s);

        const stats = WG.game.loadStats();
        $("stat-best").textContent = fmt(stats.best);
        $("stat-games").textContent = String(stats.games);
        const today = stats.daily[Core.dailyKey()];
        $("daily-sub").textContent = today !== undefined ? t("daily.done", { score: fmt(today) }) : t("daily.sub");

        $("reset-key-btn").hidden = Boolean(CONFIG.apiKey);
    }

    function bindMenu() {
        $("pack-group").addEventListener("click", (e) => {
            const btn = e.target.closest(".tile");
            if (!btn) return;
            state.settings.pack = btn.dataset.pack;
            persistSettings();
            renderMenu();
        });
        WG.bindSettingsControls(MENU_IDS, (patch) => {
            if (state.challenge) return;
            state.settings = Core.normalizeSettings({ ...state.settings, ...patch, hp: 0 });
            persistSettings();
            renderMenu();
        });

        $("challenge-clear").addEventListener("click", () => {
            state.challenge = null;
            try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* file:// */ }
            state.settings = loadSettings();
            renderMenu();
        });

        $("start-btn").addEventListener("click", () => WG.game.startGame(state.challenge ? "challenge" : "free"));
        $("daily-btn").addEventListener("click", () => WG.game.startGame("daily"));
        $("duel-btn").addEventListener("click", () => WG.lobby.open());

        $("reset-key-btn").addEventListener("click", () => {
            if (confirm(t("confirm.resetKey"))) {
                store.remove(KEYS.api);
                window.location.reload();
            }
        });

        bindDropdown("theme", (option) => applyTheme(option.dataset.theme, true));
        bindDropdown("lang", (option) => applyLanguage(option.dataset.lang, true));
        bindDropdownDismiss();

        $("save-key-btn").addEventListener("click", saveKey);
        $("input-api-key").addEventListener("keydown", (e) => { if (e.key === "Enter") saveKey(); });
    }

    /** Înapoi la meniu din orice loc (joc, lobby, eroare). */
    WG.leaveToMenu = function (skipRoom) {
        WG.game.abort();
        if (!skipRoom && state.room) WG.lobby.leave();
        WG.hideLoader();
        WG.showScreen("menu");
        renderMenu();
    };

    // ============================================================
    // Pornire
    // ============================================================

    function boot() {
        state.settings = loadSettings();
        state.challenge = Core.parseChallenge(window.location.search);
        const roomParam = new URLSearchParams(window.location.search).get("room");

        window.WGBackdrop.build();
        bindMenu();
        WG.game.bind();
        WG.lobby.bind();
        buildPackTiles();

        // Tema și limba se aplică după ce listele sunt legate, ca etichetele să fie corecte.
        applyTheme(store.get(KEYS.theme), false);
        applyLanguage(startupLanguage(), false);

        const key = CONFIG.apiKey || store.get(KEYS.api);
        if (!key && !CONFIG.mock) {
            showSetup();
            return;
        }

        WG.showScreen("loading");
        WG.showLoader(t("loader.connect"));
        WG.gmaps.load(key)
            .then(async () => {
                WG.hideLoader();
                WG.showScreen("menu");
                renderMenu();
                const resumed = await WG.lobby.tryResume();
                if (!resumed && /^[A-Za-z0-9]{5}$/.test(roomParam || "")) WG.lobby.open(roomParam);
            })
            .catch((err) => {
                console.error("Google Maps nu s-a putut încărca:", err);
                WG.showLoaderError(t("err.maps"), () => window.location.reload(), false);
            });
    }

    boot();
})();
