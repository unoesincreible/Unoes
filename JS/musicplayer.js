let cs = Number(localStorage.getItem("cs")) || 0;
if (cs < 0 || cs >= songs.length) cs = 0;
let currentSong = songs[cs];
let lastIndex = -1;
let lyricItems = [];
let backgroundLyrics = [];


function formatTime(sec) {
    if (!isFinite(sec) || isNaN(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
}


// MARQUEE

function marquee(el, text) {
    el.getAnimations({ subtree: true }).forEach(anim => anim.cancel());
    el.classList.remove("running");
    el.replaceChildren();

    const a = document.createElement("span");
    a.textContent = text;
    el.append(a);

    if (a.offsetWidth <= el.clientWidth) return;

    a.style.paddingRight = "40px";
    const w = a.offsetWidth;
    const b = a.cloneNode(true);
    el.append(b);

    el.classList.add("running");

    const total = (w / 30) * 1000 + 5000;
    const p = 5000 / total;
    const f = Math.min(400 / total, (1 - p) / 3);

    el.animate(
        [
            { "--fade-l": "0px", offset: 0 },
            { "--fade-l": "0px", offset: p },
            { "--fade-l": "24px", offset: p + f },
            { "--fade-l": "24px", offset: 1 - f },
            { "--fade-l": "0px", offset: 1 },
        ],
        { duration: total, iterations: Infinity }
    );

    for (const n of [a, b]) {
        n.animate(
            [
                { transform: "none", offset: 0 },
                { transform: "none", offset: 5000 / total },
                { transform: `translateX(-${w}px)` },
            ],
            { duration: total, iterations: Infinity }
        );
    }
}

function renderMarquee() {
    const sub = currentSong.artist + " — " + currentSong.album;
    const hpPlayer = document.querySelector(".musicplayerr-hp");

    marquee(htitle, currentSong.title);
    marquee(hartist, sub);

    marquee(title, currentSong.title);
    marquee(artist, sub);
    marquee(hpPlayer.querySelector("#title"), currentSong.title);
    marquee(hpPlayer.querySelector("#artist"), sub);
}


// ALBUM COLORS (warna blob diambil dari cover)

const paletteCache = new Map();

function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;

    let h = 0;
    let s = 0;

    if (d) {
        s = d / (1 - Math.abs(2 * l - 1));

        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;

        h *= 60;
        if (h < 0) h += 360;
    }

    return [h, s, l];
}

function hslCss(h, s, l) {
    return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

// warna blob dibuat cukup terang dan jenuh supaya kelihatan di atas background gelap
function glowColor(sw) {
    if (sw.l < 0.18) {
        return hslCss(sw.h, Math.min(sw.s, 0.3), Math.max(sw.l, 0.06));
    }

    if (sw.s < 0.12) {
        const l = Math.min(Math.max(sw.l, 0.3), 0.96);
        return hslCss(sw.h, sw.s, l);
    }

    const s = Math.min(Math.max(sw.s, 0.55), 0.95);
    const l = Math.min(Math.max(sw.l, 0.5), 0.78);

    return hslCss(sw.h, s, l);
}

function buildPalette(data) {

    const buckets = new Map();
    let total = 0;
    let sumL = 0;

    for (let i = 0; i < data.length; i += 4) {

        if (data[i + 3] < 125) continue;

        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);

        const k = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };

        k.n++;
        k.r += r;
        k.g += g;
        k.b += b;

        buckets.set(key, k);

        total++;
        sumL += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

    }

    const swatches = [];

    buckets.forEach(k => {

        const r = k.r / k.n;
        const g = k.g / k.n;
        const b = k.b / k.n;
        const [h, s, l] = rgbToHsl(r, g, b);

        swatches.push({ r, g, b, h, s, l, score: k.n });

    });

    if (!swatches.length) return null;

    swatches.sort((a, b) => b.score - a.score);

    const picked = [];

    for (const minDistance of [60, 40, 20, 0]) {

        for (const sw of swatches) {

            if (picked.length >= 5) break;
            if (picked.includes(sw)) continue;

            const far = picked.every(
                p => Math.hypot(p.r - sw.r, p.g - sw.g, p.b - sw.b) >= minDistance
            );

            if (far) picked.push(sw);

        }

        if (picked.length >= 5) break;

    }

    const count = picked.length;

    while (picked.length < 5) picked.push(picked[picked.length % count]);

    const base = picked[0];
    const busy = Math.min(1 - base.score / total, 0.8) / 0.8;
    const meanL = sumL / total;

    return {
        b1: base.l < 0.18
    ? hslCss(base.h, Math.min(base.s, 0.3), 0.07)
    : hslCss(base.h, Math.min(Math.max(base.s, 0.3), 0.85), 0.26),
        list: picked.map(glowColor),
        grid: regionColors(data),
        blur: Math.round(130 - busy * 60),
        bright: Math.min(Math.max(1.2 - meanL * 0.5, 0.8), 1.15)
    };

}

function regionColors(data, size = 48, n = 3) {

    const cell = size / n;
    const out = [];

    for (let gy = 0; gy < n; gy++) {
        for (let gx = 0; gx < n; gx++) {

            let r = 0, g = 0, b = 0, c = 0;

            for (let y = gy * cell; y < (gy + 1) * cell; y++) {
                for (let x = gx * cell; x < (gx + 1) * cell; x++) {

                    const i = (y * size + x) * 4;

                    if (data[i + 3] < 125) continue;

                    r += data[i];
                    g += data[i + 1];
                    b += data[i + 2];
                    c++;

                }
            }

            if (!c) { out.push(null); continue; }

            const [h, s, l] = rgbToHsl(r / c, g / c, b / c);

            out.push(glowColor({ h, s, l }));

        }
    }

    const fallback = out.find(Boolean);

    return out.map(c => c || fallback);

}

