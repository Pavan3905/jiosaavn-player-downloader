import { Endpoints } from '../../../common/constants/index.js';
import { useFetch } from '../../../common/helpers/index.js';
import { CreateSongStationUseCase, GetSongByIdUseCase, GetSongByLinkUseCase, GetSongSuggestionsUseCase } from '../use-cases/index.js';

const cleanTitleForLyrics = (title = '') =>
    title
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#0?39;/g, "'")
        .replace(/\s*\((?:From|Feat\.?|feat\.?|With|Original|Remix|Unplugged|Reprise|Version)[^)]*\)/gi, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .replace(/\s*-\s*(?:From|Remix|Single|Acoustic|Live).*$/i, '')
        .trim();

const fetchLrclibLyrics = async (song) => {
    const rawTitle = song?.name || '';
    const cleanedTitle = cleanTitleForLyrics(rawTitle);
    const primaryArtist = song?.artists?.primary?.[0]?.name || '';
    const albumName = song?.album?.name || '';
    const duration = Number(song?.duration) || 0;

    const tryGet = async (trackName, artistName) => {
        if (!trackName || !artistName) return null;
        const url = new URL('https://lrclib.net/api/get');
        url.searchParams.set('track_name', trackName);
        url.searchParams.set('artist_name', artistName);
        if (albumName && albumName !== 'Single') url.searchParams.set('album_name', cleanTitleForLyrics(albumName));
        if (duration > 0) url.searchParams.set('duration', String(duration));
        try {
            const res = await fetch(url.toString(), {
                headers: { 'User-Agent': 'SereinPlayer/1.0' },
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
                headers: { 'User-Agent': 'SereinPlayer/1.0' },
                signal: AbortSignal.timeout(4500)
            });
            if (!res.ok) return null;
            const list = await res.json();
            if (!Array.isArray(list) || !list.length) return null;
            const withSynced = list.find((item) => item?.syncedLyrics);
            return withSynced || list.find((item) => item?.plainLyrics) || null;
        } catch {
            return null;
        }
    };

    let match = await tryGet(cleanedTitle || rawTitle, primaryArtist);
    if (!match) {
        match = await trySearch(`${cleanedTitle || rawTitle} ${primaryArtist}`.trim());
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
            return { ...saavnResult, synced: false };
        }
        if (lrclibResult?.lyrics) {
            return lrclibResult;
        }
        return null;
    };
}
