import { Endpoints } from '../../../common/constants/index.js';
import { useFetch } from '../../../common/helpers/index.js';
import { CreateSongStationUseCase, GetSongByIdUseCase, GetSongByLinkUseCase, GetSongSuggestionsUseCase } from '../use-cases/index.js';

const decodeHtmlText = (str = '') =>
    String(str)
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#0?39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();

const cleanTitleForLyrics = (title = '') =>
    decodeHtmlText(title)
        .replace(/\s*\((?:From|Feat\.?|feat\.?|With|Original|Remix|Unplugged|Reprise|Version)[^)]*\)/gi, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .replace(/\s*-\s*(?:From|Remix|Single|Acoustic|Live).*$/i, '')
        .trim();

export const pickBestLrclibMatch = (list, targetDuration = 0) => {
    if (!Array.isArray(list) || !list.length) return null;
    const valid = list.filter((item) => {
        if (!item?.syncedLyrics && !item?.plainLyrics) return false;
        if (targetDuration > 0 && Number.isFinite(Number(item.duration)) && Number(item.duration) > 0) {
            return Math.abs(Number(item.duration) - targetDuration) <= 15;
        }
        return true;
    });
    if (!valid.length) return null;

    return [...valid].sort((a, b) => {
        const syncedDiff = Number(Boolean(b.syncedLyrics)) - Number(Boolean(a.syncedLyrics));
        if (syncedDiff !== 0) return syncedDiff;
        if (targetDuration > 0) {
            const da = Math.abs((Number(a.duration) || targetDuration) - targetDuration);
            const db = Math.abs((Number(b.duration) || targetDuration) - targetDuration);
            return da - db;
        }
        return 0;
    })[0];
};

const fetchLrclibLyrics = async (song) => {
    const rawTitle = decodeHtmlText(song?.name || '');
    const cleanedTitle = cleanTitleForLyrics(rawTitle);
    const primaryArtist = decodeHtmlText(song?.artists?.primary?.[0]?.name || '');
    const albumName = cleanTitleForLyrics(song?.album?.name || '');
    const duration = Number(song?.duration) || 0;

    const tryGet = async (trackName, artistName) => {
        if (!trackName || !artistName) return null;
        const url = new URL('https://lrclib.net/api/get');
        url.searchParams.set('track_name', trackName);
        url.searchParams.set('artist_name', artistName);
        if (albumName && albumName !== 'Single') url.searchParams.set('album_name', albumName);
        if (duration > 0) url.searchParams.set('duration', String(duration));
        try {
            const res = await fetch(url.toString(), {
                headers: { 'User-Agent': 'MusicPlayer/1.0' },
                signal: AbortSignal.timeout(4500)
            });
            if (!res.ok) return null;
            const json = await res.json();
            if (json?.syncedLyrics || json?.plainLyrics) return json;
            return null;
        } catch {
            return null;
        }
    };

    const trySearch = async (q) => {
        if (!q) return null;
        try {
            const url = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
            const res = await fetch(url, {
                headers: { 'User-Agent': 'MusicPlayer/1.0' },
                signal: AbortSignal.timeout(4500)
            });
            if (!res.ok) return null;
            const list = await res.json();
            return pickBestLrclibMatch(list, duration);
        } catch {
            return null;
        }
    };

    const titleCandidate = cleanedTitle || rawTitle;
    let match = await tryGet(titleCandidate, primaryArtist);
    if (!match && primaryArtist) {
        match = await trySearch(`${titleCandidate} ${primaryArtist}`.trim());
    }
    if (!match) {
        match = await trySearch(titleCandidate);
    }
    if (!match) return null;

    return {
        lyrics: match.syncedLyrics || match.plainLyrics,
        synced: Boolean(match.syncedLyrics),
        snippet: '',
        lyrics_copyright: 'Lyrics powered by LRCLIB'
    };
};

export class SongService {
    getSongByIdUseCase;
    getSongByLinkUseCase;
    createSongStationUseCase;
    getSongSuggestionsUseCase;
    constructor() {
        this.getSongByIdUseCase = new GetSongByIdUseCase();
        this.getSongByLinkUseCase = new GetSongByLinkUseCase();
        this.createSongStationUseCase = new CreateSongStationUseCase();
        this.getSongSuggestionsUseCase = new GetSongSuggestionsUseCase();
    }
    getSongByIds = (args) => {
        return this.getSongByIdUseCase.execute(args);
    };
    getSongByLink = (token) => {
        return this.getSongByLinkUseCase.execute(token);
    };
    createSongStation = (songIds) => {
        return this.createSongStationUseCase.execute(songIds);
    };
    getSongSuggestions = (args) => {
        return this.getSongSuggestionsUseCase.execute(args);
    };
    getLyricsBySongId = async (songId) => {
        const [song] = await this.getSongByIds({ songIds: songId });
        if (!song) return null;

        const [lrclibResult, saavnResult] = await Promise.all([
            fetchLrclibLyrics(song),
            song.hasLyrics
                ? useFetch({
                    endpoint: Endpoints.songs.lyrics,
                    params: { lyrics_id: song.lyricsId || song.id }
                }).then((r) => (r.ok && r.data?.lyrics ? r.data : null)).catch(() => null)
                : Promise.resolve(null)
        ]);

        if (lrclibResult?.synced) {
            return lrclibResult;
        }
        if (saavnResult?.lyrics) {
            return {
                ...saavnResult,
                lyrics_copyright: decodeHtmlText(saavnResult.lyrics_copyright || ''),
                synced: false
            };
        }
        if (lrclibResult?.lyrics) {
            return lrclibResult;
        }
        return null;
    };
}
