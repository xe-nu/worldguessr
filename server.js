/*
 * Server pentru WorldGuessr: servește jocul (fișiere statice) și camerele de multiplayer prin WebSocket.
 *
 *   npm install
 *   npm start            -> http://localhost:3000
 *
 * Cheia Google Maps poate veni din variabila GOOGLE_MAPS_API_KEY (sau din fișierul .env), ca
 * prietenii care intră pe link să nu trebuiască să-și pună cheia lor.
 */
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { WebSocketServer } = require("ws");
const { Rooms } = require("./server/rooms.js");

const ROOT = __dirname;

// Citește .env fără bibliotecă (KEY=valoare pe linie). Variabilele deja setate au prioritate.
function loadEnvFile() {
    try {
        const text = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
        for (const line of text.split(/\r?\n/)) {
            const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i.exec(line);
            if (!m || line.trim().startsWith("#")) continue;
            if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
    } catch (e) { /* fără .env */ }
}

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2"
};

// Doar aceste locuri se servesc public. Serverul, testele și node_modules rămân private.
const PUBLIC_DIRS = ["css", "js", "img"];
const PUBLIC_FILES = ["index.html"];

function resolvePublic(urlPath, allowMock) {
    let rel;
    try { rel = decodeURIComponent(urlPath); } catch (e) { return null; }
    if (rel === "/") rel = "/index.html";
    rel = rel.replace(/^\/+/, "");
    if (rel.includes("\0") || rel.includes("..")) return null;
    const top = rel.split("/")[0];
    const allowed = PUBLIC_FILES.includes(rel) || (PUBLIC_DIRS.includes(top) && rel.includes("/")) ||
        (allowMock && rel === "tests/mock-maps.js");
    if (!allowed) return null;
    const full = path.join(ROOT, rel);
    return full.startsWith(ROOT + path.sep) ? full : null;
}

function configScript(env) {
    let base = "window.WG_CONFIG = { apiKey: \"\" };\n";
    try { base = fs.readFileSync(path.join(ROOT, "config.js"), "utf8"); } catch (e) { /* implicit */ }
    let out = base;
    if (env.GOOGLE_MAPS_API_KEY) out += "\nwindow.WG_CONFIG.apiKey = " + JSON.stringify(env.GOOGLE_MAPS_API_KEY) + ";\n";
    if (env.WG_MOCK) out += "\nwindow.WG_CONFIG.mock = true;\n";
    return out;
}

function createApp(opts) {
    const o = opts || {};
    const env = o.env || process.env;
    const rooms = new Rooms(o.rooms);

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, "http://localhost");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "no-referrer");

        if (url.pathname === "/healthz") {
            res.writeHead(200, { "Content-Type": "text/plain" });
            res.end("ok");
            return;
        }
        if (url.pathname === "/config.js") {
            res.writeHead(200, { "Content-Type": TYPES[".js"], "Cache-Control": "no-store" });
            res.end(configScript(env));
            return;
        }

        const file = resolvePublic(url.pathname, Boolean(env.WG_MOCK));
        if (!file) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not found");
            return;
        }
        fs.readFile(file, (err, data) => {
            if (err) {
                res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Not found");
                return;
            }
            res.writeHead(200, {
                "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
                "Cache-Control": "no-cache"
            });
            res.end(data);
        });
    });

    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    server.on("upgrade", (req, socket, head) => {
        const { pathname } = new URL(req.url, "http://localhost");
        if (pathname !== "/ws") { socket.destroy(); return; }
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
    });

    wss.on("connection", (ws) => {
        ws.isAlive = true;
        ws.on("pong", () => { ws.isAlive = true; });
        const conn = {
            playerId: null,
            roomCode: null,
            send(obj) { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj)); }
        };
        ws.on("message", (data) => {
            let msg;
            try { msg = JSON.parse(data.toString()); } catch (e) { return; }
            try { rooms.handle(conn, msg); } catch (e) { console.error("Eroare la mesaj:", e); }
        });
        ws.on("close", () => rooms.disconnect(conn));
        ws.on("error", () => { /* închiderea e tratată în "close" */ });
    });

    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (!ws.isAlive) { ws.terminate(); continue; }
            ws.isAlive = false;
            ws.ping();
        }
        rooms.sweep();
    }, 30000);
    heartbeat.unref();

    // Oprire curată: închide și conexiunile deschise (altfel server.close() așteaptă la nesfârșit).
    function close() {
        clearInterval(heartbeat);
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        if (server.closeAllConnections) server.closeAllConnections();
        server.close();
    }
    return { server, rooms, wss, close };
}

if (require.main === module) {
    loadEnvFile();
    const port = Number(process.env.PORT) || 3000;
    const { server } = createApp();
    server.listen(port, () => {
        console.log("WorldGuessr rulează pe http://localhost:" + port);
        if (!process.env.GOOGLE_MAPS_API_KEY) {
            console.log("Nu ai setat GOOGLE_MAPS_API_KEY: fiecare jucător își va introduce propria cheie în browser.");
        }
    });
}

module.exports = { createApp, resolvePublic };
