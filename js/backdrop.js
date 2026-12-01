/*
 * Fundalul meniului: o hartă a lumii din puncte, cu câteva orașe care pulsează și rute între ele.
 * Uscatul e descris grosier, pe rânduri de latitudine: [de la longitudine, până la longitudine].
 */
(function () {
    "use strict";

    const STEP = 4;
    const LAND = {
        78: [[-72, -20], [-90, -66], [12, 24]],
        74: [[-72, -18], [-120, -62], [54, 62], [98, 112], [140, 150]],
        70: [[-56, -24], [-168, -140], [-128, -60], [20, 30], [34, 66], [70, 178]],
        66: [[-52, -24], [-166, -62], [-24, -14], [12, 30], [32, 180], [-180, -170]],
        62: [[-166, -96], [-76, -62], [-50, -42], [6, 32], [32, 180], [-180, -172]],
        58: [[-166, -130], [-136, -96], [-78, -56], [-6, -2], [6, 30], [30, 140], [156, 164]],
        54: [[-166, -150], [-132, -80], [-78, -56], [-8, 0], [8, 30], [30, 140], [156, 162]],
        50: [[-128, -55], [-6, 2], [-4, 140], [142, 144]],
        46: [[-124, -62], [-2, 46], [54, 134], [140, 145]],
        42: [[-124, -70], [-9, 3], [12, 16], [18, 28], [41, 48], [54, 126], [140, 142]],
        38: [[-122, -76], [-9, 0], [12, 18], [20, 26], [26, 48], [56, 126], [130, 142]],
        34: [[-118, -78], [-8, 10], [35, 126], [127, 129], [130, 140]],
        30: [[-116, -82], [-114, -110], [-16, 32], [36, 56], [56, 70], [70, 90], [90, 122], [130, 132]],
        26: [[-108, -98], [-81, -80], [-16, 56], [56, 70], [70, 92], [92, 122]],
        22: [[-106, -90], [-85, -74], [-17, 40], [40, 60], [68, 90], [92, 118]],
        18: [[-158, -154], [-104, -86], [-78, -68], [-17, 40], [42, 52], [72, 84], [92, 108], [120, 124]],
        14: [[-92, -84], [-17, 40], [38, 46], [74, 80], [96, 108], [120, 126]],
        10: [[-86, -78], [-76, -60], [-14, 42], [42, 50], [76, 80], [98, 108], [122, 126]],
        6: [[-78, -52], [-12, 42], [100, 104], [96, 100], [110, 118], [80, 82], [124, 126]],
        2: [[-78, -50], [9, 41], [98, 104], [110, 118], [120, 125]],
        "-2": [[-80, -44], [10, 40], [100, 106], [110, 116], [120, 124], [132, 150]],
        "-6": [[-80, -36], [12, 40], [104, 114], [134, 148]],
        "-10": [[-78, -38], [12, 40], [124, 128], [142, 148]],
        "-14": [[-70, -40], [12, 40], [48, 50], [126, 138], [141, 144]],
        "-18": [[-70, -40], [12, 40], [44, 50], [124, 146]],
        "-22": [[-70, -41], [12, 36], [43, 48], [114, 150]],
        "-26": [[-70, -48], [15, 33], [114, 152]],
        "-30": [[-72, -52], [16, 32], [115, 153]],
        "-34": [[-72, -58], [18, 26], [116, 150]],
        "-38": [[-73, -58], [141, 150], [174, 178]],
        "-42": [[-74, -64], [145, 148], [172, 174]],
        "-46": [[-75, -66], [166, 170]],
        "-50": [[-75, -68]],
        "-54": [[-72, -64]]
    };

    // Orașe care pulsează și perechile între care apar rute.
    const CITIES = [
        { lat: 48.9, lng: 2.3 }, { lat: 35.7, lng: 139.7 }, { lat: 40.7, lng: -74 }, { lat: -33.9, lng: 151.2 },
        { lat: -22.9, lng: -43.2 }, { lat: -33.9, lng: 18.4 }, { lat: 44.4, lng: 26.1 }, { lat: 34, lng: -118.2 },
        { lat: 19, lng: 72.9 }, { lat: 31.8, lng: 35.2 }
    ];
    const ROUTES = [[0, 2], [2, 7], [1, 3], [6, 8], [0, 5], [4, 2], [9, 1], [7, 1]];

    const NS = "http://www.w3.org/2000/svg";
    const X0 = -180, Y0 = -82; // colțul stânga-sus al viewBox

    function el(name, attrs) {
        const node = document.createElementNS(NS, name);
        for (const k in attrs) node.setAttribute(k, attrs[k]);
        return node;
    }

    const project = (lat, lng) => [lng, -lat];

    function build() {
        const host = document.getElementById("world-bg");
        if (!host || host.firstChild) return;
        const svg = el("svg", { viewBox: X0 + " " + Y0 + " 360 142", preserveAspectRatio: "xMidYMid meet" });

        let dots = "";
        for (const lat of Object.keys(LAND)) {
            for (const [a, b] of LAND[lat]) {
                for (let lng = Math.ceil(a / STEP) * STEP; lng <= b; lng += STEP) {
                    const [x, y] = project(Number(lat), lng);
                    dots += "M" + (x - 0.7) + " " + y + "a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0";
                }
            }
        }
        svg.appendChild(el("path", { class: "wb-dot", d: dots }));

        for (const [i, j] of ROUTES) {
            const [x1, y1] = project(CITIES[i].lat, CITIES[i].lng);
            const [x2, y2] = project(CITIES[j].lat, CITIES[j].lng);
            const lift = Math.hypot(x2 - x1, y2 - y1) * 0.28;
            svg.appendChild(el("path", { class: "wb-arc", d: "M" + x1 + " " + y1 + "Q" + (x1 + x2) / 2 + " " + ((y1 + y2) / 2 - lift) + " " + x2 + " " + y2 }));
        }
        CITIES.forEach((c, i) => {
            const [x, y] = project(c.lat, c.lng);
            const pulse = el("circle", { class: "wb-pulse", cx: x, cy: y, r: 1.6 });
            pulse.style.animationDelay = (i * 0.55).toFixed(2) + "s";
            svg.appendChild(pulse);
            svg.appendChild(el("circle", { class: "wb-pin", cx: x, cy: y, r: 1.1 }));
        });
        host.appendChild(svg);
    }

    window.WGBackdrop = { build };
})();
