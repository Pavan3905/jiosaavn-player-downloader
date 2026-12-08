import { SongModel } from '../../songs/models/index.js';
import { z } from 'zod';
export const ArtistSongModel = z.object({
    total: z.number(),
    songs: z.array(SongModel)
});
