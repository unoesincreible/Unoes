const ANIMATED_COVER_API = "https://artwork.m8tec.top/api/v1/artwork/search";
const ANIMATED_COVER_CACHE = "unoes-animated-covers";
let animatedCoverInstance = null;
let animatedCoverRequest = 0;

function readAnimatedCoverCache() {
    try {
        return JSON.parse(localStorage.getItem(ANIMATED_COVER_CACHE) || "{}");
    } catch {
        return {};
    }
}

function writeAnimatedCoverCache(cache) {
    try {
        localStorage.setItem(ANIMATED_COVER_CACHE, JSON.stringify(cache));
    } catch {
        // The cache is optional; playback can still work in memory.
    }
}

function stopAnimatedCover() {
    animatedCoverRequest++;

    if (animatedCoverInstance) {
        animatedCoverInstance.destroy();
        animatedCoverInstance = null;
    }

    if (animatedCover) {
        animatedCover.pause();
        animatedCover.hidden = true;
        animatedCover.removeAttribute("src");
        animatedCover.load();
        animatedCover.classList.remove("active");
    }
}

function startAnimatedCover(src, request = animatedCoverRequest) {
    if (!animatedCover || !src) return;

    animatedCover.hidden = true;
    animatedCover.poster = cover.currentSrc || cover.src;

    if (animatedCoverInstance) {
        animatedCoverInstance.destroy();
        animatedCoverInstance = null;
    }

    const revealWhenReady = () => {
        if (request !== animatedCoverRequest) return;
        if (animatedCover.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            animatedCover.classList.add("active");
            animatedCover.hidden = false;
        }
    };
    animatedCover.addEventListener("loadeddata", revealWhenReady, { once: true });

    if (typeof Hls !== "undefined" && Hls.isSupported()) {
        animatedCoverInstance = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 10,
            maxBufferLength: 8,
            maxMaxBufferLength: 16,
            maxBufferSize: 30 * 1000 * 1000,
        });
        animatedCoverInstance.loadSource(src);
        animatedCoverInstance.attachMedia(animatedCover);
        animatedCoverInstance.on(Hls.Events.MANIFEST_PARSED, () => {
            syncAnimatedCoverVisibility();
        });
    } else if (animatedCover.canPlayType("application/vnd.apple.mpegurl")) {
        animatedCover.src = src;
        syncAnimatedCoverVisibility();
    } else {
        return;
    }

}

function syncAnimatedCoverVisibility() {
    if (!animatedCover) return;

    if (musicplayer.classList.contains("open") && !document.hidden) {
        animatedCover.play().catch(() => {});
    } else {
        animatedCover.pause();
    }
}

const animatedCoverVisibilityObserver = new MutationObserver(syncAnimatedCoverVisibility);
animatedCoverVisibilityObserver.observe(musicplayer, {
    attributes: true,
    attributeFilter: ["class"],
});
document.addEventListener("visibilitychange", syncAnimatedCoverVisibility);

async function applyAnimatedCover(song) {
    stopAnimatedCover();
    const request = animatedCoverRequest;
    const album = getAlbum(song);
    const cache = readAnimatedCoverCache();

    if (Object.prototype.hasOwnProperty.call(cache, album.key)) {
        if (cache[album.key]) startAnimatedCover(cache[album.key], request);
        return;
    }

    try {
        const params = new URLSearchParams({
            artist: album.artist[0],
            album: album.name,
        });
        const response = await fetch(`${ANIMATED_COVER_API}?${params}`, {
            headers: { Accept: "application/json" },
        });

        if (!response.ok) throw new Error(`Animated cover request failed: ${response.status}`);

        const contentType = response.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
            const text = await response.text();
            if (!text || text.toLowerCase().includes("no animated artwork")) {
                cache[album.key] = null;
                writeAnimatedCoverCache(cache);
            }
            return;
        }

        const data = await response.json();
        if (request !== animatedCoverRequest) return;

        const src = data.url || data.url_tall || null;
        cache[album.key] = src;
        writeAnimatedCoverCache(cache);

        if (src) startAnimatedCover(src, request);
    } catch (error) {
        console.warn(`Animated cover lookup failed for ${album.key}:`, error);
    }
}
