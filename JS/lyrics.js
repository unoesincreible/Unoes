const LRCRED_SEARCH = "https://lrc.red/search.json";
const LRCRED_SONG = "https://lrc.red/s/";
const LRCLIB_GET = "https://lrclib.net/api/get";
const LYRICS_DEBUG = false;

function lyricsLog(...args) {
    if (LYRICS_DEBUG) console.log("[lyrics]", ...args);
}

async function getLyrics(song, duration) {

    const sources = [getFromLrcRed, getFromLrclib];

    for (const source of sources) {

        try {

            const lines = await source(song, duration);

            if (lines && lines.length) {
                const filteredLines = lines.filter(line =>
                    !/^(?:lyrics by|composed by)\s*[:：]/i.test(line.text.trim())
                );

                lyricsLog("dipakai:", source.name, filteredLines.length, "baris");
                if (filteredLines.length) return filteredLines;
            }

            lyricsLog("kosong:", source.name);

        } catch (error) {

            console.warn("Lyrics source gagal:", source.name, error);

        }

    }

    return [];

}


// LRCLIB (cadangan)

async function getFromLrclib(song, duration) {

    const params = new URLSearchParams({
        track_name: song.title,
        artist_name: song.artist,
        album_name: song.album,
        duration: Math.round(duration)
    });

    const response = await fetch(`${LRCLIB_GET}?${params}`);

    if (!response.ok) return [];

    const data = await response.json();

    if (!data.syncedLyrics) return [];

    return parseLRC(data.syncedLyrics);

}


// LRC.RED

async function fetchPayload(url) {

    const response = await fetch(url, { signal: AbortSignal.timeout(6000) });

    if (!response.ok) return null;

    const text = await response.text();

    try {
        return JSON.parse(text);
    } catch {
        return text;
    }

}

function findDeep(value, test, depth = 0) {

    if (value == null || depth > 6) return null;

    if (typeof value === "string") return test(value) ? value : null;

    if (typeof value !== "object") return null;

    for (const v of Object.values(value)) {
        const found = findDeep(v, test, depth + 1);
        if (found) return found;
    }

    return null;

}

function findKey(obj, pattern, depth = 0) {

    if (!obj || typeof obj !== "object" || depth > 4) return null;

    for (const [k, v] of Object.entries(obj)) {

        if (pattern.test(k) && (typeof v === "string" || typeof v === "number")) {
            return String(v);
        }

        const found = findKey(v, pattern, depth + 1);
        if (found) return found;

    }

    return null;

}

const looksLikeTtml = s => /<tt[\s>]/i.test(s) || /<p\s[^>]*begin=/i.test(s);
const looksLikeLrc = s => /\[\d{1,3}:\d{2}(?:\.\d+)?\]/.test(s);

function linesFromPayload(payload) {

    if (!payload) return [];

    const ttml = findDeep(payload, looksLikeTtml);

    if (ttml) {
        const lines = parseTTML(ttml);
        if (lines.length) return lines;
    }

    const lrc = findDeep(payload, looksLikeLrc);

    if (lrc) return parseLRC(lrc);

    return [];

}

function lrcRedResults(payload) {

    if (Array.isArray(payload)) return payload;

    if (payload && typeof payload === "object") {

        for (const v of Object.values(payload)) {
            if (Array.isArray(v) && v.length && typeof v[0] === "object") return v;
        }

    }

    return [];

}

function scoreResult(result, song, duration) {

    const flat = JSON.stringify(result).toLowerCase();

    let score = 0;

    if (flat.includes(song.title.toLowerCase())) score += 3;
    if (flat.includes(song.artist.toLowerCase())) score += 2;
    if (song.album && flat.includes(song.album.toLowerCase())) score += 1;

    let d = Number(findKey(result, /^(duration|length|durationms|duration_ms)$/i));

    if (d) {

        if (d > 1000) d /= 1000;

        const diff = Math.abs(d - duration);

        if (diff <= 3) score += 2;
        else if (diff > 10) score -= 3;

    }

    return score;

}


