import { createDownloadLinks, createImageLinks } from '../../../common/helpers/index.js';
import { createArtistMapPayload } from '../../artists/helpers/index.js';
import { extractDateFromImage } from '../../search/helpers/search-rank.helper.js';

const safeMapArtists = (list) => Array.isArray(list) ? list.map(createArtistMapPayload) : [];
const hasLyrics = (value) => value === true
    || value === 1
    || (typeof value === 'string' && ['true', '1'].includes(value.trim().toLowerCase()));

export const createSongPayload = (song) => ({
    id: song.id,
    name: song.title,
    type: song.type,
    year: song.year || null,
    releaseDate: song.more_info?.release_date || extractDateFromImage(song.image) || null,
    duration: song.more_info?.duration ? Number(song.more_info?.duration) : null,
    label: song.more_info?.label || null,
    explicitContent: song.explicit_content === '1',
    playCount: song.play_count ? Number(song.play_count) : null,
    language: song.language,
    hasLyrics: hasLyrics(song.more_info?.has_lyrics),
    lyricsId: song.more_info?.lyrics_id || null,
    url: song.perma_url,
    copyright: song.more_info?.copyright_text || null,
    album: {
        id: song.more_info?.album_id || null,
        name: song.more_info?.album || null,
        url: song.more_info?.album_url || null
    },
    artists: {
        primary: safeMapArtists(song.more_info?.artistMap?.primary_artists),
        featured: safeMapArtists(song.more_info?.artistMap?.featured_artists),
        all: safeMapArtists(song.more_info?.artistMap?.artists)
    },
    image: createImageLinks(song.image),
    downloadUrl: createDownloadLinks(song.more_info?.encrypted_media_url)
});
