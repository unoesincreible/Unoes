
const fs = require("fs");
const path = require("path");

const { songs, getAlbum } = require("./JS/songlist.js");

const OUTPUT = path.join(__dirname, "Album", "Covers");

function normalize(text) {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function normalizeTrackTitle(text) {
    return normalize(text.replace(/\s*\(?\s*(?:feat\.?|ft\.?|featuring)\s+.*$/i, ""));
}

function* getAlbumsFromSongs() {
    const seenAlbumKeys = new Set();

    for (const song of songs) {
        const album = getAlbum(song);
        if (seenAlbumKeys.has(album.key)) continue;
        seenAlbumKeys.add(album.key);
        yield album;
    }
}

function matchArtist(deezerArtist, albumArtists) {
    const candidate = normalize(deezerArtist);

    return albumArtists.some(artist =>
        artist &&
        normalize(artist) &&
        (candidate.includes(normalize(artist)) ||
            normalize(artist).includes(candidate))
    );
}

async function findCover(album) {
    const query = encodeURIComponent(album.name);
    const endpoint = album.single ? "track" : "album";

    const response = await fetch(
        `https://api.deezer.com/search/${endpoint}?q=${query}&limit=25`
    );

    const data = await response.json();

    if (data.error || !data.data?.length) {
        return null;
    }

    const exactMatches = data.data.filter(item => album.single
        ? normalizeTrackTitle(item.title) === normalizeTrackTitle(album.name) ||
            normalizeTrackTitle(item.title_short || "") === normalizeTrackTitle(album.name)
        : normalize(item.title) === normalize(album.name) ||
            (item.record_type === "single" &&
                normalizeTrackTitle(item.title) === normalizeTrackTitle(album.name))
    );

    if (!exactMatches.length) return null;

    const artistMatch = exactMatches.find(item => matchArtist(item.artist.name, album.artist));

    if (artistMatch) return artistMatch;

    // Unique exact title can be accepted as a fallback.
    if (exactMatches.length === 1) {
        return exactMatches[0];
    }

    return null;
}

async function downloadCover(album, result) {
    const imageUrl = album.single
        ? result.album?.cover_xl || result.album?.cover_big
        : result.cover_xl || result.cover_big;

    if (!imageUrl) return null;

    const response = await fetch(imageUrl);

    if (!response.ok) return null;

    const buffer = Buffer.from(await response.arrayBuffer());

    const filename = `${album.key}.jpg`;
    const destination = path.join(OUTPUT, filename);

    fs.writeFileSync(destination, buffer);

    return `Album/Covers/${filename}`;
}

function updateAlbumFile(updates) {
    const file = path.join(__dirname, "JS", "songlist.js");

    let source = fs.readFileSync(file, "utf8");
    for (const [key, cover] of updates) {
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const existingCoverPattern = new RegExp(
            `(albumkey:\\s*["']${escapedKey}["'],\\s*)albumCover:\\s*["'][^"']*["'],`
        );
        const albumKeyPattern = new RegExp(
            `(albumkey:\\s*["']${escapedKey}["'],)`
        );

        if (existingCoverPattern.test(source)) {
            source = source.replace(
                existingCoverPattern,
                (_, prefix) => `${prefix}albumCover: "${cover}",`
            );
            continue;
        }

        if (!albumKeyPattern.test(source)) {
            console.log(`Could not update: ${key}`);
            continue;
        }

        source = source.replace(
            albumKeyPattern,
            (_, prefix) => `${prefix}\n    albumCover: "${cover}",`
        );
    }

    fs.writeFileSync(file, source);
}

async function fetchMissingCovers() {
    fs.mkdirSync(OUTPUT, { recursive: true });

    const updates = [];
    const errors = [];

    for (const album of getAlbumsFromSongs()) {
        const existingCover = path.resolve(__dirname, album.cover);
        if (fs.existsSync(existingCover)) continue;

        console.log(`\nSearching: ${album.name}`);

        try {
            const result = await findCover(album);

            if (!result) {
                errors.push({ key: album.key, message: "No reliable match found." });
                console.log("No reliable match found.");
                continue;
            }

            const cover = await downloadCover(album, result);

            if (!cover) {
                errors.push({ key: album.key, message: "Download failed." });
                console.log("Download failed.");
                continue;
            }

            updates.push({
                key: album.key,
                cover,
                title: result.title,
                artist: result.artist.name,
            });

            console.log(`Found: ${result.title}`);
            console.log(`Artist: ${result.artist.name}`);
            console.log(`Saved: ${cover}`);

        } catch (error) {
            errors.push({ key: album.key, message: error.message });
            console.log(`Error: ${error.message}`);
        }
    }

    if (updates.length) {
        updateAlbumFile(updates.map(({ key, cover }) => [key, cover]));
    }

    return { updates, errors };
}

if (require.main === module) {
    fetchMissingCovers().then(({ updates, errors }) => {
        console.log(`\nFinished! ${updates.length} covers updated.`);
        if (errors.length) {
            console.error(`${errors.length} cover(s) could not be fetched.`);
            process.exitCode = 1;
        }
    }).catch(error => {
        console.error(`Cover fetch failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { fetchMissingCovers };
