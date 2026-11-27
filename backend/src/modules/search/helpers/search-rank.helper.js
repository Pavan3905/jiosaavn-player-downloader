const COMPILATION_PATTERN = /\b(best of|top \d+|hits of|world music day|blockbuster|evergreen|monsoon|summer|romantic hits|party hits|jukebox|mashup|lofi|slowed|reverb)\b/i;

const decodeBasic = (str = '') =>
    String(str)
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#0?39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();

const normalizeText = (str = '') =>
    decodeBasic(str)
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const stripBracketSuffix = (str = '') =>
    normalizeText(decodeBasic(str).replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));

export const extractDateFromImage = (image) => {
    const url = Array.isArray(image)
        ? (image[image.length - 1]?.url || image[0]?.url || '')
        : (typeof image === 'string' ? image : '');
    if (!url) return null;

    const fullMatch = url.match(/-(20\d{2}|19\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{6}(?:[-.]|$)/);
    if (fullMatch) {
        return `${fullMatch[1]}-${fullMatch[2]}-${fullMatch[3]}`;
    }
    const shortMatch = url.match(/-(20\d{2}|19\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[-.]|$)/);
    if (shortMatch) {
        return `${shortMatch[1]}-${shortMatch[2]}-${shortMatch[3]}`;
    }
    return null;
};

export const getReleaseTimestamp = (item) => {
    const rel = item?.releaseDate || extractDateFromImage(item?.image);
    if (rel) {
        const parsed = Date.parse(rel);
        if (Number.isFinite(parsed)) return parsed;
    }
    const year = Number.parseInt(item?.year, 10);
    if (Number.isFinite(year) && year > 1900) {
        return Date.UTC(year, 0, 1);
    }
    return 0;
};

const computeTextMatch = (target, queryNorm, queryTokens) => {
    const t = normalizeText(target);
    const tClean = stripBracketSuffix(target);
    if (!t) return 0;
    if (t === queryNorm || tClean === queryNorm) return 60;
    if (t.startsWith(queryNorm) || tClean.startsWith(queryNorm)) return 44;
    if (t.includes(queryNorm)) return 32;
    if (!queryTokens.length) return 0;
    const matched = queryTokens.filter((tok) => t.includes(tok)).length;
    return (matched / queryTokens.length) * 24;
};

export const rankSongs = (songs, query, sort = 'smart') => {
    if (!Array.isArray(songs) || !songs.length) return [];
    const queryNorm = normalizeText(query);
    const queryTokens = queryNorm.split(' ').filter(Boolean);
    const now = Date.now();

    const scored = songs.map((song, originalIndex) => {
        const ts = getReleaseTimestamp(song);
        const daysOld = ts > 0 ? Math.max(0, (now - ts) / 86400000) : 36500;
        const playCount = Number(song.playCount) || 0;

        const titleMatch = computeTextMatch(song.name || '', queryNorm, queryTokens);
        const albumMatch = computeTextMatch(song.album?.name || '', queryNorm, queryTokens) * 0.7;
        const artistNames = Array.isArray(song.artists?.primary)
            ? song.artists.primary.map((a) => a.name).join(' ')
            : '';
        const artistMatch = computeTextMatch(artistNames, queryNorm, queryTokens) * 0.65;

        const isCompilation = COMPILATION_PATTERN.test(song.album?.name || '');
        const recencyScore =
            daysOld <= 100 ? Math.max(24, 62 - daysOld * 0.38) :
            daysOld <= 365 ? 22 - ((daysOld - 100) / 265) * 10 :
            daysOld <= 730 ? 8 : 0;

        const popularityScore = playCount > 0 ? Math.min(24, Math.log10(playCount + 10) * 2.8) : 0;
        const relevance = Math.max(titleMatch, albumMatch, artistMatch);
        const spamPenalty = (playCount < 1500 && daysOld > 90 && relevance < 45) ? -14 : 0;
        const compilationPenalty = isCompilation ? -18 : 0;

        const smartScore =
            relevance * 1.15 +
            recencyScore +
            popularityScore +
            compilationPenalty +
            spamPenalty -
            originalIndex * 0.35;

        return { song, ts, smartScore, relevance, playCount };
    });

    if (sort === 'latest') {
        scored.sort((a, b) => {
            if (b.ts !== a.ts) return b.ts - a.ts;
            if (b.relevance !== a.relevance) return b.relevance - a.relevance;
            return b.playCount - a.playCount;
        });
    } else {
        scored.sort((a, b) => b.smartScore - a.smartScore);
    }

    // Deduplicate compilation re-uploads sharing the exact same clean song title
    const seenClean = new Set();
    const deduped = [];
    for (const entry of scored) {
        const cleanTitle = stripBracketSuffix(entry.song.name || '');
        const primaryArtist = normalizeText(entry.song.artists?.primary?.[0]?.name || '');
        const dedupeKey = cleanTitle ? `${cleanTitle}::${primaryArtist}` : entry.song.id;
        if (seenClean.has(dedupeKey)) continue;
        seenClean.add(dedupeKey);
        deduped.push(entry.song);
    }
    return deduped;
};

export const rankAlbums = (albums, query) => {
    if (!Array.isArray(albums) || !albums.length) return [];
    const queryNorm = normalizeText(query);
    const queryTokens = queryNorm.split(' ').filter(Boolean);
    const now = Date.now();

    return [...albums]
        .map((album, idx) => {
            const name = album.name || album.title || '';
            const ts = getReleaseTimestamp(album);
            const daysOld = ts > 0 ? Math.max(0, (now - ts) / 86400000) : 36500;
            const match = computeTextMatch(name, queryNorm, queryTokens);
            const isSingleFromMovie = /\(from\s+/i.test(decodeBasic(name));
            const recency = daysOld <= 45 ? 24 : daysOld <= 365 ? 14 : 0;
            const score = match + recency + (isSingleFromMovie ? -16 : 10) - idx * 0.5;
            return { album, score };
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.album);
};

export const pickTopResult = ({ query, topQuery = [], songs = [], albums = [], artists = [], playlists = [] }) => {
    const queryNorm = normalizeText(query);
    const queryTokens = queryNorm.split(' ').filter(Boolean);

    const hint = topQuery?.[0];
    const hintType = hint?.type;

    const topArtist = artists[0];
    const topAlbum = albums[0];
    const topSong = songs[0];
    const topPlaylist = playlists[0];

    const artistMatch = topArtist ? computeTextMatch(topArtist.name || '', queryNorm, queryTokens) : 0;
    const albumMatch = topAlbum ? computeTextMatch(topAlbum.name || '', queryNorm, queryTokens) : 0;
    const songMatch = topSong ? computeTextMatch(topSong.name || '', queryNorm, queryTokens) : 0;

    // 1. Strong Artist Intent (user searched an artist name like "Arijit Singh", "Anirudh")
    const artistHasPhoto = Boolean(topArtist?.image?.[0]?.url && !topArtist.image[0].url.includes('artist-default'));
    if (topArtist && (hintType === 'artist' || (artistMatch >= 50 && hintType !== 'song' && hintType !== 'album' && artistHasPhoto))) {
        return { ...topArtist, _kind: 'artists' };
    }

    // 2. Strong Movie / Album Intent (autocomplete says album, exact album match, or movie soundtrack songs)
    const fromMovieCount = songs.filter((s) =>
        normalizeText(s.name || '').includes(`from ${queryNorm}`) ||
        normalizeText(s.album?.name || '').includes(queryNorm)
    ).length;

    if (
        topAlbum &&
        (hintType === 'album' ||
            (albumMatch >= 44 && songMatch < 60 && hintType !== 'song') ||
            (fromMovieCount >= 3 && albumMatch >= 24 && hintType !== 'song'))
    ) {
        return { ...topAlbum, _kind: 'albums' };
    }

    // 3. Playlist Intent
    if (topPlaylist && hintType === 'playlist') {
        return { ...topPlaylist, _kind: 'playlists' };
    }

    // 4. Song Intent (default fallback or exact song match)
    if (topSong) {
        return { ...topSong, _kind: 'songs' };
    }
    if (topAlbum) return { ...topAlbum, _kind: 'albums' };
    if (topArtist) return { ...topArtist, _kind: 'artists' };
    if (topPlaylist) return { ...topPlaylist, _kind: 'playlists' };
    return null;
};