async function getFromLrcRed(song) {
    try {
        const query = `${song.title} ${song.artist}`;

        const searchResponse = await fetch(
            `${LRCRED_SEARCH}?q=${encodeURIComponent(query)}`
        );

        if (!searchResponse.ok) return [];

        const searchData = await searchResponse.json();
        const hit = searchData.hits?.[0];

        if (!hit?.isrc) return [];

        const detailResponse = await fetch(
            `${LRCRED_SONG}${hit.isrc}.song.json`
        );

        if (!detailResponse.ok) return [];

        const data = await detailResponse.json();
        const lines = data.lyrics?.lines;

        if (!Array.isArray(lines)) return [];

        return lines.map(line => {
            const parseWords = groups => (groups || [])
                .map(group => {
                    const parts = Array.isArray(group) ? group : [group];

                    if (!parts.length) return null;

                    const start = Number(parts[0].begin);
                    const finish = Number(parts[parts.length - 1].end);

                    return {
                        time: start,
                        end: Number.isFinite(finish) ? finish : undefined,
                        text: parts.map(part => part.text || "").join("")
                    };
                })
                .filter(word =>
                    word &&
                    word.text &&
                    Number.isFinite(word.time)
                );

            const words = parseWords(line.words);
            const bgEnd = Number(line.bg?.end);
            const bg = line.bg && {
                time: Number(line.bg.begin),
                end: Number.isFinite(bgEnd) ? bgEnd : undefined,
                text: line.bg.text,
                words: parseWords(line.bg.words)
            };
            const begin = Number(line.begin);
            const finish = Number(line.end);

            return {
                time: begin,
                end: Number.isFinite(finish) ? finish : undefined,
                voice: line.voice,
                text: line.text,
                words: words.length ? words : undefined,
                bg: bg && Number.isFinite(bg.time) && bg.text ? bg : undefined
            };
        }).filter(line =>
            Number.isFinite(line.time) && line.text
        );

    } catch (error) {
        console.error("LRC.RED ERROR:", error);
        return [];
    }
}



// PARSER

function parseLRC(lrc) {

    const lyrics = [];

    lrc.split(/\r?\n/).forEach(line => {

        const match = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/);

        if (!match) return;

        const time = Number(match[1]) * 60 + Number(match[2]);
        const rest = match[3];

        if (/<\d+:\d+(?:\.\d+)?>/.test(rest)) {

            const words = [];
            const pattern = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g;

            let m;

            while ((m = pattern.exec(rest))) {

                const text = m[3].trim();

                if (text) {
                    words.push({ time: Number(m[1]) * 60 + Number(m[2]), text });
                }

            }

            if (words.length) {

                lyrics.push({
                    time,
                    text: words.map(w => w.text).join(" "),
                    words
                });

                return;

            }

        }

        const text = rest.trim();

        if (!text) return;

        lyrics.push({ time, text });

    });

    return lyrics.sort((a, b) => a.time - b.time);

}

function parseClock(value) {

    if (value == null) return NaN;

    const v = String(value).trim();

    if (v.endsWith("s")) return parseFloat(v);

    return v.split(":").map(Number).reduce((acc, n) => acc * 60 + n, 0);

}



function parseTTML(xml) {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    if (doc.querySelector("parsererror")) return [];

    const lines = [];

    doc.querySelectorAll("p").forEach(p => {
        const time = parseClock(p.getAttribute("begin"));
        if (isNaN(time)) return;

        const end = parseClock(p.getAttribute("end"));
        const words = [];

        p.querySelectorAll("span[begin]").forEach(span => {
            if (span.querySelector("span")) return;

            const t = parseClock(span.getAttribute("begin"));
            const e = parseClock(span.getAttribute("end"));

            const text = span.textContent
                .replace(/\s+/g, " ")
                .trim();

            if (text && !isNaN(t)) {
                words.push({
                    time: t,
                    end: isNaN(e) ? undefined : e,
                    text
                });
            }
        });

        const text = words.length
            ? words.map(w => w.text).join(" ")
            : p.textContent.replace(/\s+/g, " ").trim();

        if (!text) return;

        lines.push({
            time,
            end: isNaN(end) ? undefined : end,
            text,
            words: words.length ? words : undefined
        });
    });

    return lines.sort((a, b) => a.time - b.time);
}

