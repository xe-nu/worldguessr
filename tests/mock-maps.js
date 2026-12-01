/*
 * Google Maps simulat, doar pentru dezvoltare și teste în browser fără cheie API.
 * Pornește serverul cu WG_MOCK=1 (vezi README). Nu desenează hărți reale: arată o grilă simplă
 * unde pinii cad la locul lor, iar „Street View" e o pagină colorată cu id-ul panoramei.
 */
(function () {
    "use strict";

    const pointOf = (p) => (typeof p.lat === "function" ? { lat: p.lat(), lng: p.lng() } : p);
    const latLng = (lat, lng) => ({ lat: () => lat, lng: () => lng });

    class Evented {
        constructor() { this._l = {}; }
        addListener(name, fn) {
            (this._l[name] = this._l[name] || []).push(fn);
            return { remove: () => { this._l[name] = this._l[name].filter((f) => f !== fn); } };
        }
        _emit(name, arg) { (this._l[name] || []).forEach((f) => f(arg)); }
    }

    const event = {
        trigger(obj, name, arg) { if (obj && obj._emit) obj._emit(name, arg); }
    };

    class Map extends Evented {
        constructor(el, opts) {
            super();
            this.el = el;
            this.opts = opts || {};
            this.center = this.opts.center || { lat: 0, lng: 0 };
            this.zoom = this.opts.zoom || 2;
            this.markers = new Set();
            this.polylines = new Set();
            el.style.background = "linear-gradient(#2b4a63, #1f3a52)";
            if (getComputedStyle(el).position === "static") el.style.position = "relative";
            this.layer = document.createElement("div");
            this.layer.style.cssText = "position:absolute;inset:0;overflow:hidden;cursor:crosshair";
            // grilă de paralele și meridiane
            for (let i = 1; i < 12; i++) {
                const v = document.createElement("div");
                v.style.cssText = "position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.08);left:" + (i * 100) / 12 + "%";
                const h = document.createElement("div");
                h.style.cssText = "position:absolute;left:0;right:0;height:1px;background:rgba(255,255,255,.08);top:" + (i * 100) / 12 + "%";
                this.layer.append(v, h);
            }
            el.appendChild(this.layer);
            this.layer.addEventListener("click", (e) => {
                const r = this.layer.getBoundingClientRect();
                const lng = ((e.clientX - r.left) / r.width) * 360 - 180;
                const lat = 80 - ((e.clientY - r.top) / r.height) * 140;
                this._emit("click", { latLng: latLng(lat, lng) });
            });
        }
        setCenter(c) { this.center = pointOf(c); }
        setZoom(z) { this.zoom = z; }
        getZoom() { return this.zoom; }
        setOptions(o) { Object.assign(this.opts, o); }
        fitBounds() { /* nu face nimic în simulare */ }
        _redraw() {
            this.layer.querySelectorAll("[data-mk]").forEach((n) => n.remove());
            this.markers.forEach((m) => {
                if (!m._pos) return;
                const n = document.createElement("div");
                n.dataset.mk = "1";
                const flag = m._icon && /checker|rect/.test(decodeURIComponent(String(m._icon.url || "")).slice(0, 400)) && /1b1040/.test(decodeURIComponent(String(m._icon.url)));
                const color = (/fill%3D%22(%23[0-9a-fA-F]{6})%22%2F%3E%3Ccircle/.exec(String(m._icon && m._icon.url)) || [])[1];
                n.style.cssText = "position:absolute;width:14px;height:14px;border-radius:" + (flag ? "2px" : "50%") + ";border:2px solid #fff;transform:translate(-50%,-50%);background:" + (flag ? "#ffc83d" : (color ? decodeURIComponent(color) : "#ff5c93")) + ";left:" + ((m._pos.lng + 180) / 360) * 100 + "%;top:" + ((80 - m._pos.lat) / 140) * 100 + "%";
                this.layer.appendChild(n);
            });
        }
    }

    class Marker {
        constructor(o) {
            this._icon = o.icon;
            this._pos = o.position ? pointOf(o.position) : null;
            this._map = null;
            if (o.map) this.setMap(o.map);
        }
        setMap(map) {
            if (this._map) { this._map.markers.delete(this); this._map._redraw(); }
            this._map = map;
            if (map) { map.markers.add(this); map._redraw(); }
        }
        setPosition(p) { this._pos = pointOf(p); if (this._map) this._map._redraw(); }
        setIcon(i) { this._icon = i; if (this._map) this._map._redraw(); }
    }

    class Polyline {
        constructor(o) { this.setMap(o.map); }
        setMap(m) { this._map = m; }
    }

    class LatLngBounds {
        constructor() { this.pts = []; }
        extend(p) { this.pts.push(pointOf(p)); return this; }
    }

    let panoCounter = 0;
    class StreetViewPanorama extends Evented {
        constructor(el, opts) {
            super();
            this.el = el;
            this.pov = opts.pov || { heading: 0, pitch: 0 };
            this.zoom = opts.zoom || 0;
            this.status = "UNKNOWN";
            this.box = document.createElement("div");
            this.box.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:600 22px monospace;text-shadow:0 2px 6px #000;text-align:center;white-space:pre";
            el.appendChild(this.box);
            window.__pano = this;
            this.setPano(opts.pano);
        }
        setOptions(o) { this.opts = o; }
        setPano(id) {
            this.id = id;
            this.status = "UNKNOWN";
            const hue = [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
            this.box.style.background = "linear-gradient(160deg, hsl(" + hue + " 45% 35%), hsl(" + ((hue + 60) % 360) + " 50% 18%))";
            this.box.textContent = "STREET VIEW\n" + id;
            setTimeout(() => { this.status = "OK"; this._emit("pano_changed"); this._emit("status_changed"); }, 120);
        }
        getPano() { return this.id; }
        getStatus() { return this.status; }
        setPov(p) { this.pov = p; this._emit("pov_changed"); }
        getPov() { return this.pov; }
        setZoom(z) { this.zoom = z; }
        getZoom() { return this.zoom; }
    }

    class StreetViewService {
        getPanorama(req, cb) {
            const loc = pointOf(req.location);
            setTimeout(() => {
                const roll = Math.random();
                if (roll < 0.35) { cb(null, "ZERO_RESULTS"); return; }
                const lat = loc.lat + (Math.random() - 0.5) * 0.04;
                const lng = loc.lng + (Math.random() - 0.5) * 0.04;
                const official = roll > 0.42;
                panoCounter++;
                cb({
                    location: { pano: "MOCK_" + lat.toFixed(3).replace(/[.-]/g, "_") + "_" + lng.toFixed(3).replace(/[.-]/g, "_"), latLng: latLng(lat, lng) },
                    copyright: official ? "© 2025 Google" : "© Photographer"
                }, "OK");
            }, 40 + Math.random() * 80);
        }
    }

    const libs = {
        maps: { Map, Polyline },
        core: { LatLngBounds, Size: function (w, h) { this.w = w; this.h = h; }, Point: function (x, y) { this.x = x; this.y = y; }, event },
        streetView: { StreetViewPanorama, StreetViewService, StreetViewSource: { OUTDOOR: "outdoor" }, StreetViewPreference: { NEAREST: "nearest" } },
        marker: { Marker }
    };

    window.google = { maps: { importLibrary: (name) => Promise.resolve(libs[name]), Map, Marker, Polyline, LatLngBounds, event } };
})();
