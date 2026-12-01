// Configurare opțională.
// apiKey:    dacă pui aici o cheie Google Maps, jocul pornește direct, fără să o ceară jucătorului.
//            IMPORTANT: o cheie pusă într-un fișier public se poate copia de oricine. Restricționeaz-o la domeniul
//            site-ului (HTTP referrers) și setează un plafon de cost în Google Cloud înainte s-o publici.
//            Mai bine: lasă gol aici și pune cheia în variabila GOOGLE_MAPS_API_KEY a serverului (.env).
// serverUrl: adresa WebSocket a serverului de multiplayer, doar dacă pagina e găzduită separat de server,
//            de exemplu "wss://worldguessr.onrender.com/ws". Gol = același server care a trimis pagina.
window.WG_CONFIG = {
    apiKey: "",
    serverUrl: ""
};