function extractPalette(src) {

    return new Promise(resolve => {

        const img = new Image();

        img.crossOrigin = "anonymous";

        img.onload = () => {

            try {

                const size = 48;
                const canvas = document.createElement("canvas");

                canvas.width = size;
                canvas.height = size;

                const ctx = canvas.getContext("2d", { willReadFrequently: true });

                ctx.drawImage(img, 0, 0, size, size);

                resolve(buildPalette(ctx.getImageData(0, 0, size, size).data));

            } catch (error) {

                console.error("Palette error:", error);
                resolve(null);

            }

        };

        img.onerror = () => resolve(null);

        img.src = src;

    });

}

function setBlob(el, a, b, c) {

    el.style.setProperty("--c1", a);
    el.style.setProperty("--c2", b);
    el.style.setProperty("--c3", c);

}

const blobEls = [b1, b2, b3, b4, b5, b6, b7, b8, b9, b10].filter(Boolean);

function applyBlobColors(c) {

    if (!c) return;

    const L = c.list || [c.b2, c.b3, c.b4, c.b5, c.b2];
    const g = c.grid || [L[0], L[1], L[2], L[3], L[0], L[1], L[2], L[3], L[4]];

    const mix = [
        [g[0], L[0], g[1]],
        [g[2], L[1], g[5]],
        [g[6], L[0], g[7]],
        [g[8], L[2], g[5]],
        [L[0], g[4], L[1]],
        [g[4], L[3], g[3]],
        [L[0], g[1], L[2]],
        [g[3], L[0], g[6]],
        [L[1], g[5], L[4]],
        [L[0], L[2], g[7]]
    ];

    blobEls.forEach((el, i) => setBlob(el, ...mix[i]));

    musicplayer.style.backgroundColor = c.b1 || musicplayer.style.backgroundColor;
    musicplayer.style.setProperty("--bgblur", (c.blur || 90) + "px");
    musicplayer.style.setProperty("--bgbright", c.bright || 1);

}

const rand = (a, b) => a + Math.random() * (b - a);

function randomizeBlobs() {

    const W = musicplayer.clientWidth || window.innerWidth;
    const H = musicplayer.clientHeight || window.innerHeight;
    const base = Math.max(W, H);

    // .bg lebih besar 20% di tiap sisi, jadi layar ada di x: 0.2W..1.2W dan y: 0.2H..1.2H
    const lo = 0.15;
    const mid = 0.7;
    const hi = 1.25;

    blobEls.forEach(el => {

        const size = base * rand(0.5, 0.75);

        let cx = [rand(lo * W, mid * W), rand(mid * W, hi * W)];
        let cy = [rand(lo * H, mid * H), rand(mid * H, hi * H)];

        if (Math.random() < 0.5) cx.reverse();
        if (Math.random() < 0.5) cy.reverse();

        el.style.width = size + "px";
        el.style.height = size + "px";

        el.style.setProperty("--x1", cx[0] - size / 2 + "px");
        el.style.setProperty("--x2", cx[1] - size / 2 + "px");
        el.style.setProperty("--y1", cy[0] - size / 2 + "px");
        el.style.setProperty("--y2", cy[1] - size / 2 + "px");
        el.style.setProperty("--s1", rand(0.85, 1).toFixed(2));
        el.style.setProperty("--s2", rand(1, 1.2).toFixed(2));

        el.style.setProperty("--dx", rand(18, 34).toFixed(1) + "s");
        el.style.setProperty("--dy", rand(22, 40).toFixed(1) + "s");
        el.style.setProperty("--ds", rand(14, 26).toFixed(1) + "s");
        el.style.setProperty("--dm", rand(12, 22).toFixed(1) + "s");
        el.style.setProperty("--dl", "-" + rand(0, 30).toFixed(1) + "s");

    });

}

randomizeBlobs();

let blobResizeTimer;

window.addEventListener("resize", () => {
    clearTimeout(blobResizeTimer);
    blobResizeTimer = setTimeout(randomizeBlobs, 300);
});

async function loadColors(album, song) {

    let colors = paletteCache.get(album.cover);

    if (!colors) {

        colors = await extractPalette(album.cover);

        if (colors) paletteCache.set(album.cover, colors);

    }

    if (currentSong !== song) return;

    applyBlobColors(colors || album.colors);

}


// LOAD SONG

