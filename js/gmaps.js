/*
 * Integrarea cu Google Maps: încărcarea API-ului, opțiuni de hartă, pini și căutarea locațiilor Street View.
 */
(function () {
    "use strict";

    const WG = window.WG;
    const Core = window.WGCore;
    const { sleep } = WG;
    const maps = WG.maps;
    const CONFIG = window.WG_CONFIG || {};

    // Încărcătorul oficial Google pentru importLibrary.
    function injectGoogleLoader(apiKey) {
        (g=>{var h,a,k,p="The Google Maps JavaScript API",c="google",l="importLibrary",q="__ib__",m=document,b=window;b=b[c]||(b[c]={});var d=b.maps||(b.maps={}),r=new Set,e=new URLSearchParams,u=()=>h||(h=new Promise(async(f,n)=>{await (a=m.createElement("script"));e.set("libraries",[...r]+"");for(k in g)e.set(k.replace(/[A-Z]/g,t=>"_"+t[0].toLowerCase()),g[k]);e.set("callback",c+".maps."+q);a.src=`https://maps.${c}apis.com/maps/api/js?`+e;d[q]=f;a.onerror=()=>h=n(Error(p+" could not load."));a.nonce=m.querySelector("script[nonce]")?.nonce||"";m.head.append(a)}));d[l]?console.warn(p+" only loads once. Ignoring:",g):d[l]=(f,...n)=>r.add(f)&&u().then(()=>d[l](f,...n))})({
            key: apiKey,
            v: "weekly"
        });
    }

    function bootstrap(apiKey) {
        if (CONFIG.mock) {
            // Mod de dezvoltare fără cheie: un Google Maps simulat (vezi tests/mock-maps.js).
            return new Promise((resolve, reject) => {
                const s = document.createElement("script");
                s.src = "tests/mock-maps.js";
                s.onload = resolve;
                s.onerror = () => reject(new Error("mock-maps.js lipsește"));
                document.head.append(s);
            });
        }
        injectGoogleLoader(apiKey);
        return Promise.resolve();
    }

    async function load(apiKey) {
        await bootstrap(apiKey);
        const [mapsLib, coreLib, svLib, markerLib] = await Promise.all([
            google.maps.importLibrary("maps"),
            google.maps.importLibrary("core"),
            google.maps.importLibrary("streetView"),
            google.maps.importLibrary("marker")
        ]);
        maps.Map = mapsLib.Map || google.maps.Map;
        maps.Polyline = mapsLib.Polyline || google.maps.Polyline;
        maps.LatLngBounds = coreLib.LatLngBounds || google.maps.LatLngBounds;
        maps.Size = coreLib.Size || google.maps.Size;
        maps.Point = coreLib.Point || google.maps.Point;
        maps.event = coreLib.event || google.maps.event;
        maps.Marker = markerLib.Marker || google.maps.Marker;
        maps.StreetViewPanorama = svLib.StreetViewPanorama || google.maps.StreetViewPanorama;
        maps.sv = new (svLib.StreetViewService || google.maps.StreetViewService)();
        const source = svLib.StreetViewSource || google.maps.StreetViewSource || {};
        const preference = svLib.StreetViewPreference || google.maps.StreetViewPreference || {};
        maps.SOURCE_OUTDOOR = source.OUTDOOR || "outdoor";
        maps.PREF_NEAREST = preference.NEAREST || "nearest";
    }

    // ---------- opțiuni de hartă ----------

    // Limitele lumii: fără zone gri sub Antarctica sau în stânga/dreapta (harta nu se mai repetă).
    const WORLD_BOUNDS = { north: 80, south: -60, west: -180, east: 180 };
    const MERC = (latDeg) => Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
    const BOUNDS_HEIGHT_FRACTION = (MERC(WORLD_BOUNDS.north) - MERC(WORLD_BOUNDS.south)) / (2 * Math.PI);

    function mapOptions(extra) {
        return Object.assign({
            disableDefaultUI: true,
            zoomControl: true,
            clickableIcons: false,
            mapTypeId: "roadmap",
            gestureHandling: "greedy",
            keyboardShortcuts: false,
            minZoom: 2,
            restriction: { latLngBounds: WORLD_BOUNDS, strictBounds: true }
        }, extra || {});
    }

    /** Nivelul minim de zoom la care harta încă umple containerul fără margini goale. */
    function applyMinZoom(map, container) {
        if (!map || !container) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (!w || !h) return;
        const zw = Math.log2(w / 256);
        const zh = Math.log2(h / (256 * BOUNDS_HEIGHT_FRACTION));
        map.setOptions({ minZoom: Math.max(2, Math.ceil(Math.max(zw, zh))) });
    }

    // ---------- pini ----------

    const iconCache = {};

    function svgIcon(svg, width, height, anchorX, anchorY) {
        return {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
            scaledSize: new maps.Size(width, height),
            anchor: new maps.Point(anchorX, anchorY)
        };
    }

    /** Pin pentru ghicirea unui jucător, în culoarea lui. */
    function pinIcon(color) {
        const key = "pin" + color;
        if (!iconCache[key]) {
            const svg =
                '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="50" viewBox="0 0 38 50">' +
                '<ellipse cx="19" cy="47" rx="8" ry="2.6" fill="#000" opacity=".3"/>' +
                '<path d="M19 2C10.2 2 3 9 3 17.6 3 29.6 19 46 19 46s16-16.4 16-28.4C35 9 27.8 2 19 2z" fill="' + color + '" stroke="#fff" stroke-width="3"/>' +
                '<circle cx="19" cy="17.5" r="6.5" fill="#fff"/></svg>';
            iconCache[key] = svgIcon(svg, 38, 50, 19, 46);
        }
        return iconCache[key];
    }

    /** Steag cu carouri pentru locația reală. */
    function flagIcon() {
        if (!iconCache.flag) {
            let squares = "";
            for (let row = 0; row < 3; row++) {
                for (let col = 0; col < 4; col++) {
                    if ((row + col) % 2 === 0) {
                        squares += '<rect x="' + (12 + col * 5.5) + '" y="' + (7 + row * 5.33) + '" width="5.5" height="5.33" fill="#1b1040"/>';
                    }
                }
            }
            const svg =
                '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="52" viewBox="0 0 40 52">' +
                '<ellipse cx="10" cy="49" rx="8" ry="2.4" fill="#000" opacity=".3"/>' +
                '<rect x="8.5" y="5" width="3.4" height="42" rx="1.7" fill="#fff"/>' +
                '<rect x="12" y="7" width="22" height="16" fill="#fff"/>' + squares +
                '<rect x="12" y="7" width="22" height="16" fill="none" stroke="#ffc83d" stroke-width="2.2"/>' +
                '<circle cx="10.2" cy="46.5" r="4.2" fill="#ffc83d" stroke="#fff" stroke-width="2"/></svg>';
            iconCache.flag = svgIcon(svg, 40, 52, 10, 47);
        }
        return iconCache.flag;
    }

    function dashedLine(map, a, b, color) {
        return new maps.Polyline({
            map,
            path: [a, b],
            geodesic: true,
            strokeOpacity: 0,
            icons: [{
                icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: color, scale: 3.2 },
                offset: "0",
                repeat: "14px"
            }]
        });
    }

    // ---------- căutarea unei locații Street View ----------

    const BATCH = 3;          // câți candidați verificăm în paralel
    const MAX_BATCHES = 16;   // în total cel mult 48 de verificări per rundă
    const RELAX_AFTER = 8;    // după atâtea runde de căutare relaxăm regulile de varietate

    function probe(cand) {
        return new Promise((resolve) => {
            let finished = false;
            const done = (value) => { if (!finished) { finished = true; resolve(value); } };
            const timer = setTimeout(() => done({ error: "TIMEOUT" }), 9000);
            try {
                maps.sv.getPanorama({
                    location: { lat: cand.lat, lng: cand.lng },
                    radius: cand.radius,
                    source: maps.SOURCE_OUTDOOR,
                    preference: maps.PREF_NEAREST // cea mai apropiată, nu „cea mai bună”: așa nu ajungem mereu în aceleași locuri
                }, (data, status) => {
                    clearTimeout(timer);
                    if (status === "OK" && data && data.location && data.location.pano) {
                        const ll = data.location.latLng;
                        const lat = ll.lat();
                        const lng = ll.lng();
                        const official = /google/i.test(data.copyright || "");
                        // Trebuie să fie panoramă oficială și să cadă în țara așteptată (nu în cea vecină).
                        // Hărțile cu locuri alese una câte una (cand.place) nu au zone de țară de verificat.
                        if (!official || (!cand.place && !Core.inCountry(cand.country, lat, lng))) { done({}); return; }
                        const loc = { pano: data.location.pano, lat, lng, country: cand.country };
                        if (cand.place) loc.place = cand.place;
                        done({ ok: true, loc });
                    } else if (status === "ZERO_RESULTS") {
                        done({});
                    } else {
                        done({ error: status || "UNKNOWN_ERROR" });
                    }
                });
            } catch (e) {
                clearTimeout(timer);
                done({ error: "EXCEPTION" });
            }
        });
    }

    function accept(ctx, loc, relaxed) {
        const { pack } = ctx;
        if (ctx.usedPanos.includes(loc.pano)) return false;
        if (loc.place && ctx.usedPlaces.includes(loc.place)) return false;
        if (pack.avoidKm && !Core.farFromAll(loc, Core.CITY_POINTS, relaxed ? pack.avoidKm / 2.5 : pack.avoidKm)) return false; // rural: departe de orașe
        if (!relaxed && pack.countries.length >= 8 && ctx.usedCountries.includes(loc.country)) return false;
        if (!Core.farFromAll(loc, ctx.usedLocs, relaxed ? pack.sepKm / 3 : pack.sepKm)) return false;
        if (ctx.history && !relaxed && !pack.places && !Core.farFromAll(loc, ctx.history, Math.max(2, pack.sepKm / 2))) return false;
        return true;
    }

    /**
     * Caută o panoramă oficială Google. Alege puncte la întâmplare în țări (nu orașe), ia cea mai apropiată
     * panoramă și respinge locurile deja văzute. Nu există locație de rezervă: dacă nu găsește nimic,
     * aruncă o eroare clară și jucătorul poate reîncerca.
     * ctx: { pack, seed, roundIndex, attemptBase, avoid, usedLocs, usedCountries, usedPanos, usedPlaces, history, isCancelled }
     */
    async function findLocation(ctx) {
        let consecutiveErrors = 0;
        let lastStatus = "";
        for (let b = 0; b < MAX_BATCHES; b++) {
            if (ctx.isCancelled()) throw new Error("cancelled");
            const relaxed = b >= RELAX_AFTER;
            const cands = Core.candidatesForRound(ctx.pack, ctx.seed, ctx.roundIndex, ctx.attemptBase + b, BATCH, relaxed ? [] : ctx.avoid);
            const results = await Promise.all(cands.map(probe));
            if (ctx.isCancelled()) throw new Error("cancelled");

            for (const r of results) {
                if (r.ok && accept(ctx, r.loc, relaxed)) return r.loc;
            }

            if (results.every((r) => r.error)) {
                // Toate cererile au dat eroare (limită de cereri, rețea): așteptăm tot mai mult.
                consecutiveErrors++;
                lastStatus = results[0].error;
                if (consecutiveErrors >= 6) throw new Error("api:" + lastStatus);
                await sleep(400 * consecutiveErrors);
            } else {
                consecutiveErrors = 0;
                await sleep(60);
            }
        }
        throw new Error("coverage");
    }

    WG.gmaps = { load, mapOptions, applyMinZoom, pinIcon, flagIcon, dashedLine, findLocation, ATTEMPT_STEP: MAX_BATCHES };
})();
