const test = require("node:test");
const assert = require("node:assert");
const WebSocket = require("ws");

const { createApp, resolvePublic } = require("../server.js");

function listen(env) {
    const app = createApp({ env: env || {} });
    return new Promise((resolve) => {
        app.server.listen(0, "127.0.0.1", () => resolve({ app, port: app.server.address().port }));
    });
}

function client(port) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
        const inbox = [];
        const waiters = [];
        ws.on("message", (data) => {
            const msg = JSON.parse(data.toString());
            inbox.push(msg);
            waiters.slice().forEach((w) => w());
        });
        const api = {
            ws,
            inbox,
            send: (obj) => ws.send(JSON.stringify(obj)),
            until(type, pred) {
                return new Promise((res, rej) => {
                    const timer = setTimeout(() => rej(new Error("timeout așteptând " + type)), 3000);
                    const check = () => {
                        const found = inbox.find((m) => m.t === type && (!pred || pred(m)));
                        if (found) {
                            clearTimeout(timer);
                            waiters.splice(waiters.indexOf(check), 1);
                            res(found);
                        }
                    };
                    waiters.push(check);
                    check();
                });
            },
            close: () => ws.close()
        };
        ws.on("open", () => resolve(api));
        ws.on("error", reject);
    });
}

test("serverul servește jocul și refuză fișierele private", async () => {
    const { app, port } = await listen({ GOOGLE_MAPS_API_KEY: "TEST_KEY_123" });
    try {
        const base = "http://127.0.0.1:" + port;
        assert.strictEqual((await fetch(base + "/")).status, 200);
        assert.strictEqual((await fetch(base + "/js/core.js")).status, 200);
        assert.strictEqual((await fetch(base + "/healthz")).status, 200);
        for (const p of ["/server.js", "/package.json", "/server/rooms.js", "/tests/core.test.js", "/.env", "/node_modules/ws/package.json", "/js/../server.js", "/%2e%2e/server.js"]) {
            assert.strictEqual((await fetch(base + p)).status, 404, p);
        }
        const config = await (await fetch(base + "/config.js")).text();
        assert.match(config, /TEST_KEY_123/);
        assert.doesNotMatch(config, /mock = true/);
    } finally {
        app.close();
    }
});

test("mock-maps.js se servește doar când WG_MOCK e setat", () => {
    assert.ok(resolvePublic("/tests/mock-maps.js", true));
    assert.strictEqual(resolvePublic("/tests/mock-maps.js", false), null);
    assert.strictEqual(resolvePublic("/tests/core.test.js", true), null);
});

test("două WebSocket-uri: cameră, start, rundă și rezultat prin rețea reală", async () => {
    const { app, port } = await listen();
    const a = await client(port);
    const b = await client(port);
    try {
        const A = "aaaaaaaa-1111";
        const B = "bbbbbbbb-2222";
        a.send({ t: "create", id: A, name: "Andrei", settings: { pack: "jp", mode: "MOVE", time: 0 } });
        const room = await a.until("room");
        b.send({ t: "join", id: B, name: "Ana", code: room.code });
        await a.until("room", (m) => m.players.length === 2);

        a.send({ t: "start" });
        await b.until("game");
        await b.until("round", (m) => m.n === 1);
        a.send({ t: "loc", n: 1, loc: { pano: "PANO1", lat: 35.68, lng: 139.7, country: "jp" } });
        const loc = await b.until("loc");
        assert.strictEqual(loc.loc.pano, "PANO1");
        a.send({ t: "ready", n: 1 });
        b.send({ t: "ready", n: 1 });
        await a.until("go");

        a.send({ t: "guess", n: 1, lat: 35.68, lng: 139.7 });
        await b.until("guessed", (m) => m.id === A);
        b.send({ t: "guess", n: 1, none: true });
        const result = await a.until("result");
        assert.strictEqual(result.results.find((r) => r.id === A).points, 5000);
        assert.strictEqual(result.results.find((r) => r.id === B).points, 0);
    } finally {
        a.close();
        b.close();
        app.close();
    }
});

test("mesaje stricate sau necunoscute nu strică serverul", async () => {
    const { app, port } = await listen();
    const a = await client(port);
    try {
        a.ws.send("nu e json");
        a.ws.send(JSON.stringify({ t: "ceva-necunoscut" }));
        a.ws.send(JSON.stringify({ t: "guess", n: 1, lat: 1, lng: 1 }));
        await a.until("error", (m) => m.code === "no_room");
        a.send({ t: "ping" });
        await a.until("pong");
    } finally {
        a.close();
        app.close();
    }
});