function lss(){

    const song = songs[cs];
    const hpPlayer = document.querySelector(".musicplayerr-hp");

    currentSong = song;
    localStorage.setItem("cs", cs);

    const album = getAlbum(song);
    const coverBackground = `url("${new URL(album.cover, document.baseURI).href}")`;

    cover.src = album.cover;
    au.src = song.music;

    musicplayer.style.setProperty("--cover", coverBackground);
    rightCover.closest(".rightsect").style.setProperty("--cover", coverBackground);

    // sinkron ke mini player di home
    hcover.src = album.cover;
    rightCover.src = album.cover;
    hpPlayer.querySelector("#cover").src = album.cover;

    const hpAlbumCover = hpPlayer.querySelector("#openfullscreenonalbum");
    if (!hpAlbumCover.dataset.openPlayerBound) {
        hpAlbumCover.addEventListener("click", () => openfullscreen.click());
        hpAlbumCover.dataset.openPlayerBound = "true";
    }

    if (typeof applyAnimatedCover === "function") {
        applyAnimatedCover(song);
    }

    // bersihkan lirik lagu sebelumnya
    lyrics.innerHTML = "";
    lastIndex = -1;
    lyricItems = [];

    loadColors(album, song);


    if (song.ex){

        ex.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path fill="#FFFFFF" fill-rule="evenodd" d="M0 5a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5Zm8.2 1.8h7.3v1.8h-5.2v2.5h4.8v1.7h-4.8v2.6h5.3v1.8H8.2V6.8Z"/>
        </svg>`;
        hex.innerHTML = ex.innerHTML;

    } else {

        ex.innerHTML = "";
        hex.innerHTML = "";

    }

    hpPlayer.querySelector("#ex").innerHTML = ex.innerHTML;

    // diukur setelah badge ex terpasang, karena badge ikut mengurangi lebar judul
    renderMarquee();


    pro.value = 0;
    pro.style.setProperty("--progress", "0%");
    hpro.value = 0;
    hpro.style.setProperty("--hprogress", "0%");
    const hpProgress = hpPlayer.querySelector("#progressbar");
    hpProgress.value = 0;
    hpProgress.style.setProperty("--progress", "0%");
    minuteplayed.textContent = hminuteplayed.textContent = "0:00";
    minuteleft.textContent = hminuteleft.textContent = "-0:00";

    updateMediaSession(song);

    // checkScroll didefinisikan di file lain (dimuat setelah file ini)
    if (typeof checkScroll === "function") checkScroll();
}


lss();

// ukur ulang setelah font Inter selesai dimuat
document.fonts.ready.then(renderMarquee);

au.addEventListener("timeupdate", () => {
    localStorage.setItem("time", au.currentTime);
});



// FAVORITE

const favoriteButtons = [
    favbtnn,
    hfavbtnn,
    document.querySelector(".musicplayerr-hp #favbtnn"),
];

function setFavoriteState(active) {
    favoriteButtons.forEach(button => {
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
}

favoriteButtons.forEach(button => {
    button.addEventListener("click", () => {
        setFavoriteState(!button.classList.contains("active"));
    });
});


// PLAY / PAUSE

// PLAY / PAUSE

function iconwhenplay() {
    const pauseIcon = `
        <svg viewBox="0 0 32 28" xmlns="http://www.w3.org/2000/svg">
            <path d="M13.293 22.772c.955 0 1.436-.481 1.436-1.436V6.677c0-.98-.481-1.427-1.436-1.427h-2.457c-.954 0-1.436.473-1.436 1.427v14.66c-.008.954.473 1.435 1.436 1.435h2.457zm7.87 0c.954 0 1.427-.481 1.427-1.436V6.677c0-.98-.473-1.427-1.428-1.427h-2.465c-.955 0-1.428.473-1.428 1.427v14.66c0 .954.473 1.435 1.428 1.435h2.465z" fill-rule="nonzero"></path>
        </svg>
    `;

    ply.innerHTML = pauseIcon;
    homeply.innerHTML = pauseIcon;
    document.querySelector(".musicplayerr-hp #playy").innerHTML = pauseIcon;
}

function iconwhenpause() {
    const playIcon = `
        <svg viewBox="0 0 32 28" xmlns="http://www.w3.org/2000/svg">
            <path d="M10.345 23.287c.415 0 .763-.15 1.22-.407l12.742-7.404c.838-.481 1.178-.855 1.178-1.46 0-.599-.34-.972-1.178-1.462L11.565 5.158c-.457-.265-.805-.407-1.22-.407-.789 0-1.345.606-1.345 1.57V21.71c0 .971.556 1.577 1.345 1.577z" fill-rule="nonzero"></path>
        </svg>
    `;

    ply.innerHTML = playIcon;
    homeply.innerHTML = playIcon;
    document.querySelector(".musicplayerr-hp #playy").innerHTML = playIcon;
}

au.addEventListener("play", () => {
    iconwhenplay();

    if ("mediaSession" in navigator) {
        navigator.mediaSession.playbackState = "playing";
    }
});

au.addEventListener("pause", () => {
    iconwhenpause();

    if ("mediaSession" in navigator) {
        navigator.mediaSession.playbackState = "paused";
    }
});

async function togglePlayback() {
    if (au.paused) {
        try {
            await au.play();
        } catch (error) {
            console.error("PLAY ERROR:", error);
        }
    } else {
        au.pause();
    }
}

[ply, homeply, document.querySelector(".musicplayerr-hp #playy")].forEach(btn => {
    btn.addEventListener("click", togglePlayback);
});

// PREVIOUS SONG

function previousSong() {
    cs--;

    if (cs < 0) {
        cs = songs.length - 1;
    }

    lss();
    au.play();
}

// NEXT SONG

let shuffleOn = false;

function toggleShuffle() {
    shuffleOn = !shuffleOn;

    shufflebtn.classList.toggle("active", shuffleOn);
    homeshuffle.classList.toggle("active", shuffleOn);
}

[shufflebtn, homeshuffle].forEach(btn => {
    btn.addEventListener("click", toggleShuffle);
});

function nextSong() {
    if (shuffleOn && songs.length > 1) {
        let n;
        do {
            n = Math.floor(Math.random() * songs.length);
        } while (n === cs);
        cs = n;
    } else {
        cs++;

        if (cs >= songs.length) {
            cs = 0;
        }
    }

    lss();
    au.play();
}

// BUTTON LISTENERS

[prevbtn, homeprev].forEach(btn => {
    btn.addEventListener("click", previousSong);
});

[nextbtn, homenext, document.querySelector(".musicplayerr-hp #nextbtn")].forEach(btn => {
    btn.addEventListener("click", nextSong);
});

// AUTO NEXT WHEN ENDED

au.addEventListener("ended", nextSong);


// AUDIO METADATA  

au.addEventListener("loadedmetadata", () => {

    if (!isFinite(au.duration) || isNaN(au.duration)) return;

    minuteleft.textContent =
        "-" + formatTime(au.duration - au.currentTime);
    hminuteleft.textContent = minuteleft.textContent;

    const song = currentSong;

    getLyrics(song, au.duration).then(lyricsData => {

        if (currentSong !== song) return;

        currentSong.lyrics = lyricsData;

        loadlirikk(lyricsData);

        lastIndex = -1;

    });
    

});



// LYRICS ENGINE (tiap baris gerak dengan delay sendiri, ala Apple Music)

const LYRIC_STAGGER = 35;
const LYRIC_ACCEL = 5;
const LYRIC_DELAY_MAX = 1200;
const LYRIC_DURATION = 650;
const LYRIC_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const LYRIC_RESUME_MS = 3000;
const LYRIC_GAP_MIN = 8;
const LYRIC_DOTS_DELAY = 4;

let lyricUserScroll = false;
let lyricResumeTimer;
let lyricResizeFrame = 0;

function lyricTarget(el) {
    const max = lyrics.scrollHeight - lyrics.clientHeight;
    const center = el.offsetTop - lyrics.clientHeight / 2 + el.offsetHeight / 2;

    return Math.max(0, Math.min(max, center));
}

function updateLyricEdgeSpace() {
    const lines = lyricItems.filter(item => item.el.tagName === "P");
    if (!lines.length || !lyrics.clientHeight) return;

    lyrics.style.paddingTop = "0px";
    lyrics.style.paddingBottom = "0px";

    const first = lines[0].el;
    const topSpace = Math.max(0, lyrics.clientHeight / 2 - first.offsetTop - first.offsetHeight / 2);
    lyrics.style.paddingTop = `${topSpace}px`;

    const last = lines[lines.length - 1].el;
    const lastTarget = last.offsetTop - lyrics.clientHeight / 2 + last.offsetHeight / 2;
    const maxScroll = lyrics.scrollHeight - lyrics.clientHeight;
    lyrics.style.paddingBottom = `${Math.max(0, lastTarget - maxScroll)}px`;
}

function followActiveLyricDuringResize() {
    if (lyricResizeFrame) cancelAnimationFrame(lyricResizeFrame);

    const follow = () => {
        const resizing = lyricsSect.getAnimations()
            .some(animation => animation.transitionProperty === "height");

        if (!resizing) {
            lyricResizeFrame = 0;
            return;
        }

        const item = lyricItems[lastIndex];
        if (mobileMQ.matches && mobileLyricsSlot.classList.contains("show") && !lyricUserScroll && item) {
            updateLyricEdgeSpace();
            lyrics.scrollTop = lyricTarget(item.el);
        }

        lyricResizeFrame = requestAnimationFrame(follow);
    };

    lyricResizeFrame = requestAnimationFrame(follow);
}

function cancelLyricAnimations() {
    lyrics.getAnimations({ subtree: true })
        .filter(a => a.id === "lyric-move")
        .forEach(a => a.cancel());
}

function currentShift(el) {
    const translate = getComputedStyle(el).translate;

    return translate === "none" ? 0 : parseFloat(translate.split(" ")[1]) || 0;
}

function snapshotLyrics() {
    const top = lyrics.scrollTop;

    return lyricItems.map(it => it.el.offsetTop - top + currentShift(it.el));
}

// FLIP umum: ukur posisi sebelum, ubah layout/scroll, ukur sesudah,
// lalu tiap baris dianimasikan dari posisi lama ke posisi baru dengan delay sendiri
function moveLyrics(index, animate = true, change = null) {

    const item = lyricItems[index];
    const canMove = lyrics.clientHeight > 0 && (mobileMQ.matches || !rsect.classList.contains("hide"));

    const oldScroll = lyrics.scrollTop;
    const before = canMove && animate ? snapshotLyrics() : null;

    if (change) change();

    if (!canMove) return;

    if (!lyricUserScroll && item) lyrics.scrollTop = lyricTarget(item.el);

    if (!before || Math.abs(lyrics.scrollTop - oldScroll) > lyrics.clientHeight * 3) {
        cancelLyricAnimations();
        return;
    }

    const view = lyrics.clientHeight;
    const margin = 80;
    const scroll = lyrics.scrollTop;

    lyricItems.forEach((it, i) => {

        const after = it.el.offsetTop - scroll;
        const delta = before[i] - after;

        if (Math.abs(delta) < 0.5) return;

        const h = it.el.offsetHeight;

        if (Math.max(before[i], after) + h < -margin) return;
        if (Math.min(before[i], after) > view + margin) return;

        it.el.getAnimations()
            .filter(a => a.id === "lyric-move")
            .forEach(a => a.cancel());

        const dist = Math.max(i - index, 0);
        const delay = Math.min(LYRIC_STAGGER * dist + LYRIC_ACCEL * dist * dist, LYRIC_DELAY_MAX);
        const duration = LYRIC_DURATION + Math.min(LYRIC_STAGGER * dist, LYRIC_DELAY_MAX);

        const anim = it.el.animate(
            [
                { translate: `0 ${delta}px` },
                { translate: "0 0" }
            ],
            {
                duration,
                delay: delay,
                easing: LYRIC_EASING,
                fill: "backwards"
            }
        );

        anim.id = "lyric-move";

    });

}

function followLyric(index, animate = true) {
    moveLyrics(index, animate);
}

// WORD BY WORD

let wordActive = null;
let wordLastT = -1;

function buildWords(line, next) {

    const lineEnd = line.end ?? (next ? next.time : line.time + 4);

    if (line.words && line.words.length) {

        return line.words.map((w, i) => ({
            text: w.text,
            start: w.time,
            end: w.end ?? (line.words[i + 1] ? line.words[i + 1].time : lineEnd)
        }));

    }

    const texts = line.text.split(/\s+/).filter(Boolean);
    const dur = Math.max(Math.min(lineEnd - line.time, 7) * 0.9, 0.3);
    const weight = texts.map(t => t.length + 1);
    const total = weight.reduce((a, b) => a + b, 0);

    let cursor = line.time;

    return texts.map((text, i) => {

        const start = cursor;

        cursor += (weight[i] / total) * dur;

        return { text, start, end: cursor };

    });

}

function setWordLine(index) {

    if (wordActive) {
        wordActive.words.forEach(w => w.el.style.removeProperty("--p"));
    }

    const item = lyricItems[index];

    wordActive = item && item.words ? item : null;
    wordLastT = -1;

    tickWords();

}

let clockMedia = 0;
let clockWall = 0;
let clockT = 0;

function lyricClock() {

    const media = au.currentTime;
    const now = performance.now();

    if (au.paused) {
        clockMedia = media;
        clockWall = now;
        clockT = media;
        return media;
    }

    if (media !== clockMedia) {
        clockMedia = media;
        clockWall = now;
    }

    const est = clockMedia + ((now - clockWall) / 1000) * au.playbackRate;

    clockT = Math.abs(est - clockT) > 0.3 ? est : Math.max(clockT, est);

    return clockT;

}

function tickWords() {

    const t = lyricClock() - (currentSong.lyricOffset || 0);

    if (wordActive && !(au.paused && t === wordLastT)) {
        wordLastT = t;

        wordActive.words.forEach(w => {
            const p = Math.min(Math.max((t - w.start) / (w.end - w.start), 0), 1);
            w.el.style.setProperty("--p", p.toFixed(3));
        });
    }

    backgroundLyrics.forEach(background => {
        const visible = t >= background.time && t <= background.end;
        background.el.classList.toggle("visible", visible);
        background.owner.classList.toggle("bg-active", visible);

        background.words.forEach(word => {
            const progress = Math.min(
                Math.max((t - word.start) / (word.end - word.start), 0),
                1
            );
            word.el.style.setProperty("--p", progress.toFixed(3));
        });
    });

}

let wordFrame = 0;
let wordFrameTime = 0;

function wordLoop(now = 0) {
    const shouldRun = !document.hidden && !au.paused &&
        musicplayer.classList.contains("open") && now - wordFrameTime >= 32;

    if (shouldRun) {
        tickWords();
        wordFrameTime = now;
    }

    wordFrame = requestAnimationFrame(wordLoop);
}

function restartWordLoop() {
    if (wordFrame) cancelAnimationFrame(wordFrame);
    wordFrameTime = 0;
    wordFrame = requestAnimationFrame(wordLoop);
}

au.addEventListener("play", restartWordLoop);
au.addEventListener("pause", restartWordLoop);

wordLoop();

function setActiveLyric(index) {

    setWordLine(index);

    moveLyrics(index, true, () => {

        lyricItems.forEach((item, i) => {
            item.el.classList.toggle("active", i === index);
        });

    });

}

function resumeLyricFollow() {
    clearTimeout(lyricResumeTimer);
    lyricUserScroll = false;
}

function onLyricUserScroll() {

    if (!lyricUserScroll) cancelLyricAnimations();

    lyricUserScroll = true;

    clearTimeout(lyricResumeTimer);

    lyricResumeTimer = setTimeout(() => {
        lyricUserScroll = false;
        followLyric(lastIndex);
    }, LYRIC_RESUME_MS);

}

lyrics.addEventListener("wheel", onLyricUserScroll, { passive: true });
lyrics.addEventListener("touchmove", onLyricUserScroll, { passive: true });

rsect.addEventListener("transitionend", (e) => {

    if (e.target !== rsect || e.propertyName !== "width") return;

    if (rsect.classList.contains("view")) followLyric(lastIndex, false);

});


// AUDIO TIME UPDATE

au.addEventListener("timeupdate", () => {

    if (!isFinite(au.duration) || isNaN(au.duration)) return;


    // PROGRESS BAR

    const persen =
        (au.currentTime / au.duration) * 100;

    const hpProgress = document.querySelector(".musicplayerr-hp #progressbar");
    [pro, hpro, hpProgress].forEach(bar => {
        bar.value = persen;
        bar.style.setProperty("--progress", `${persen}%`);
    });
    hpro.style.setProperty(
        "--hprogress",
        `${persen}%`
    );


    // TIME

    minuteplayed.textContent =
        formatTime(au.currentTime);

    minuteleft.textContent =
        "-" + formatTime(au.duration - au.currentTime);

    
    hminuteplayed.textContent = minuteplayed.textContent;
    hminuteleft.textContent = minuteleft.textContent;



    // LYRICS SYNC

    if (!lyricItems.length) return;

    const offset = currentSong.lyricOffset || 0;

    let index = -1;

    lyricItems.forEach((item, i) => {

        if (au.currentTime >= item.time + offset) {
            index = i;
        }

    });

    if (index === lastIndex) return;

    lastIndex = index;

    setActiveLyric(index);

});



// PROGRESS BAR

[pro, hpro, document.querySelector(".musicplayerr-hp #progressbar")].forEach(bar => {
    bar.addEventListener("input", () => {

        if (!isFinite(au.duration) || isNaN(au.duration)) return;

        au.currentTime = (bar.value / 100) * au.duration;
        const persen = (au.currentTime / au.duration) * 100;
        [pro, hpro, document.querySelector(".musicplayerr-hp #progressbar")].forEach(progress => {
            progress.value = persen;
            progress.style.setProperty("--progress", `${persen}%`);
        });

        minuteplayed.textContent =
            formatTime(au.currentTime);

        minuteleft.textContent =
            "-" + formatTime(au.duration - au.currentTime);

        hminuteplayed.textContent = minuteplayed.textContent;
        hminuteleft.textContent = minuteleft.textContent;

    });
});



// VOLUME

volume.addEventListener("input", () => {

    au.volume = volume.value / 100;

    volume.style.setProperty("--volumee", `${volume.value}%`);
    volume2.value = volume.value;
    volume2.style.setProperty("--volumee", `${volume.value}%`);

    speakkker();

});
volume2.addEventListener("input", () => {

    au.volume = volume2.value / 100;

    volume.value = volume2.value;
    volume.style.setProperty("--volumee", `${volume2.value}%`);

    volume2.style.setProperty(
        "--volumee",
        `${volume2.value}%`
    );

    speakkker();

});
volume3.addEventListener("input", () => {

    au.volume = volume3.value / 100;

    volume.value = volume3.value;
    volume.style.setProperty("--volumee", `${volume3.value}%`);

    volume3.style.setProperty(
        "--volumee",
        `${volume3.value}%`
    );

    speakkker();

});



// SPEAKER ICON

function speakkker(){

    let svg;

    if (volume.value > 66){
        svg = `<svg viewBox="0 0 64 64">
            <path transform="translate(2,11.149)" d="m23.477 39.911c1.4129 0 2.431-1.0389 2.431-2.431v-33.141c0-1.3921-1.0181-2.5349-2.4726-2.5349-1.0181 0-1.7038.43634-2.805 1.4752l-9.2046 8.6644c-.14545.12464-.31166.18698-.51945.18698h-6.2126c-2.9297 0-4.5088 1.5999-4.5088 4.7374v8.0411c0 3.1167 1.5791 4.7166 4.5088 4.7166h6.2126c.20779 0 .374.06234.51945.18698l9.2046 8.7475c.99732.93501 1.8285 1.3506 2.8466 1.3506z M34.864 29.959c.70647.49868 1.7246.35323 2.3271-.47787 1.6205-2.1817 2.5971-5.3815 2.5971-8.6436 0-3.262-.9766-6.441-2.5971-8.6436-.60255-.83111-1.5999-.97655-2.3271-.49868-.89345.62336-1.0181 1.683-.35319 2.5765 1.2051 1.6207 1.9323 4.0932 1.9323 6.5658 0 2.4726-.76881 4.9451-1.9531 6.5866-.62332.89345-.51945 1.9116.374 2.5349z M43.154 35.569c.81021.54023 1.8077.33245 2.3894-.49867 2.7426-3.8231 4.3426-8.9137 4.3426-14.233 0-5.3399-1.5583-10.451-4.3426-14.254-.60255-.81034-1.579-1.0181-2.3894-.47787-.78979.54021-.91447 1.558-.29106 2.4518 2.2647 3.3245 3.6779 7.6878 3.6779 12.28s-1.3923 8.9969-3.6779 12.28c-.60255.89345-.49872 1.9116.29106 2.4518z M51.527 41.241c.76894.51945 1.7872.31166 2.3898-.54021 3.8438-5.423 6.0255-12.446 6.0255-19.864s-2.2443-14.42-6.0255-19.864c-.60255-.87268-1.6209-1.0805-2.3898-.54021-.78936.56098-.91404 1.579-.31149 2.4518 3.3451 4.9244 5.423 11.241 5.423 17.952s-1.9945 13.132-5.423 17.952c-.60255.87268-.47787 1.8908.31149 2.4518z"/>
        </svg>`;
    } else if (volume.value > 33){
        svg = `<svg viewBox="0 0 64 64">
            <path transform="translate(2,11.149)" d="m23.477 39.911c1.4129 0 2.431-1.0389 2.431-2.431v-33.141c0-1.3921-1.0181-2.5349-2.4726-2.5349-1.0181 0-1.7038.43634-2.805 1.4752l-9.2046 8.6644c-.14545.12464-.31166.18698-.51945.18698h-6.2126c-2.9297 0-4.5088 1.5999-4.5088 4.7374v8.0411c0 3.1167 1.5791 4.7166 4.5088 4.7166h6.2126c.20779 0 .374.06234.51945.18698l9.2046 8.7475c.99732.93501 1.8285 1.3506 2.8466 1.3506z M34.864 29.959c.70647.49868 1.7246.35323 2.3271-.47787 1.6205-2.1817 2.5971-5.3815 2.5971-8.6436 0-3.262-.9766-6.441-2.5971-8.6436-.60255-.83111-1.5999-.97655-2.3271-.49868-.89345.62336-1.0181 1.683-.35319 2.5765 1.2051 1.6207 1.9323 4.0932 1.9323 6.5658 0 2.4726-.76881 4.9451-1.9531 6.5866-.62332.89345-.51945 1.9116.374 2.5349z"/>
        </svg>`;
    } else if (volume.value > 1){
        svg = `<svg viewBox="0 0 64 64">
            <path transform="translate(2,11.149)" d="m23.477 39.911c1.4129 0 2.431-1.0389 2.431-2.431v-33.141c0-1.3921-1.0181-2.5349-2.4726-2.5349-1.0181 0-1.7038.43634-2.805 1.4752l-9.2046 8.6644c-.14545.12464-.31166.18698-.51945.18698h-6.2126c-2.9297 0-4.5088 1.5999-4.5088 4.7374v8.0411c0 3.1167 1.5799 4.7166 4.5088 4.7166h6.2126c.20779 0 .374.06234.51945.18698l9.2046 8.7475c.99732.93501 1.8285 1.3506 2.8466 1.3506z M34.864 29.959c.70647.49868 1.7246.35323 2.3271-.47787 1.6205-2.1817 2.5971-5.3815 2.5971-8.6436 0-3.262-.9766-6.441-2.5971-8.6436-.60255-.83111-1.5999-.97655-2.3271-.49868-.89345.62336-1.0181 1.683-.35319 2.5765 1.2051 1.6207 1.9323 4.0932 1.9323 6.5658 0 2.4726-.76881 4.9451-1.9531 6.5866-.62332.89345-.51945 1.9116.374 2.5349z"/>
        </svg>`;
    } else {
        svg = `<svg viewBox="0 0 64 64">
            <path transform="translate(2,11.149)" d="m23.477 39.911c1.4129 0 2.431-1.0389 2.431-2.431v-33.141c0-1.3921-1.0181-2.5349-2.4726-2.5349-1.0181 0-1.7038.43634-2.805 1.4752l-9.2046 8.6644c-.14545.12464-.31166.18698-.51945.18698h-6.2126c-2.9297 0-4.5088 1.5999-4.5088 4.7374v8.0411c0 3.1167 1.5791 4.7166 4.5088 4.7166h6.2126c.20779 0 .374.06234.51945.18698l9.2046 8.7475c.99732.93501 1.8285 1.3506 2.8466 1.3506z"/>
        </svg>`;
    }

    vicon2.innerHTML = svg;
    vicon3.innerHTML = svg;

}

speakkker();


function loadlirikk(lyricsData){

    lyrics.innerHTML = "";
    lyrics.style.paddingTop = "0px";
    lyrics.style.paddingBottom = "0px";
    lyricItems = [];
    backgroundLyrics = [];
    wordActive = null;

    if (!lyricsData || !lyricsData.length) return;

    const addDots = (time) => {

        const dots = document.createElement("div");

        dots.className = "lyric-dots";
        dots.innerHTML = "<span></span><span></span><span></span>";

        lyrics.appendChild(dots);
        lyricItems.push({ time: time, el: dots });

    };

    if (lyricsData[0].time >= LYRIC_GAP_MIN) addDots(0);

    lyricsData.forEach((line, index) => {

        const p = document.createElement("p");
        const next = lyricsData[index + 1];

        p.dataset.time = line.time;
        p.dataset.index = index;
        if (line.voice === "b") p.classList.add("voice-secondary");

        const words = buildWords(line, next);

        words.forEach((w, i) => {

            if (i) p.append(" ");

            const span = document.createElement("span");

            span.className = "w";
            span.textContent = w.text;
            w.el = span;

            p.append(span);

        });

        if (line.bg?.text && Number.isFinite(line.bg.time)) {
            p.classList.add("has-background");

            const background = document.createElement("span");
            background.className = "lyric-background";

            const backgroundWords = buildWords(line.bg, null);
            backgroundWords.forEach((word, wordIndex) => {
                if (wordIndex) background.append(" ");

                const span = document.createElement("span");
                span.className = "w";
                span.textContent = word.text;
                word.el = span;
                background.append(span);
            });

            p.append(background);
            backgroundLyrics.push({
                el: background,
                owner: p,
                time: line.bg.time,
                end: line.bg.end ?? line.bg.time + 4,
                words: backgroundWords
            });
        }

        p.addEventListener("click", () => {
            resumeLyricFollow();
            au.currentTime = line.time + (currentSong.lyricOffset || 0);
        });

        lyrics.appendChild(p);
        lyricItems.push({ time: line.time, el: p, words });

        if (next && next.time - line.time >= LYRIC_GAP_MIN) {
            addDots(line.time + LYRIC_DOTS_DELAY);
        }

    });

    updateLyricEdgeSpace();

}

// SHORTCUT

document.addEventListener("keydown", (e) => {

    if (e.code === "Space") {
        // tombol yang sedang fokus sudah memicu click sendiri saat Space ditekan
        if (e.target.tagName === "BUTTON") return;
        e.preventDefault();
        togglePlayback();
    }

    if (e.ctrlKey && e.code === "ArrowRight") {
        e.preventDefault();
        nextSong();
    }

    if (e.ctrlKey && e.code === "ArrowLeft") {
        e.preventDefault();
        previousSong();
    }

    if (e.ctrlKey && e.code === "KeyP") {
        e.preventDefault();
        lyricsbtnt.click();
    }

});


// LOOP BUTTON

function toggleLoop() {
    au.loop = !au.loop;

    loopbtn.classList.toggle("active", au.loop);
    homeloop.classList.toggle("active", au.loop);
}

[loopbtn, homeloop].forEach(btn => {
    btn.addEventListener("click", toggleLoop);
});

// flexcontent
function flexxx(){
    if (rsect.style.display === "none"){
        lsectt.classList.add("hide");
    } else{
    }
}

// Lyrics TOGGLEE

const mobileMQ = window.matchMedia("(max-width: 480px)");
const lyricsSect = document.querySelector("#musicplayer .lyricssect");
const mobileLyricsSlot = document.getElementById("mobile-lyrics-slot");
const mobileControlsReveal = document.getElementById("mobile-controls-reveal");
const mobileControlElements = [
    document.querySelector("#musicplayer .progresssect"),
    document.querySelector("#musicplayer .controlerr"),
    document.querySelector("#musicplayer .volumesect"),
];
let mobileControlsTimer;

function showMobileControls() {
    musicplayer.classList.remove("mobile-controls-hidden");
    clearTimeout(mobileControlsTimer);
    scheduleMobileControlsHide();
}

function scheduleMobileControlsHide() {
    clearTimeout(mobileControlsTimer);
    if (!mobileMQ.matches || !mobileLyricsSlot.classList.contains("show") || !musicplayer.classList.contains("open")) return;

    mobileControlsTimer = setTimeout(() => {
        musicplayer.classList.add("mobile-controls-hidden");
    }, 6000);
}

function resetMobileControls() {
    clearTimeout(mobileControlsTimer);
    musicplayer.classList.remove("mobile-controls-hidden");
}

mobileControlsReveal.addEventListener("click", showMobileControls);
mobileControlElements.forEach(element => {
    element.addEventListener("pointerdown", showMobileControls);
});

function moveLyricsToCurrentLayout() {
    const target = mobileMQ.matches ? mobileLyricsSlot : rsect;
    if (lyricsSect.parentElement !== target) target.append(lyricsSect);
}

function transitionMobileMetadata(change) {
    const metadata = document.querySelector("#musicplayer .metadataa");
    const img = metadata.querySelector("img.coverr");
    const covers = metadata.querySelectorAll(".coverr");
    const info = metadata.querySelector(".minfo");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!mobileMQ.matches || !musicplayer.classList.contains("open") || reduceMotion) {
        change();
        return;
    }

    // ukur dulu sebelum animasi lama dibatalin, biar mulus kalo di-spam
    const first = img.getBoundingClientRect();
    const firstRadius = getComputedStyle(img).borderRadius;
    const firstInfo = info.getBoundingClientRect();

    [...covers, info].forEach(el => el.getAnimations()
        .filter(a => a.id === "cover-move")
        .forEach(a => a.cancel()));

    change();

    const last = img.getBoundingClientRect();
    const box = img.parentElement.getBoundingClientRect();
    const lastRadius = getComputedStyle(img).borderRadius;
    const lastInfo = info.getBoundingClientRect();
    const shrinking = last.width < first.width;

    const options = {
        duration: 450,
        easing: getComputedStyle(metadata).getPropertyValue("--transition").trim() || "ease",
    };

    const frame = (rect, radius, maskHeight) => ({
        left: `${rect.left - box.left}px`,
        top: `${rect.top - box.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        maxWidth: "none",
        transform: "none",
        borderRadius: radius,
        zIndex: -1,
        maskImage: "linear-gradient(to bottom, #000 calc(100% - 160px), transparent)",
        maskRepeat: "no-repeat",
        maskSize: `100% ${maskHeight}`,
    });

    // fade bawah ilang/muncul pelan-pelan, bukan langsung
    covers.forEach(el => {
        el.animate(
            [
                frame(first, firstRadius, shrinking ? "100%" : "500%"),
                frame(last, lastRadius, shrinking ? "500%" : "100%"),
            ],
            options
        ).id = "cover-move";
    });

    info.animate(
        [
            { transform: `translate(${firstInfo.left - lastInfo.left}px, ${firstInfo.top - lastInfo.top}px)` },
            { transform: "none" },
        ],
        options
    ).id = "cover-move";
}

