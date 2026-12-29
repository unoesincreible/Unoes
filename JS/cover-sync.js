const DEEZER_ALBUM_SEARCH = "https://api.deezer.com/search/album";
const DEEZER_TRACK_SEARCH = "https://api.deezer.com/search/track";
const COVER_CACHE_KEY = "unoes-deezer-covers";

function normalizeCoverText(text) {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function normalizeCoverTitle(title) {
    return normalizeCoverText(
        title.replace(/\s*\(?\s*(?:feat\.?|ft\.?|featuring)\s+.*$/i, "")
    );
}

function albumArtists(album) {
    return album.artist;
}

function artistMatches(candidate, artists) {
    const normalizedCandidate = normalizeCoverText(candidate);

    return artists.some(artist => {
        const normalizedArtist = normalizeCoverText(artist);
        return normalizedArtist && (
            normalizedCandidate.includes(normalizedArtist) ||
            normalizedArtist.includes(normalizedCandidate)
        );
    });
}

function imageLoads(src) {
    return new Promise(resolve => {
        const image = new Image();
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
        image.src = src;
    });
}

function searchDeezer(query, endpoint = DEEZER_ALBUM_SEARCH) {
    return new Promise((resolve, reject) => {
        const callback = `deezerCover_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const script = document.createElement("script");
        const cleanup = () => {
            clearTimeout(timeout);
            delete window[callback];
            script.remove();
        };
        const timeout = setTimeout(() => {
            cleanup();
            reject(new Error("Deezer search timed out."));
        }, 8000);

        window[callback] = data => {
            cleanup();
            resolve(data);
        };
        script.onerror = () => {
            cleanup();
            reject(new Error("Deezer search failed to load."));
        };
        script.src = `${endpoint}?q=${encodeURIComponent(query)}&limit=25&output=jsonp&callback=${callback}`;
        document.head.append(script);
    });
}

async function findDeezerCover(album) {
    const endpoint = album.single ? DEEZER_TRACK_SEARCH : DEEZER_ALBUM_SEARCH;
    const data = await searchDeezer(album.name, endpoint);
    if (data.error || !data.data?.length) return null;

    const exactMatches = data.data.filter(item =>
        album.single
            ? normalizeCoverTitle(item.title) === normalizeCoverTitle(album.name) ||
                normalizeCoverTitle(item.title_short || "") === normalizeCoverTitle(album.name)
            : normalizeCoverText(item.title) === normalizeCoverText(album.name) ||
                (item.record_type === "single" &&
                    normalizeCoverTitle(item.title) === normalizeCoverTitle(album.name))
    );
    if (!exactMatches.length) return null;

    const artistMatch = exactMatches.find(item =>
        artistMatches(item.artist.name, albumArtists(album))
    );
    const result = artistMatch || (exactMatches.length === 1 ? exactMatches[0] : null);

    return album.single
        ? result?.album?.cover_xl || result?.album?.cover_big || null
        : result?.cover_xl || result?.cover_big || null;
}

function readCoverCache() {
    try {
        return JSON.parse(localStorage.getItem(COVER_CACHE_KEY) || "{}");
    } catch {
        return {};
    }
}

async function resolveMissingCover(album, cache) {
    if (await imageLoads(album.cover)) return;

    let remoteCover = cache[album.key];
    if (!remoteCover || !(await imageLoads(remoteCover))) {
        remoteCover = await findDeezerCover(album);
    }
    if (!remoteCover) return;

    album.cover = remoteCover;
    cache[album.key] = remoteCover;
    const coverSong = songs.find(song => getAlbum(song).key === album.key);
    if (coverSong) coverSong.albumCover = remoteCover;

    if (!currentSong || getAlbum(currentSong).key !== album.key) return;

    cover.src = remoteCover;
    hcover.src = remoteCover;
    rightCover.src = remoteCover;
    const coverBackground = `url("${new URL(remoteCover, document.baseURI).href}")`;
    musicplayer.style.setProperty("--cover", coverBackground);
    rightCover.closest(".rightsect").style.setProperty("--cover", coverBackground);
    loadColors(album, currentSong);
    updateMediaSession(currentSong);
}

async function fetchMissingAlbumCovers() {
    const cache = readCoverCache();
    const seenAlbumKeys = new Set();

    await Promise.all(songs.map(async song => {
        const album = getAlbum(song);
        if (seenAlbumKeys.has(album.key)) return;
        seenAlbumKeys.add(album.key);

        try {
            await resolveMissingCover(album, cache);
        } catch (error) {
            console.warn(`Cover lookup failed for ${album.key}:`, error);
        }
    }));

    try {
        localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // The cover still works for this page load if storage is unavailable.
    }
}

fetchMissingAlbumCovers();
