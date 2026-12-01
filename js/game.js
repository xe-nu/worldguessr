/*
 * Jocul propriu-zis: runde Street View, harta de ghicit, navigare (checkpoint, start, busolă),
 * rezultate, final. Funcționează atât solo, cât și în multiplayer (unde serverul decide fazele).
 */
(function () {
    "use strict";

    const WG = window.WG;
    const Core = window.WGCore;
    const I18n = window.WGI18n;
    const Net = window.WGNet;
    const G = WG.gmaps;
    const { $, setHidden, sleep, t, fmt, store, state, maps, KEYS } = WG;
    const MAX_ROUNDS = Core.MAX_ROUNDS;

    const DAILY_SETTINGS = { pack: "world", time: 180, mode: "MOVE" };
    const RING_LENGTH = 326.73; // 2 * π * 52, cercul din SVG

    const FINAL_IDS = { pack: "final-pack", time: "final-time", mode: "final-mode", mult: "final-mult", flash: "final-flash", flashGroup: "final-flash-group", hp: "final-hp", dmgStart: "final-dmg-start", dmgStep: "final-dmg-step" };
    let finalSettings = null; // setările alese pe ecranul final (solo)

    const lang = () => I18n.getLanguage();
    const myId = () => WG.clientId();

    // ============================================================
    // Pornirea unui joc
    // ============================================================

    function newGame(opts) {
        return {
            kind: opts.kind,
            seed: opts.seed,
            settings: opts.settings,
            pack: Core.PACKS[opts.settings.pack],
            mp: opts.mp || null,
            locPromises: [],
            attemptBase: [],
            badPanos: 0,
            round: 1,
            total: 0,
            rounds: [],
            phase: "loading",
            current: null,
            heading: 0,
            guess: null,
            deadline: 0,
            timerMs: 0,
            timerId: null,
            checkpoint: null,
            cancelled: false,
            usedLocs: [],
            usedCountries: [],
            usedPanos: [],
            usedPlaces: [],
            avoid: [],
            history: null
        };
    }

    function startGame(kind, settingsIn) {
        let seed;
        let settings;
        if (kind === "daily") {
            seed = Core.dailySeed();
            settings = { ...DAILY_SETTINGS };
        } else if (kind === "challenge" && state.challenge) {
            seed = state.challenge.seed;
            settings = { ...state.challenge.settings };
        } else {
            seed = Core.randomSeed();
            settings = { ...(settingsIn || state.settings) };
            kind = "free";
        }

        settings = Core.normalizeSettings({ ...settings, hp: 0 });
        const game = newGame({ kind, seed, settings });
        if (kind === "free") {
            // Jocurile libere evită locurile și țările văzute recent (jocurile cu seed trebuie să fie identice pentru toți).
            const seen = store.get(KEYS.seen) || { locs: [], countries: [] };
            game.avoid = seen.countries || [];
            game.history = (seen.locs || []).map(([lat, lng]) => ({ lat, lng }));
        }
        state.game = game;
        enterGameScreen(game);
        startRound();
    }

    function enterGameScreen(game) {
        WG.showScreen("game");
        ensureGuessMap();
        $("total-score").textContent = "0";
        setHidden("mp-bar", !game.mp);
        setHidden("duel-bar", true);
        setHidden("result-duel", true);
        setHidden("dmg-badge", true);
        setHidden("grace-banner", true);
        // Busola se vede în toate modurile; în NMPZ și Flash nu poți roti privirea, deci nu se apasă.
        setHidden("nav-cluster", false);
        setHidden("nav-buttons", game.settings.mode !== "MOVE");
        $("compass").disabled = game.settings.mode === "NMPZ" || game.settings.mode === "FLASH";
        $("rollback-btn").disabled = true;
    }

    /** Oprește jocul curent fără să schimbe ecranul. */
    function abort() {
        if (state.game) clearTimeout(state.game.flashTimer);
        clearTimer();
        stopGrace();
        if (state.game) state.game.cancelled = true;
        state.game = null;
    }

    // ============================================================
    // Locații
    // ============================================================

    function locationForRound(game, index) {
        if (!game.locPromises[index]) {
            const ctx = {
                pack: game.pack,
                seed: game.seed,
                roundIndex: index,
                attemptBase: game.attemptBase[index] || 0,
                avoid: game.avoid,
                usedLocs: game.usedLocs,
                usedCountries: game.usedCountries,
                usedPanos: game.usedPanos,
                usedPlaces: game.usedPlaces,
                history: game.history,
                isCancelled: () => game.cancelled || state.game !== game
            };
            game.locPromises[index] = G.findLocation(ctx).catch((err) => {
                game.locPromises[index] = null;
                throw err;
            });
        }
        return game.locPromises[index];
    }

    function bumpAttempts(game, index) {
        game.attemptBase[index] = (game.attemptBase[index] || 0) + G.ATTEMPT_STEP;
        game.locPromises[index] = null;
    }

    function prefetch(game, index) {
        if (index >= MAX_ROUNDS) return;
        locationForRound(game, index).catch(() => { /* se va reîncerca când ajunge runda */ });
    }

    function recordSeen(loc) {
        const seen = store.get(KEYS.seen) || { locs: [], countries: [] };
        seen.locs = (seen.locs || []).concat([[Number(loc.lat.toFixed(3)), Number(loc.lng.toFixed(3))]]).slice(-120);
        seen.countries = (seen.countries || []).concat([loc.country]).slice(-10);
        store.set(KEYS.seen, seen);
    }

    // ============================================================
    // Runda (solo)
    // ============================================================

    function resetRoundUi(game) {
        clearTimeout(game.flashTimer);
        game.guess = null;
        game.current = null;
        game.checkpoint = null;
        clearTimer();
        stopGrace();
        setHidden("round-summary", true);
        setHidden("timer-container", true);
        $("rollback-btn").disabled = true;
        resetGuessUi();
        renderHud(game);
    }

    async function startRound() {
        const game = state.game;
        if (!game || game.mp) return;
        game.phase = "loading";
        resetRoundUi(game);

        let settled = false;
        setTimeout(() => {
            if (!settled && state.game === game && game.phase === "loading") {
                WG.showLoader(t(game.round === 1 ? "loader.find" : "loader.prepare"));
            }
        }, 250);

        try {
            const loc = await locationForRound(game, game.round - 1);
            settled = true;
            if (state.game !== game || game.phase !== "loading") return;
            WG.hideLoader();
            showPanorama(game, loc);
            if (game.settings.mode === "FLASH") {
                // Nu pornim cronometrul și „blițul" până nu s-a încărcat panorama.
                await waitForPano(loc.pano, 5000);
                if (state.game !== game || game.phase !== "loading") return;
            }
            game.phase = "playing";
            startTimer(game, game.settings.time * 1000);
            beginFlash(game);
            prefetch(game, game.round); // pregătește locația rundei următoare cât timp joci
        } catch (err) {
            settled = true;
            if (state.game !== game || (err && err.message === "cancelled")) return;
            console.error("Nu am găsit o locație:", err);
            const apiProblem = err && String(err.message).startsWith("api:");
            WG.showLoaderError(
                apiProblem ? t("err.api", { status: err.message.slice(4) }) : t("err.coverage"),
                () => { bumpAttempts(game, game.round - 1); startRound(); },
                true
            );
        }
    }

    /** Afișează panorama unei locații (folosit și de multiplayer). */
    function showPanorama(game, loc) {
        const mode = game.settings.mode;
        const nmpz = mode === "NMPZ";
        const canMove = mode === "MOVE";
        const options = {
            addressControl: false,
            showRoadLabels: false,
            fullscreenControl: false,
            motionTrackingControl: false,
            enableCloseButton: false,
            panControl: false,
            zoomControl: !nmpz,
            disableDefaultUI: nmpz,
            linksControl: canMove,
            clickToGo: canMove,
            scrollwheel: !nmpz,
            disableDoubleClickZoom: nmpz
        };
        const heading = Math.floor(Core.createRng(game.seed + "|h" + game.round)() * 360);

        if (!maps.pano) {
            maps.pano = new maps.StreetViewPanorama($("street-view"), {
                ...options, pano: loc.pano, pov: { heading, pitch: 0 }, zoom: 0
            });
            maps.pano.addListener("pov_changed", () => drawCompass(maps.pano.getPov().heading));
            maps.pano.addListener("status_changed", onPanoStatus);
        } else {
            maps.pano.setOptions(options);
            maps.pano.setPano(loc.pano);
            maps.pano.setPov({ heading, pitch: 0 });
            maps.pano.setZoom(0);
        }

        game.current = loc;
        game.heading = heading;
        game.checkpoint = null;
        game.usedLocs.push({ lat: loc.lat, lng: loc.lng });
        game.usedCountries.push(loc.country);
        game.usedPanos.push(loc.pano);
        if (loc.place) game.usedPlaces.push(loc.place);
        if (game.kind === "free") recordSeen(loc);

        setHidden("nmpz-layer", !nmpz);
        // Modul Flash: ecranul rămâne negru până începe runda, apoi locul se vede doar câteva clipe.
        setHidden("flash-layer", mode !== "FLASH");
        $("flash-text").textContent = "";
        $("rollback-btn").disabled = true;
        drawCompass(heading);
    }

    /** Modul Flash: locul se vede doar `flash` secunde, apoi ecranul se înnegrește. */
    function beginFlash(game) {
        if (game.settings.mode !== "FLASH") return;
        clearTimeout(game.flashTimer);
        $("flash-text").textContent = "";
        setHidden("flash-layer", true);
        game.flashTimer = setTimeout(() => {
            if (state.game !== game || (game.phase !== "playing" && game.phase !== "submitted")) return;
            $("flash-text").textContent = t("flash.hidden");
            setHidden("flash-layer", false);
        }, Math.round(game.settings.flash * 1000));
    }

    function onPanoStatus() {
        const game = state.game;
        if (!game || game.mp || game.phase !== "playing" || maps.pano.getStatus() !== "ZERO_RESULTS") return;
        // Panorama nu s-a putut afișa: luăm alți candidați, de cel mult 3 ori pe joc.
        if (game.badPanos >= 3) {
            game.phase = "loading";
            WG.showLoaderError(t("err.pano"), () => { bumpAttempts(game, game.round - 1); startRound(); }, true);
            return;
        }
        game.badPanos++;
        bumpAttempts(game, game.round - 1);
        startRound();
    }

    // ============================================================
    // Harta de ghicit
    // ============================================================

    function ensureGuessMap() {
        const el = $("guess-map");
        if (!maps.guess) {
            maps.guess = new maps.Map(el, G.mapOptions({
                center: { lat: 20, lng: 10 },
                zoom: 2,
                draggableCursor: "crosshair"
            }));
            maps.guess.addListener("click", (e) => {
                const game = state.game;
                if (!game || game.phase !== "playing") return;
                setGuess({ lat: e.latLng.lat(), lng: e.latLng.lng() });
            });
            maps.guess.addListener("dragstart", () => { guessPanelUi.dragging = true; });
            maps.guess.addListener("dragend", () => { guessPanelUi.dragging = false; guessPanelUi.afterRelease(); });
        } else {
            maps.event.trigger(maps.guess, "resize");
        }
        G.applyMinZoom(maps.guess, el);
        if (maps.pano) maps.event.trigger(maps.pano, "resize");
    }

    function renderGuessButton(ready, sent) {
        const btn = $("submit-guess-btn");
        btn.disabled = !ready;
        btn.classList.toggle("ready", Boolean(ready));
        btn.textContent = sent ? t("guess.sent") : t(ready ? "guess.ready" : "guess.placeholder");
    }

    function setGuess(pos) {
        const game = state.game;
        game.guess = pos;
        const icon = G.pinIcon(WG.themeColors().me);
        if (!maps.guessMarker) {
            maps.guessMarker = new maps.Marker({ map: maps.guess, position: pos, icon });
        } else {
            maps.guessMarker.setIcon(icon);
            maps.guessMarker.setPosition(pos);
            maps.guessMarker.setMap(maps.guess);
        }
        renderGuessButton(true);
    }

    function renderHud(game) {
        const hpMode = game.settings.hp > 0;
        $("current-round").textContent = String(game.round);
        $("round-max").textContent = hpMode ? "" : "/" + MAX_ROUNDS;
        $("round-dots").hidden = hpMode;
        $("hud-score").hidden = hpMode;
        const dots = $("round-dots");
        if (dots.children.length !== MAX_ROUNDS) {
            dots.textContent = "";
            for (let i = 0; i < MAX_ROUNDS; i++) dots.appendChild(document.createElement("span"));
        }
        const done = game.mp ? game.round - 1 : game.rounds.length;
        Array.from(dots.children).forEach((dot, i) => {
            dot.className = i < done ? "done" : (i === game.round - 1 ? "current" : "");
        });
    }

    function resetGuessUi() {
        if (maps.guessMarker) maps.guessMarker.setMap(null);
        if (maps.guess) {
            maps.guess.setCenter({ lat: 20, lng: 10 });
            maps.guess.setZoom(2);
        }
        renderGuessButton(false);
        guessPanelUi.setHover(false);
        setExpanded(false);
    }

    function setExpanded(expanded) {
        $("guess-panel").classList.toggle("expanded", expanded);
        $("expand-btn").setAttribute("aria-pressed", String(expanded));
        $("expand-btn").setAttribute("aria-label", t(expanded ? "map.shrink" : "map.expand"));
        guessPanelUi.refreshSoon();
    }

    /*
     * Panoul cu harta se mărește când treci cu mouse-ul peste el. Două reguli ca să nu mai „rămână mouse-ul blocat":
     *  - cât ții apăsat sau tragi harta, panoul NU se micșorează, chiar dacă mouse-ul iese din el;
     *  - după ce redimensionarea s-a terminat, spunem hărții să-și recalculeze dimensiunea (nu în timpul animației).
     */
    const guessPanelUi = {
        dragging: false,
        pressed: false,
        enterTimer: null,
        leaveTimer: null,
        resizeTimer: null,
        setHover(on) {
            $("guess-panel").classList.toggle("hover", on);
            this.refreshSoon();
        },
        refreshSoon() {
            clearTimeout(this.resizeTimer);
            this.resizeTimer = setTimeout(() => {
                if (maps.guess) {
                    maps.event.trigger(maps.guess, "resize");
                    G.applyMinZoom(maps.guess, $("guess-map"));
                }
            }, 220);
        },
        afterRelease() {
            const panel = $("guess-panel");
            if (this.pressed || this.dragging) return;
            if (!panel.matches(":hover")) {
                clearTimeout(this.leaveTimer);
                this.leaveTimer = setTimeout(() => this.setHover(false), 450);
            }
        },
        bind() {
            const panel = $("guess-panel");
            const canHover = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)");
            panel.addEventListener("pointerenter", () => {
                if (!canHover || !canHover.matches) return;
                clearTimeout(this.leaveTimer);
                clearTimeout(this.enterTimer);
                this.enterTimer = setTimeout(() => this.setHover(true), 140);
            });
            panel.addEventListener("pointerleave", () => {
                clearTimeout(this.enterTimer);
                if (this.pressed || this.dragging) return;
                this.leaveTimer = setTimeout(() => this.setHover(false), 450);
            });
            panel.addEventListener("pointerdown", () => { this.pressed = true; clearTimeout(this.leaveTimer); }, true);
            const release = () => {
                if (!this.pressed) return;
                this.pressed = false;
                this.dragging = false;
                this.afterRelease();
            };
            window.addEventListener("pointerup", release, true);
            window.addEventListener("pointercancel", release, true);
            window.addEventListener("blur", release);
            window.addEventListener("mouseup", release, true);
        }
    };

    // ============================================================
    // Busolă, checkpoint, locul de start
    // ============================================================

    function setupCompass() {
        const ticks = document.querySelector("#compass-rose .compass-ticks");
        if (!ticks || ticks.childNodes.length) return;
        const NS = "http://www.w3.org/2000/svg";
        for (let a = 0; a < 360; a += 15) {
            if (a % 90 === 0) continue;
            const major = a % 45 === 0;
            const line = document.createElementNS(NS, "line");
            line.setAttribute("x1", "50");
            line.setAttribute("x2", "50");
            line.setAttribute("y1", "7");
            line.setAttribute("y2", major ? "14" : "11");
            if (major) line.setAttribute("class", "maj");
            line.setAttribute("transform", "rotate(" + a + " 50 50)");
            ticks.appendChild(line);
        }
        updateCompassLabels();
    }

    function updateCompassLabels() {
        const labels = t("compass").split(","); // N, NE, E, SE, S, SV/SW, V/W, NV/NW
        const letters = document.querySelectorAll("#compass-rose .c-l");
        const wanted = [labels[2], labels[4], labels[6]];
        letters.forEach((node, i) => { node.textContent = wanted[i]; });
    }

    function drawCompass(heading) {
        const rose = $("compass-rose");
        if (rose) rose.setAttribute("transform", "rotate(" + (-heading).toFixed(1) + " 50 50)");
    }

    function canNavigate() {
        const game = state.game;
        return Boolean(game && game.phase === "playing" && game.settings.mode === "MOVE" && maps.pano && game.current);
    }

    function flash(id) {
        const el = $(id);
        el.classList.add("flash");
        setTimeout(() => el.classList.remove("flash"), 450);
    }

    function setCheckpoint() {
        if (!canNavigate()) return;
        const pov = maps.pano.getPov();
        state.game.checkpoint = { pano: maps.pano.getPano(), pov: { heading: pov.heading, pitch: pov.pitch }, zoom: maps.pano.getZoom() };
        $("rollback-btn").disabled = false;
        flash("checkpoint-btn");
        WG.toast(t("nav.saved"));
    }

    function rollbackToCheckpoint() {
        if (!canNavigate()) return;
        const cp = state.game.checkpoint;
        if (!cp) { WG.toast(t("nav.none")); return; }
        maps.pano.setPano(cp.pano);
        maps.pano.setPov(cp.pov);
        maps.pano.setZoom(cp.zoom || 0);
        flash("rollback-btn");
        WG.toast(t("nav.rolled"));
    }

    function goToSpawn() {
        if (!canNavigate()) return;
        const game = state.game;
        maps.pano.setPano(game.current.pano);
        maps.pano.setPov({ heading: game.heading, pitch: 0 });
        maps.pano.setZoom(0);
        flash("spawn-btn");
        WG.toast(t("nav.spawned"));
    }

    function faceNorth() {
        if (!maps.pano || !state.game || state.game.phase !== "playing") return;
        if (state.game.settings.mode === "NMPZ" || state.game.settings.mode === "FLASH") return;
        maps.pano.setPov({ heading: 0, pitch: maps.pano.getPov().pitch });
    }

    // ============================================================
    // Cronometru
    // ============================================================

    function startTimer(game, ms) {
        clearTimer();
        if (!ms) return;
        setHidden("timer-container", false);
        game.timerMs = ms;
        game.deadline = Date.now() + ms;
        tick();
        game.timerId = setInterval(tick, 250);
    }

    function clearTimer() {
        const game = state.game;
        if (game && game.timerId) {
            clearInterval(game.timerId);
            game.timerId = null;
        }
    }

    function tick() {
        const game = state.game;
        if (!game || game.phase !== "playing") return;
        const left = Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000));
        const m = String(Math.floor(left / 60)).padStart(2, "0");
        const s = String(left % 60).padStart(2, "0");
        $("timer-display").textContent = m + ":" + s;
        $("timer-container").classList.toggle("danger", left <= 10);
        const fraction = Math.max(0, Math.min(1, (game.deadline - Date.now()) / game.timerMs));
        $("timer-bar").style.width = fraction * 100 + "%";
        if (left <= 0) {
            clearTimer();
            submitGuess(true);
        }
    }

    // ============================================================
    // Ghicire și rezultat (solo)
    // ============================================================

    function submitGuess(forced) {
        const game = state.game;
        if (!game || game.phase !== "playing") return;
        if (!game.guess && !forced) return;
        clearTimer();

        if (game.mp) { mpSubmit(game); return; }

        game.phase = "result";
        const actual = game.current;
        const guess = game.guess;
        let dist = 0;
        let points = 0;
        if (guess) {
            dist = Core.haversineKm(actual, guess);
            points = Core.scoreFor(dist, game.pack.sizeKm, game.settings.mult);
        }
        game.total += points;
        game.rounds.push({ actual, guess, dist, points });
        $("total-score").textContent = fmt(game.total);
        renderHud(game);

        const result = game.rounds[game.rounds.length - 1];
        showResultPanel({
            round: game.round,
            total: game.total,
            points,
            dist,
            hasGuess: Boolean(guess),
            loc: actual,
            last: game.round >= MAX_ROUNDS,
            mult: game.settings.mult,
            players: null
        });
        drawResultMap(actual, guess ? [{ lat: guess.lat, lng: guess.lng, color: WG.themeColors().me }] : []);
        if (result.points >= 4000) burst(46);
    }

    function distanceLabel(hasGuess, dist) {
        return hasGuess ? Core.formatDistance(dist, I18n.locale()) : t("result.noGuess");
    }

    function placeLabel(loc) {
        return Core.locationLabel(loc, lang());
    }

    /** Panoul de rezultat, comun pentru solo și multiplayer. */
    function showResultPanel(r) {
        setHidden("round-summary", false);
        $("result-round").textContent = String(r.round);
        $("result-total").textContent = fmt(r.total);
        $("result-max").textContent = r.hpMode ? "" : "/" + MAX_ROUNDS;
        $("round-message").textContent = t(Core.roundMessage(r.points));
        $("round-distance").textContent = distanceLabel(r.hasGuess, r.dist);
        const multLine = $("round-mult");
        if (r.mult && r.mult !== 1 && r.hasGuess) {
            multLine.textContent = t("result.mult", { m: r.mult, d: Core.formatDistance(r.dist * r.mult, I18n.locale()) });
            multLine.hidden = false;
        } else {
            multLine.hidden = true;
        }
        $("round-place").textContent = t("result.in", { country: placeLabel(r.loc) });
        $("next-label").textContent = t(r.last ? "next.final" : "next.next");
        $("next-round-btn").disabled = false;
        $("next-status").textContent = "";
        if (!r.hpMode) setHidden("result-duel", true);

        const list = $("rp-players");
        list.textContent = "";
        if (r.players) {
            r.players.forEach((p) => {
                const li = document.createElement("li");
                const dot = document.createElement("i");
                dot.className = "dot";
                dot.style.setProperty("--c", p.color);
                const name = document.createElement("span");
                name.className = "pname";
                name.textContent = p.isMe ? t("ui.you") : p.name;
                const dist = document.createElement("span");
                dist.className = "pd";
                dist.textContent = distanceLabel(!p.none, p.dist);
                const pts = document.createElement("span");
                pts.className = "pp";
                pts.textContent = "+" + fmt(p.points);
                const total = document.createElement("span");
                total.className = "pt";
                total.textContent = r.hpMode ? "−" + fmt(p.damage || 0) + " → " + fmt(p.hp || 0) + " " + t("hp.unit") : fmt(p.total);
                li.append(dot, name, dist, pts, total);
                list.appendChild(li);
            });
        }
        list.hidden = !r.players;

        // Inelul de scor: pornește gol și se umple până la proporția obținută.
        const ring = $("ring-fg");
        ring.style.transition = "none";
        ring.style.strokeDashoffset = String(RING_LENGTH);
        void ring.getBoundingClientRect();
        ring.style.transition = "";
        setTimeout(() => {
            ring.style.strokeDashoffset = String(RING_LENGTH * (1 - r.points / Core.MAX_SCORE));
        }, 150);
        countUp($("round-points"), r.points, 1000);
    }

    let resultOverlays = [];
    function clearOverlays(list) {
        list.forEach((o) => o.setMap(null));
        return [];
    }

    /** entries: [{lat, lng, color}] pentru fiecare jucător care a ghicit. */
    function drawResultMap(actual, entries) {
        const el = $("result-map");
        if (!maps.result) {
            maps.result = new maps.Map(el, G.mapOptions({ center: { lat: 20, lng: 0 }, zoom: 2 }));
        } else {
            maps.event.trigger(maps.result, "resize");
        }
        requestAnimationFrame(() => {
            G.applyMinZoom(maps.result, el);
            resultOverlays = clearOverlays(resultOverlays);
            const bounds = new maps.LatLngBounds();
            const target = { lat: actual.lat, lng: actual.lng };
            resultOverlays.push(new maps.Marker({ map: maps.result, position: target, icon: G.flagIcon() }));
            bounds.extend(target);

            if (entries.length) {
                entries.forEach((p) => {
                    const pos = { lat: p.lat, lng: p.lng };
                    resultOverlays.push(new maps.Marker({ map: maps.result, position: pos, icon: G.pinIcon(p.color) }));
                    resultOverlays.push(G.dashedLine(maps.result, target, pos, p.color));
                    bounds.extend(pos);
                });
                // Lăsăm loc jos pentru panoul cu scorul, ca pinii să nu rămână sub el.
                const panel = document.querySelector(".result-panel");
                const bottom = (panel ? panel.offsetHeight : 200) + 60;
                maps.result.fitBounds(bounds, { top: 90, left: 70, right: 70, bottom });
            } else {
                maps.result.setCenter(target);
                maps.result.setZoom(6);
            }
        });
    }

    function countUp(el, to, duration) {
        const start = performance.now();
        function frame(now) {
            const progress = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            el.textContent = fmt(Math.round(to * eased));
            if (progress < 1) requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    // Ploaie de confetti pentru rezultate bune.
    function burst(count) {
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const box = $("confetti");
        const c = WG.themeColors();
        const colors = [c.gold, c.me, c.accent, c.them, "#ffffff"];
        for (let i = 0; i < count; i++) {
            const piece = document.createElement("i");
            piece.style.left = Math.random() * 100 + "%";
            piece.style.background = colors[i % colors.length];
            piece.style.setProperty("--dx", Math.random() * 240 - 120 + "px");
            piece.style.setProperty("--rot", Math.random() * 720 - 360 + "deg");
            piece.style.animationDuration = 1.9 + Math.random() * 1.7 + "s";
            piece.style.animationDelay = Math.random() * 0.45 + "s";
            box.appendChild(piece);
        }
        setTimeout(() => { box.textContent = ""; }, 4600);
    }

    function nextRound() {
        const game = state.game;
        if (!game || game.phase !== "result") return;
        if (game.mp) {
            game.mp.nextReady[myId()] = true;
            $("next-round-btn").disabled = true;
            Net.send({ t: "next" });
            renderNextStatus();
            return;
        }
        if (game.round >= MAX_ROUNDS) {
            finishGame(game);
        } else {
            game.round++;
            startRound();
        }
    }

    // ============================================================
    // Final de joc (solo)
    // ============================================================

    function loadStats() {
        const s = store.get(KEYS.stats) || {};
        return { best: s.best || 0, games: s.games || 0, daily: s.daily || {} };
    }

    function showFinalScreen() {
        setHidden("round-summary", true);
        setHidden("game-ui", true);
        setHidden("final-screen", false);
        $("final-screen").scrollTop = 0;
    }

    /** Panoul de setări de pe ecranul final: solo = oricine, multiplayer = doar gazda. */
    function renderFinalSettings() {
        const game = state.game;
        if (game && game.mp) {
            const room = state.room;
            const isHost = Boolean(room && room.hostId === myId());
            WG.renderSettingsControls(FINAL_IDS, room ? room.settings : game.settings, isHost);
            setHidden("final-settings-note", isHost);
            setHidden("final-hp-group", false);
        } else {
            WG.renderSettingsControls(FINAL_IDS, finalSettings || state.settings, true);
            setHidden("final-settings-note", true);
            setHidden("final-hp-group", true);
        }
    }

    function changeFinalSettings(patch) {
        const game = state.game;
        if (game && game.mp) {
            if (state.room && state.room.hostId === myId()) Net.send({ t: "settings", settings: { ...state.room.settings, ...patch } });
            return;
        }
        finalSettings = Core.normalizeSettings({ ...(finalSettings || state.settings), ...patch, hp: 0 });
        if (!state.challenge) {
            state.settings = { ...finalSettings };
            store.set(KEYS.settings, state.settings);
        }
        renderFinalSettings();
    }

    function finishGame(game) {
        game.phase = "final";
        finalSettings = { ...game.settings };
        setHidden("final-settings", true);
        showFinalScreen();
        setHidden("final-standings", true);
        setHidden("final-rating", false);
        setHidden("share-btn", false);
        $("final-title").textContent = t("final.title");
        $("play-again-label").textContent = t("final.again");
        $("play-again-btn").disabled = false;

        const stats = loadStats();
        const previousBest = stats.best;
        stats.games += 1;
        if (game.total > stats.best) stats.best = game.total;
        if (game.kind === "daily") {
            const key = Core.dailyKey();
            stats.daily[key] = Math.max(stats.daily[key] || 0, game.total);
        }
        store.set(KEYS.stats, stats);

        countUp($("final-score-display"), game.total, 1000);
        $("final-rating").textContent = t(Core.ratingFor(game.total));

        const record = $("final-record");
        if (game.total > previousBest && previousBest > 0) {
            record.textContent = t("record.new", { score: fmt(previousBest) });
            record.hidden = false;
        } else if (game.total === previousBest && previousBest > 0) {
            record.textContent = t("record.tied");
            record.hidden = false;
        } else {
            record.hidden = true;
        }

        if (game.total > 15000) burst(70);

        const me = WG.themeColors().me;
        renderRoundList(game.rounds.map((r) => ({
            loc: r.actual,
            lines: [{ points: r.points, mine: true }],
            dist: r.guess ? r.dist : null
        })));
        requestAnimationFrame(() => drawFinalMap(game.rounds.map((r) => ({
            loc: r.actual,
            guesses: r.guess ? [{ lat: r.guess.lat, lng: r.guess.lng, color: me }] : []
        }))));
    }

    /** rows: [{ loc, dist (km sau null), lines: [{ points, mine, color }] }] */
    function renderRoundList(rows) {
        const list = $("round-list");
        list.textContent = "";
        rows.forEach((row, i) => {
            const li = document.createElement("li");
            li.className = "round-row";

            const num = document.createElement("span");
            num.className = "round-num";
            num.textContent = String(i + 1);

            const place = document.createElement("div");
            place.className = "round-place";
            const name = document.createElement("strong");
            name.textContent = placeLabel(row.loc);
            const dist = document.createElement("small");
            dist.textContent = row.dist === null ? t("result.noGuess") : Core.formatDistance(row.dist, I18n.locale());
            const bar = document.createElement("div");
            bar.className = "round-bar";
            const fill = document.createElement("span");
            const mine = row.lines.find((l) => l.mine) || row.lines[0];
            fill.style.width = (mine.points / Core.MAX_SCORE) * 100 + "%";
            bar.appendChild(fill);
            place.append(name, dist, bar);

            const pts = document.createElement("span");
            pts.className = "round-pts";
            row.lines.forEach((l) => {
                const line = document.createElement("span");
                line.className = l.mine ? "me" : "them";
                if (!l.mine && l.color) line.style.color = l.color;
                line.textContent = fmt(l.points);
                pts.appendChild(line);
            });

            li.append(num, place, pts);
            list.appendChild(li);
        });
    }

    /** rows: [{ loc, guesses: [{lat, lng, color}] }] */
    let finalOverlays = [];
    function drawFinalMap(rows) {
        const el = $("final-map");
        if (!maps.final) {
            maps.final = new maps.Map(el, G.mapOptions({ center: { lat: 20, lng: 0 }, zoom: 2, gestureHandling: "cooperative" }));
        } else {
            maps.event.trigger(maps.final, "resize");
        }
        G.applyMinZoom(maps.final, el);
        finalOverlays = clearOverlays(finalOverlays);
        const bounds = new maps.LatLngBounds();
        rows.forEach((row) => {
            const target = { lat: row.loc.lat, lng: row.loc.lng };
            finalOverlays.push(new maps.Marker({ map: maps.final, position: target, icon: G.flagIcon() }));
            bounds.extend(target);
            row.guesses.forEach((g) => {
                const pos = { lat: g.lat, lng: g.lng };
                finalOverlays.push(new maps.Marker({ map: maps.final, position: pos, icon: G.pinIcon(g.color) }));
                finalOverlays.push(G.dashedLine(maps.final, target, pos, g.color));
                bounds.extend(pos);
            });
        });
        maps.final.fitBounds(bounds, 40);
    }

    function shareChallenge() {
        const game = state.game;
        if (!game || game.mp) return;
        const base = window.location.href.split(/[?#]/)[0];
        WG.copyText(Core.buildChallengeUrl(base, game.seed, game.settings), t("share.done"), t("share.prompt"));
    }

    // ============================================================
    // Multiplayer: starea jocului primită de la server
    // ============================================================

    function roomPlayers() {
        return (state.room && state.room.players) || [];
    }

    function infoFor(id) {
        const players = roomPlayers();
        const index = players.findIndex((p) => p.id === id);
        const p = players[index];
        const isMe = id === myId();
        // Culoarea unui adversar: a câta „altă" persoană e în cameră.
        const othersBefore = players.slice(0, Math.max(index, 0)).filter((x) => x.id !== myId()).length;
        return { id, name: p ? p.name : "?", isMe, color: WG.playerColor(othersBefore, isMe), connected: p ? p.connected : false, total: p ? p.total : 0 };
    }

    function renderMpBar() {
        const game = state.game;
        const bar = $("mp-bar");
        if (!game || !game.mp) { bar.hidden = true; setHidden("duel-bar", true); return; }
        if (game.settings.hp > 0) { bar.hidden = true; renderDuelBar(game); return; }
        setHidden("duel-bar", true);
        bar.hidden = false;
        bar.textContent = "";
        roomPlayers().forEach((p) => {
            const info = infoFor(p.id);
            const li = document.createElement("li");
            const guessed = Boolean(game.mp.guessed[p.id]) || (info.isMe && game.phase === "submitted");
            if (guessed) li.className = "done";
            if (!p.connected) li.className += " off";
            const dot = document.createElement("i");
            dot.className = "dot";
            dot.style.setProperty("--c", info.color);
            const name = document.createElement("span");
            name.textContent = info.isMe ? t("ui.you") : info.name;
            const hpMode = game.settings.hp > 0;
            const score = document.createElement("b");
            score.textContent = hpMode ? fmt(p.hp || 0) + " " + t("hp.unit") : fmt(p.total || 0);
            const st = document.createElement("span");
            st.className = "state";
            st.textContent = !p.connected ? t("mp.offline") : (game.phase === "playing" || game.phase === "submitted") ? (guessed ? "✓ " + t("mp.guessed") : t("mp.thinking")) : "";
            if (hpMode) {
                const hpbar = document.createElement("span");
                hpbar.className = "hpbar";
                hpbar.style.setProperty("--c", info.color);
                const fill = document.createElement("i");
                fill.style.width = Math.max(0, Math.min(100, ((p.hp || 0) / game.settings.hp) * 100)) + "%";
                hpbar.appendChild(fill);
                li.append(dot, name, hpbar, score, st);
            } else {
                li.append(dot, name, score, st);
            }
            bar.appendChild(li);
        });
    }

    // ---------- duel cu viață: jucătorii în colțuri, bare de viață, animație de daune ----------

    const hpPercent = (hp, max) => Math.max(0, Math.min(100, (hp / max) * 100));

    function makeDuelCard(info, hp, max, right) {
        const card = document.createElement("div");
        card.className = "duel-card" + (right ? " right" : "");
        card.dataset.id = info.id;
        card.style.setProperty("--c", info.color);
        const name = document.createElement("div");
        name.className = "dc-name";
        const label = document.createElement("span");
        label.textContent = info.name;
        const state = document.createElement("span");
        state.className = "dc-state";
        name.append(label, state);
        const hpRow = document.createElement("div");
        hpRow.className = "dc-hp";
        const num = document.createElement("span");
        num.className = "dc-num";
        num.textContent = fmt(hp);
        const unit = document.createElement("small");
        unit.textContent = t("hp.unit");
        hpRow.append(num, unit);
        const bar = document.createElement("div");
        bar.className = "dc-bar";
        const fill = document.createElement("i");
        fill.style.width = hpPercent(hp, max) + "%";
        bar.appendChild(fill);
        const dmg = document.createElement("div");
        dmg.className = "dc-dmg";
        card.append(name, hpRow, bar, dmg);
        return card;
    }

    /** Tu în stânga, adversarii în dreapta. */
    function layoutCards(container, cards) {
        container.textContent = "";
        const left = document.createElement("div");
        left.className = "duel-side";
        const right = document.createElement("div");
        right.className = "duel-side";
        cards.forEach(({ info, card }) => (info.isMe ? left : right).appendChild(card));
        container.append(left, right);
    }

    function renderDmgBadge(game) {
        const badge = $("dmg-badge");
        const show = Boolean(game.mp && game.settings.hp > 0);
        badge.hidden = !show;
        if (show) badge.textContent = t("duel.dmg", { m: game.mp.dmgMult || 1 });
    }

    function renderDuelBar(game) {
        const el = $("duel-bar");
        el.hidden = false;
        const max = game.settings.hp;
        const cards = roomPlayers().map((p) => {
            const info = infoFor(p.id);
            const card = makeDuelCard(info, p.hp || 0, max, !info.isMe);
            const guessed = Boolean(game.mp.guessed[p.id]) || (info.isMe && game.phase === "submitted");
            if (guessed) card.classList.add("done");
            if (!p.connected) card.classList.add("off");
            const playing = game.phase === "playing" || game.phase === "submitted";
            card.querySelector(".dc-state").textContent = !p.connected ? t("mp.offline") : playing ? (guessed ? "✓ " + t("mp.guessed") : t("mp.thinking")) : "";
            return { info, card };
        });
        layoutCards(el, cards);
        renderDmgBadge(game);
    }

    /** La rezultat: viața dinainte de rundă, apoi daunele cu multiplicator: popup, scuturare, bara scade. */
    function animateDuelResult(game, msg) {
        const el = $("result-duel");
        el.hidden = false;
        const max = game.settings.hp;
        const entries = msg.results.map((r) => {
            const info = infoFor(r.id);
            const before = r.hp + r.damage;
            return { info, r, before, card: makeDuelCard(info, before, max, !info.isMe) };
        });
        layoutCards(el, entries);
        setTimeout(() => {
            entries.forEach(({ r, before, card }) => {
                card.querySelector(".dc-bar i").style.width = hpPercent(r.hp, max) + "%";
                if (r.damage <= 0) return;
                card.classList.add("hit");
                const pop = card.querySelector(".dc-dmg");
                pop.textContent = "−" + fmt(r.damage);
                const tag = document.createElement("small");
                tag.textContent = "×" + msg.dmgMult;
                pop.appendChild(tag);
                pop.classList.add("show");
                const num = card.querySelector(".dc-num");
                const start = performance.now();
                const frame = (now) => {
                    const p = Math.min(1, (now - start) / 1000);
                    num.textContent = fmt(Math.round(before - (before - r.hp) * (1 - Math.pow(1 - p, 3))));
                    if (p < 1) requestAnimationFrame(frame);
                };
                requestAnimationFrame(frame);
            });
        }, 700);
    }

    function mpStart(msg) {
        const existing = state.game;
        if (existing && existing.mp && existing.seed === msg.seed) return; // aceeași partidă (reconectare)
        abort();
        const game = newGame({
            kind: "multi",
            seed: msg.seed,
            settings: msg.settings,
            mp: { locs: {}, proposed: {}, guessed: {}, nextReady: {}, graceTimer: null, lastGuesser: null, roundStarted: 0 }
        });
        state.game = game;
        setHidden("final-screen", true);
        enterGameScreen(game);
        renderMpBar();
        WG.showLoader(t("mp.waitLoc"));
    }

    function mpRound(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        if (game.mp.roundStarted === msg.n) return; // același mesaj primit din nou după reconectare
        game.mp.roundStarted = msg.n;
        game.mp.dmgMult = msg.dmgMult || 1;
        game.round = msg.n;
        game.phase = "loading";
        game.mp.guessed = {};
        game.mp.nextReady = {};
        resetRoundUi(game);
        renderMpBar();
        WG.showLoader(t("mp.waitLoc"));
        mpPropose(game, msg.n);
    }

    /** Căutăm o locație și o propunem serverului. Prima propunere primită de server câștigă pentru toți. */
    async function mpPropose(game, n) {
        if (n > Core.maxRounds(game.settings) || game.mp.proposed[n]) return;
        game.mp.proposed[n] = true;
        for (let attempt = 0; attempt < 3; attempt++) {
            if (state.game !== game) return;
            if (game.mp.locs[n]) return; // locația a sosit deja de la celălalt jucător
            try {
                const loc = await locationForRound(game, n - 1);
                if (state.game !== game) return;
                Net.send({ t: "loc", n, loc });
                return;
            } catch (err) {
                if (state.game !== game || (err && err.message === "cancelled")) return;
                bumpAttempts(game, n - 1);
            }
        }
        game.mp.proposed[n] = false;
        if (n === game.round && !game.mp.locs[n] && state.game === game) {
            WG.showLoaderError(t("err.coverage"), () => { WG.showLoader(t("mp.waitLoc")); mpPropose(game, n); }, true);
        }
    }

    async function waitForPano(pano, timeoutMs) {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
            if (maps.pano && maps.pano.getPano() === pano && maps.pano.getStatus() === "OK") return;
            await sleep(150);
        }
    }

    function mpLoc(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        game.mp.locs[msg.n] = msg.loc;
        if (msg.n !== game.round) return;
        if (game.current && game.current.pano === msg.loc.pano) return; // duplicat
        showPanorama(game, msg.loc);
        WG.showLoader(t("mp.waitOthers"));
        waitForPano(msg.loc.pano, 7000).then(() => {
            if (state.game === game && game.round === msg.n) Net.send({ t: "ready", n: msg.n });
        });
    }

    function mpGo(msg) {
        const game = state.game;
        if (!game || !game.mp || msg.n !== game.round || !game.current) return;
        WG.hideLoader();
        game.phase = "playing";
        startTimer(game, msg.durationMs);
        beginFlash(game);
        renderMpBar();
        mpPropose(game, game.round + 1); // pregătim runda următoare cât timp joci
    }

    function mpGuessed(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        if (msg.self) {
            game.phase = "submitted";
            clearTimer();
            renderGuessButton(false, true);
        } else {
            game.mp.guessed[msg.id] = true;
            game.mp.lastGuesser = msg.id;
        }
        renderMpBar();
    }

    function stopGrace() {
        const game = state.game;
        if (game && game.mp && game.mp.graceTimer) {
            clearInterval(game.mp.graceTimer);
            game.mp.graceTimer = null;
        }
        setHidden("grace-banner", true);
    }

    function mpGrace(msg) {
        const game = state.game;
        if (!game || !game.mp || game.phase !== "playing") return;
        stopGrace();
        const end = Date.now() + msg.ms;
        const name = infoFor(game.mp.lastGuesser).name;
        const render = () => {
            const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            $("grace-text").textContent = t("grace.text", { name, s });
            if (s <= 0 && game.phase === "playing") submitGuess(true);
        };
        setHidden("grace-banner", false);
        render();
        game.mp.graceTimer = setInterval(render, 250);
    }

    function mpSubmit(game) {
        game.phase = "submitted";
        stopGrace();
        if (game.guess) Net.send({ t: "guess", n: game.round, lat: game.guess.lat, lng: game.guess.lng });
        else Net.send({ t: "guess", n: game.round, none: true });
        renderGuessButton(false, true);
        renderMpBar();
    }

    function mpResult(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        clearTimer();
        stopGrace();
        game.phase = "result";
        game.round = msg.n;
        game.mp.nextReady = {};
        const mine = msg.results.find((r) => r.id === myId()) || { points: 0, dist: 0, none: true };
        game.total = msg.totals[myId()] || 0;
        $("total-score").textContent = fmt(game.total);
        renderHud(game);
        renderMpBar();

        const players = msg.results.map((r) => {
            const info = infoFor(r.id);
            return { ...r, isMe: info.isMe, color: info.color, total: msg.totals[r.id] || 0 };
        });
        players.sort((a, b) => b.points - a.points);
        showResultPanel({
            round: msg.n,
            total: game.total,
            points: mine.points,
            dist: mine.dist,
            hasGuess: !mine.none,
            loc: msg.loc,
            last: msg.last,
            hpMode: Boolean(msg.hpMode),
            mult: game.settings.mult,
            players
        });
        drawResultMap(msg.loc, players.filter((p) => !p.none).map((p) => ({ lat: p.lat, lng: p.lng, color: p.color })));
        if (msg.hpMode) animateDuelResult(game, msg);
        else setHidden("result-duel", true);
        if (mine.points >= 4000) burst(40);
        renderNextStatus();
    }

    function renderNextStatus() {
        const game = state.game;
        if (!game || !game.mp || game.phase !== "result") return;
        const waiting = roomPlayers().filter((p) => p.connected && !game.mp.nextReady[p.id]).map((p) => infoFor(p.id).name);
        const iAmReady = Boolean(game.mp.nextReady[myId()]);
        $("next-status").textContent = iAmReady && waiting.length ? t("next.waiting", { names: waiting.join(", ") }) : "";
    }

    function mpNextReady(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        game.mp.nextReady[msg.id] = true;
        renderNextStatus();
    }

    function mpFinal(msg) {
        const game = state.game;
        if (!game || !game.mp) return;
        clearTimer();
        stopGrace();
        WG.hideLoader();
        game.phase = "final";
        game.mp.rematch = {};
        setHidden("final-settings", true);
        showFinalScreen();

        const mineEntry = msg.players.find((p) => p.id === myId());
        const winner = msg.winnerId ? msg.players.find((p) => p.id === msg.winnerId) : null;
        const iWon = msg.winnerId === myId();
        $("final-title").textContent = msg.winnerId === null ? t("final.draw") : iWon ? t("final.win") : t("final.lose", { name: winner ? winner.name : "?" });
        countUp($("final-score-display"), mineEntry ? (msg.hpMode ? mineEntry.hp : mineEntry.total) : 0, 1000);
        setHidden("final-rating", true);
        setHidden("final-record", true);
        setHidden("share-btn", true);
        $("play-again-label").textContent = t("final.rematch");
        $("play-again-btn").disabled = false;
        if (iWon) burst(80);

        const list = $("final-standings");
        list.textContent = "";
        list.hidden = false;
        msg.players.forEach((p, i) => {
            const info = infoFor(p.id);
            const li = document.createElement("li");
            if (p.id === msg.winnerId) li.className = "win";
            const pos = document.createElement("span");
            pos.className = "pos";
            pos.textContent = String(i + 1);
            const dot = document.createElement("i");
            dot.className = "dot";
            dot.style.cssText = "width:10px;height:10px;border-radius:50%;background:" + info.color;
            const name = document.createElement("span");
            name.className = "pname";
            name.textContent = info.isMe ? t("ui.you") + " (" + p.name + ")" : p.name;
            const score = document.createElement("span");
            score.className = "score";
            score.textContent = msg.hpMode ? fmt(p.hp) + " " + t("hp.unit") : fmt(p.total);
            li.append(pos, dot, name, score);
            if (p.id === msg.winnerId) {
                const crown = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                crown.setAttribute("class", "icon crown");
                const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
                use.setAttribute("href", "#i-crown");
                crown.appendChild(use);
                li.appendChild(crown);
            }
            list.appendChild(li);
        });

        const others = msg.players.filter((p) => p.id !== myId());
        renderRoundList(msg.rounds.map((round) => {
            const my = round.results.find((r) => r.id === myId());
            const lines = [{ points: my ? my.points : 0, mine: true }];
            others.forEach((o) => {
                const r = round.results.find((x) => x.id === o.id);
                lines.push({ points: r ? r.points : 0, mine: false, color: infoFor(o.id).color });
            });
            return { loc: round.loc, dist: my && !my.none ? my.dist : null, lines };
        }));
        requestAnimationFrame(() => drawFinalMap(msg.rounds.map((round) => ({
            loc: round.loc,
            guesses: round.results.filter((r) => !r.none).map((r) => ({ lat: r.lat, lng: r.lng, color: infoFor(r.id).color }))
        }))));
    }

    function mpRematch(msg) {
        const game = state.game;
        if (!game || !game.mp || game.phase !== "final") return;
        if (msg.id === myId()) {
            $("play-again-label").textContent = t("final.rematchWait");
            $("play-again-btn").disabled = true;
        }
    }

    function mpRematchReset() {
        const game = state.game;
        if (!game || !game.mp || game.phase !== "final") return;
        $("play-again-label").textContent = t("final.rematch");
        $("play-again-btn").disabled = false;
    }

    function bindNet() {
        Net.on("rematchReset", mpRematchReset);
        Net.on("game", mpStart);
        Net.on("round", mpRound);
        Net.on("loc", mpLoc);
        Net.on("go", mpGo);
        Net.on("guessed", mpGuessed);
        Net.on("grace", mpGrace);
        Net.on("result", mpResult);
        Net.on("nextReady", mpNextReady);
        Net.on("final", mpFinal);
        Net.on("rematch", mpRematch);
        // lobby.js își actualizează state.room în propriul handler; așteptăm să termine înainte să redesenăm.
        Net.on("room", () => {
            Promise.resolve().then(() => {
                if (state.game && state.game.mp) { renderMpBar(); renderNextStatus(); }
                if (!$("final-settings").hidden) renderFinalSettings();
            });
        });
    }

    // ============================================================
    // Evenimente
    // ============================================================

    function bind() {
        setupCompass();
        guessPanelUi.bind();
        bindNet();

        $("submit-guess-btn").addEventListener("click", () => submitGuess(false));
        $("next-round-btn").addEventListener("click", nextRound);
        $("expand-btn").addEventListener("click", () => setExpanded(!$("guess-panel").classList.contains("expanded")));
        $("quit-btn").addEventListener("click", () => {
            const game = state.game;
            if (game && game.mp) {
                if (confirm(t("confirm.quitMp"))) WG.leaveToMenu();
            } else if (confirm(t("confirm.quit"))) {
                WG.leaveToMenu();
            }
        });

        $("spawn-btn").addEventListener("click", goToSpawn);
        $("checkpoint-btn").addEventListener("click", setCheckpoint);
        $("rollback-btn").addEventListener("click", rollbackToCheckpoint);
        $("compass").addEventListener("click", faceNorth);

        $("play-again-btn").addEventListener("click", () => {
            const game = state.game;
            if (game && game.mp) {
                Net.send({ t: "rematch" });
            } else {
                startGame("free", finalSettings || (game ? game.settings : state.settings));
            }
        });
        $("share-btn").addEventListener("click", shareChallenge);
        WG.fillPackSelect($("final-pack"));
        WG.bindSettingsControls(FINAL_IDS, changeFinalSettings);
        $("final-settings-btn").addEventListener("click", () => {
            const panel = $("final-settings");
            panel.hidden = !panel.hidden;
            if (!panel.hidden) renderFinalSettings();
        });
        $("to-menu-btn").addEventListener("click", () => WG.leaveToMenu());

        $("retry-btn").addEventListener("click", () => {
            WG.hideLoader();
            if (state.retryHandler) state.retryHandler();
        });
        $("error-menu-btn").addEventListener("click", () => WG.leaveToMenu());

        document.addEventListener("keydown", (e) => {
            if (e.target && e.target.closest && e.target.closest("input, textarea, select")) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const game = state.game;
            if (!game) return;
            if (e.code === "Space" && game.phase === "playing" && game.guess) {
                e.preventDefault();
                submitGuess(false);
            } else if (e.key === "Enter" && game.phase === "result") {
                nextRound();
            } else if (game.phase === "playing") {
                const key = e.key.toLowerCase();
                if (key === "c") setCheckpoint();
                else if (key === "v") rollbackToCheckpoint();
                else if (key === "r") goToSpawn();
            }
        });

        window.addEventListener("resize", () => {
            if (maps.guess) G.applyMinZoom(maps.guess, $("guess-map"));
            if (maps.result && !$("round-summary").hidden) G.applyMinZoom(maps.result, $("result-map"));
        });
    }

    function onLanguageChange() {
        WG.refreshPackSelect($("final-pack"));
        if (!$("final-settings").hidden) renderFinalSettings();
        updateCompassLabels();
        $("spawn-btn").title = t("nav.spawnTip");
        $("checkpoint-btn").title = t("nav.checkpointTip");
        $("rollback-btn").title = t("nav.rollbackTip");
        const game = state.game;
        renderGuessButton(Boolean(game && game.guess), Boolean(game && game.phase === "submitted"));
        setExpanded($("guess-panel").classList.contains("expanded"));
        renderMpBar();
    }

    WG.game = { bind, startGame, abort, onLanguageChange, setExpanded, loadStats };
})();