function setLyricsView(show) {
    if (mobileMQ.matches) {
        rsect.classList.add("hide");
        rsect.classList.remove("view");
        lsectt.classList.remove("hide");
        transitionMobileMetadata(() => mobileLyricsSlot.classList.toggle("show", show));
        lyricsbtnt.classList.toggle("active", show);
        if (show) scheduleMobileControlsHide();
        else resetMobileControls();
        return;
    }

    rsect.classList.toggle("hide", !show);
    rsect.classList.toggle("view", show);
    lsectt.classList.toggle("hide", !show);
    lyricsbtnt.classList.toggle("active", show);
    if (show) {
        requestAnimationFrame(() => {
            updateLyricEdgeSpace();
            const item = lyricItems[lastIndex];
            if (!lyricUserScroll && item) lyrics.scrollTop = lyricTarget(item.el);
        });
    }
}

mobileLyricsSlot.addEventListener("transitionend", (event) => {
    if (event.target !== mobileLyricsSlot || event.propertyName !== "height" || !mobileLyricsSlot.classList.contains("show")) return;

    scheduleMobileControlsHide();
    updateLyricEdgeSpace();
    const item = lyricItems[lastIndex];
    if (!lyricUserScroll && item) lyrics.scrollTop = lyricTarget(item.el);
});

