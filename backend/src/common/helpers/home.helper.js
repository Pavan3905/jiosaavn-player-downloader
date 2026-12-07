import { Endpoints } from '../constants/index.js';
import { createImageLinks } from './link.helper.js';
import { useFetch } from './fetch.helper.js';
import { createSongPayload } from '../../modules/songs/helpers/index.js';

const HOME_LANGUAGES = ['Hindi', 'Kannada', 'Telugu', 'Tamil', 'Malayalam', 'Punjabi'];
const HOME_FRESH_TTL_MS = 2 * 60 * 1000;
const HOME_STALE_TTL_MS = 15 * 60 * 1000;

let homeCache = null;
let pendingHomePromise = null;

const pluralizeType = (type) => {
    if (type === 'album') return 'albums';
    if (type === 'playlist') return 'playlists';
    if (type === 'artist') return 'artists';
    return 'songs';
};

const normalizeFeedItems = (items, normalize) => Array.isArray(items)
    ? items.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        try {
            const normalized = normalize(item);
            return normalized ? [normalized] : [];
        } catch {
            return [];
        }
    })
    : [];

export const sanitizeHomeText = (value) => {
    if (!value) return '';
    return String(value)
        .replace(/&quot;/gi, '"')
        .replace(/&#039;|&#39;/gi, "'")
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/''/g, '"')
        .replace(/(\bFrom\s+|[(["])"\s+/gi, '$1"')
        .replace(/^"\s+/, '"')
        .replace(/\s+"([)\],]|$)/g, '"$1')
        .replace(/\s{2,}/g, ' ')
        .trim();
};

const normalizeTitleForDedupe = (rawTitle) => sanitizeHomeText(rawTitle)
    .toLowerCase()
    .replace(/\((?:from|feat\.?|ft\.?|with)\b[^)]*\)/gi, ' ')
    .replace(/\s*-\s*single\b/gi, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const extractLeadArtistKey = (item) => {
    if (!item || item.cardType === 'playlists' || item.type === 'playlist') return '';
    const primary = item.artists?.primary;
    const rawArtist = Array.isArray(primary) && primary.length
        ? primary[0]?.name
        : (item.subtitle || item.artist || '');
    return sanitizeHomeText(rawArtist).split(',')[0].toLowerCase().replace(/\s{2,}/g, ' ').trim();
};

export const getFeedItemDedupeKey = (item) => {
    if (!item) return '';
    const kind = item.cardType || pluralizeType(item.type);
    const titleKey = normalizeTitleForDedupe(item.name || item.title || '');
    if (!titleKey) return '';
    const artistKey = extractLeadArtistKey(item);
    return `${kind}::${titleKey}::${artistKey}`;
};

export const dedupeFeedItems = (items = []) => {
    const seenIds = new Set();
    const seenKeys = new Set();
    const out = [];
    for (const item of items) {
        if (!item?.id || seenIds.has(item.id)) continue;
        const key = getFeedItemDedupeKey(item);
        if (key && seenKeys.has(key)) continue;
        seenIds.add(item.id);
        if (key) seenKeys.add(key);
        out.push(item);
    }
    return out;
};

const sanitizeItemTextFields = (item) => {
    if (!item) return item;
    return {
        ...item,
        name: sanitizeHomeText(item.name || item.title || ''),
        ...(item.title ? { title: sanitizeHomeText(item.title) } : {}),
        ...(item.subtitle ? { subtitle: sanitizeHomeText(item.subtitle) } : {}),
        ...(item.album?.name ? { album: { ...item.album, name: sanitizeHomeText(item.album.name) } } : {})
    };
};

const normalizeBrowseItem = (raw) => {
    if (!raw || typeof raw !== 'object' || !raw.id) return null;
    if (raw.type === 'song') {
        const song = normalizeFeedSong(raw);
        return song ? sanitizeItemTextFields({ ...song, cardType: 'songs' }) : null;
    }

    const cardType = pluralizeType(raw.type);
    const primaryArtists = raw.more_info?.artistMap?.primary_artists;
    const artistText = Array.isArray(primaryArtists) && primaryArtists.length
        ? primaryArtists.map((artist) => artist?.name).filter(Boolean).join(', ')
        : raw.subtitle || raw.more_info?.firstname || '';

    const cleanName = sanitizeHomeText(raw.title || raw.name || 'Untitled') || 'Untitled';
    const releaseDate = raw.more_info?.release_date;
    return {
        id: raw.id,
        name: cleanName,
        title: cleanName,
        type: raw.type || 'playlist',
        cardType,
        subtitle: sanitizeHomeText(artistText),
        year: raw.year || (typeof releaseDate === 'string' ? releaseDate.slice(0, 4) : null),
        songCount: raw.more_info?.song_count ? Number(raw.more_info.song_count) : null,
        lastUpdated: raw.more_info?.last_updated ? Number(raw.more_info.last_updated) : 0,
        image: createImageLinks(typeof raw.image === 'string' ? raw.image : ''),
        url: raw.perma_url || ''
    };
};

const normalizeSearchPlaylist = (raw) => {
    if (!raw || typeof raw !== 'object' || !raw.id) return null;
    const cleanName = sanitizeHomeText(raw.title || raw.name || 'Playlist') || 'Playlist';
    return {
        id: raw.id,
        name: cleanName,
        title: cleanName,
        type: 'playlist',
        cardType: 'playlists',
        subtitle: raw.more_info?.song_count ? `${raw.more_info.song_count} tracks` : sanitizeHomeText(raw.subtitle || 'Playlist'),
        songCount: raw.more_info?.song_count ? Number(raw.more_info.song_count) : null,
        image: createImageLinks(typeof raw.image === 'string' ? raw.image : ''),
        url: raw.perma_url || ''
    };
};

const normalizeFeedSong = (song) => {
    if (!song || typeof song !== 'object' || !song.id) return null;
    const moreInfo = song.more_info && typeof song.more_info === 'object' ? song.more_info : {};
    const artistMap = moreInfo.artistMap && typeof moreInfo.artistMap === 'object' ? moreInfo.artistMap : {};
    const safeArtists = (artists) => Array.isArray(artists)
        ? artists.filter((artist) => artist && typeof artist === 'object')
        : [];
    return createSongPayload({
        ...song,
        image: typeof song.image === 'string' ? song.image : '',
        more_info: {
            ...moreInfo,
            artistMap: {
                ...artistMap,
                primary_artists: safeArtists(artistMap.primary_artists),
                featured_artists: safeArtists(artistMap.featured_artists),
                artists: safeArtists(artistMap.artists)
            }
        }
    });
};

const buildLanguageShelf = async (language, releaseYear, bypassCache) => {
    const query = `new ${language.toLowerCase()} songs ${releaseYear}`;
    const { data } = await useFetch({
        endpoint: Endpoints.search.songs,
        params: { q: query, p: 1, n: 24 },
        bypassCache
    });

    const results = normalizeFeedItems(data?.results, normalizeFeedSong);
    const langMatched = results.filter(
        (song) => song && (song.language || '').toLowerCase() === language.toLowerCase()
    );
    const pool = langMatched.length >= 6 ? langMatched : results;

    const currentYearItems = pool.filter((song) => Number.parseInt(song.year, 10) >= releaseYear);
    const recentItems = currentYearItems.length >= 6
        ? currentYearItems
        : pool.filter((song) => Number.parseInt(song.year, 10) >= releaseYear - 1);

    const ordered = (recentItems.length >= 4 ? recentItems : pool)
        .sort((a, b) => (Date.parse(b.releaseDate) || 0) - (Date.parse(a.releaseDate) || 0))
        .map((song) => sanitizeItemTextFields({ ...song, cardType: 'songs' }));

    const items = dedupeFeedItems(ordered).slice(0, 12);

    return {
        key: `songs-${language.toLowerCase()}`,
        id: 'songs',
        language,
        title: `Latest ${language}`,
        items
    };
};

const buildHomePayload = async (bypassCache = false) => {
    const releaseYear = new Date().getFullYear();

    // Build a useful home feed from any available source. A temporary failure
    // in the browse modules endpoint should not discard playlist/song results.
    const [browseResult, latestPlaylistsResult, ...languageShelves] = await Promise.all([
        useFetch({ endpoint: Endpoints.modules, params: {}, bypassCache }).catch(() => null),
        useFetch({
            endpoint: Endpoints.search.playlists,
            params: { q: `trending hits ${releaseYear}`, p: 1, n: 15 },
            bypassCache
        }).catch(() => null),
        ...HOME_LANGUAGES.map((lang) => buildLanguageShelf(lang, releaseYear, bypassCache).catch(() => null))
    ]);

    const shelves = [];
    const modules = browseResult?.data;

    // 1. Fresh playlists (latest year trending playlists + recently updated editorial playlists)
    const freshSearchPlaylists = Array.isArray(latestPlaylistsResult?.data?.results)
        ? latestPlaylistsResult.data.results.map(normalizeSearchPlaylist)
        : [];
    const editorialPlaylists = normalizeFeedItems(modules?.top_playlists, normalizeBrowseItem)
        .sort((a, b) => (b.lastUpdated || 0) - (a.lastUpdated || 0));

    const mergedPlaylists = dedupeFeedItems([...freshSearchPlaylists, ...editorialPlaylists]);

    if (mergedPlaylists.length) {
        shelves.push({
            key: 'latest-playlists',
            id: 'playlists',
            language: 'Playlists',
            title: `Latest Playlists ${releaseYear}`,
            items: mergedPlaylists.slice(0, 15)
        });
    }

    if (modules) {
        const newReleases = dedupeFeedItems(
            normalizeFeedItems(modules.new_albums, normalizeBrowseItem)
        ).slice(0, 15);
        if (newReleases.length) {
            shelves.push({
                key: 'new-releases',
                id: 'mixed',
                language: 'New',
                title: 'New Releases',
                items: newReleases
            });
        }

        const newReleaseIds = new Set(newReleases.map((item) => item.id));
        const newReleaseKeys = new Set(newReleases.map(getFeedItemDedupeKey).filter(Boolean));
        const allTrending = dedupeFeedItems(
            normalizeFeedItems(modules.new_trending, normalizeBrowseItem)
        );
        const uniqueTrending = allTrending.filter(
            (item) => !newReleaseIds.has(item.id) && !newReleaseKeys.has(getFeedItemDedupeKey(item))
        );
        const leadNewKey = getFeedItemDedupeKey(newReleases[0]);
        const trendingItems = dedupeFeedItems(
            uniqueTrending.length >= 6
                ? uniqueTrending
                : [
                    ...uniqueTrending,
                    ...allTrending.filter((item) => item.id !== newReleases[0]?.id && (!leadNewKey || getFeedItemDedupeKey(item) !== leadNewKey))
                ]
        ).slice(0, 15);

        if (trendingItems.length) {
            shelves.push({
                key: 'trending-now',
                id: 'mixed',
                language: 'Trending',
                title: 'Trending Now',
                items: dedupeFeedItems(trendingItems)
            });
        }

        const chartItems = dedupeFeedItems(
            normalizeFeedItems(modules.charts, normalizeBrowseItem)
        ).slice(0, 12);
        if (chartItems.length) {
            shelves.push({
                key: 'top-charts',
                id: 'playlists',
                language: 'Charts',
                title: 'Top Charts',
                items: chartItems
            });
        }
    }

    for (const shelf of languageShelves) {
        if (shelf && shelf.items.length > 0) {
            shelves.push(shelf);
        }
    }

    return {
        generatedAt: Date.now(),
        shelves
    };
};

const refreshHomeCache = (bypassCache = false) => {
    if (!bypassCache && pendingHomePromise) return pendingHomePromise;
    pendingHomePromise = buildHomePayload(bypassCache)
        .then((payload) => {
            if (payload.shelves.length > 0) {
                homeCache = { data: payload, timestamp: Date.now() };
            }
            return payload;
        })
        .finally(() => {
            pendingHomePromise = null;
        });
    return pendingHomePromise;
};

export const getHomeFeed = async ({ forceRefresh = false } = {}) => {
    if (!forceRefresh && homeCache) {
        const age = Date.now() - homeCache.timestamp;
        if (age < HOME_FRESH_TTL_MS) {
            return homeCache.data;
        }
        if (age < HOME_STALE_TTL_MS) {
            refreshHomeCache(false).catch(() => {});
            return homeCache.data;
        }
    }
    return refreshHomeCache(forceRefresh);
};

export const warmHomeCache = () => {
    refreshHomeCache(false).catch(() => {});
};
