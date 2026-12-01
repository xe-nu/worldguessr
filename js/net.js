/*
 * Conexiunea WebSocket cu serverul de multiplayer. Se reconectează singură dacă pică.
 *   WGNet.connect()      -> Promise (se rezolvă la prima conectare, respinge dacă serverul nu răspunde)
 *   WGNet.send(obj)      -> trimite un mesaj JSON
 *   WGNet.on(tip, fn)    -> ascultă mesajele serverului; tipuri speciale: "open", "down", "up"
 *   WGNet.close()        -> închidere intenționată, fără reconectare
 */
(function () {
    "use strict";

    const handlers = {};
    let ws = null;
    let wantOpen = false;
    let everOpened = false;
    let retries = 0;
    let retryTimer = null;
    let pingTimer = null;

    function on(type, fn) {
        (handlers[type] = handlers[type] || []).push(fn);
    }

    function emit(type, data) {
        (handlers[type] || []).forEach((fn) => {
            try { fn(data); } catch (e) { console.error("Eroare în handler-ul", type, e); }
        });
    }

    function serverUrl() {
        const cfg = (window.WG_CONFIG && window.WG_CONFIG.serverUrl) || "";
        if (cfg) return cfg;
        return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
    }

    function open(isRetry) {
        return new Promise((resolve, reject) => {
            let settled = false;
            let socket;
            try {
                socket = new WebSocket(serverUrl());
            } catch (e) {
                reject(e);
                return;
            }
            ws = socket;
            const giveUp = setTimeout(() => {
                if (!settled && socket.readyState !== WebSocket.OPEN) socket.close();
            }, 7000);

            socket.onopen = () => {
                settled = true;
                clearTimeout(giveUp);
                const wasReconnect = everOpened;
                everOpened = true;
                retries = 0;
                clearInterval(pingTimer);
                pingTimer = setInterval(() => send({ t: "ping" }), 20000);
                emit(wasReconnect ? "up" : "open", { retry: isRetry });
                resolve();
            };
            socket.onmessage = (event) => {
                let msg;
                try { msg = JSON.parse(event.data); } catch (e) { return; }
                if (msg && msg.t) emit(msg.t, msg);
            };
            socket.onclose = () => {
                clearTimeout(giveUp);
                clearInterval(pingTimer);
                if (ws === socket) ws = null;
                if (!settled) {
                    settled = true;
                    reject(new Error("closed"));
                }
                if (wantOpen && everOpened) {
                    emit("down", {});
                    scheduleRetry();
                }
            };
            socket.onerror = () => { /* onclose urmează imediat */ };
        });
    }

    function scheduleRetry() {
        if (retryTimer || !wantOpen) return;
        const wait = Math.min(1000 * 2 ** retries, 8000);
        retries++;
        retryTimer = setTimeout(() => {
            retryTimer = null;
            if (!wantOpen) return;
            open(true).catch(() => scheduleRetry());
        }, wait);
    }

    function connect() {
        wantOpen = true;
        if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve();
        if (ws && ws.readyState === WebSocket.CONNECTING) {
            return new Promise((resolve, reject) => {
                const check = setInterval(() => {
                    if (ws && ws.readyState === WebSocket.OPEN) { clearInterval(check); resolve(); }
                    else if (!ws) { clearInterval(check); reject(new Error("closed")); }
                }, 100);
            });
        }
        return open(false).catch((err) => {
            if (!everOpened) wantOpen = false;
            throw err;
        });
    }

    function send(obj) {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(obj));
            return true;
        }
        return false;
    }

    function close() {
        wantOpen = false;
        everOpened = false;
        clearTimeout(retryTimer);
        retryTimer = null;
        clearInterval(pingTimer);
        if (ws) {
            const socket = ws;
            ws = null;
            try { socket.close(); } catch (e) { /* ignorat */ }
        }
    }

    function isOpen() {
        return Boolean(ws && ws.readyState === WebSocket.OPEN);
    }

    window.WGNet = { connect, send, on, close, isOpen };
})();