lyricsSect.addEventListener("transitionend", (event) => {
    if (event.propertyName !== "height" || !mobileLyricsSlot.classList.contains("show")) return;

    updateLyricEdgeSpace();
    const item = lyricItems[lastIndex];
    if (!lyricUserScroll && item) lyrics.scrollTop = lyricTarget(item.el);
});

lyricsSect.addEventListener("transitionrun", (event) => {
    if (event.target === lyricsSect && event.propertyName === "height") {
        followActiveLyricDuringResize();
    }
});

lyricsbtnt.addEventListener("click", () => {
    const isHidden = mobileMQ.matches
        ? !mobileLyricsSlot.classList.contains("show")
        : rsect.classList.contains("hide");
    setLyricsView(isHidden);
});

mobileMQ.addEventListener("change", () => {
    moveLyricsToCurrentLayout();
    setLyricsView(!mobileMQ.matches);
    resetMobileControls();
});

musicplayer.addEventListener("transitionend", (event) => {
    if (event.target !== musicplayer || event.propertyName !== "transform") return;
    if (musicplayer.classList.contains("open")) scheduleMobileControlsHide();
    else resetMobileControls();
});

moveLyricsToCurrentLayout();
setLyricsView(!mobileMQ.matches);
flexxx();

// media metadata for navigator bar
function updateMediaSession(song) {
    if (!('mediaSession' in navigator)) return;

    const album = getAlbum(song);
    const coverSrc = album ? album.cover : '';

    navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
        artwork: coverSrc ? [
            { src: coverSrc, sizes: '512x512', type: 'image/jpeg' }
        ] : []
    });

    navigator.mediaSession.setActionHandler('play', () => au.play());
    navigator.mediaSession.setActionHandler('pause', () => au.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => {
        cs--;
        if (cs < 0) cs = songs.length - 1;
        lss(); au.play();
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
        cs++;
        if (cs >= songs.length) cs = 0;
        lss(); au.play();
    });
}

closemp.addEventListener("click", () => {
    if (musicplayer.classList.contains("open")) {
        musicplayer.classList.remove("open");
    } else {
        musicplayer.classList.add("open");
    }
})

const closempHp = document.querySelector(".closemp-hp");
let closeSwipeStart = null;
let closeSwipePointerId = null;

closempHp.addEventListener("pointerdown", (event) => {
    if (!mobileMQ.matches || event.pointerType === "mouse") return;

    closeSwipeStart = { x: event.clientX, y: event.clientY };
    closeSwipePointerId = event.pointerId;
});

closempHp.addEventListener("pointerup", (event) => {
    if (!closeSwipeStart || event.pointerId !== closeSwipePointerId) return;

    const deltaX = event.clientX - closeSwipeStart.x;
    const deltaY = event.clientY - closeSwipeStart.y;
    closeSwipeStart = null;
    closeSwipePointerId = null;

    if (deltaY >= 70 && deltaY > Math.abs(deltaX)) {
        musicplayer.classList.remove("open");
    }
});

closempHp.addEventListener("pointercancel", () => {
    closeSwipeStart = null;
    closeSwipePointerId = null;
});