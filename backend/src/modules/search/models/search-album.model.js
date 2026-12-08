import { DownloadLinkModel } from '../../../common/models/index.js';
import { SongModel } from '../../songs/models/index.js';
import { z } from 'zod';
export const SearchAlbumModel = z.object({
    total: z.number(),
    start: z.number(),
    results: z.array(z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        year: z.number().nullable(),
        type: z.string(),
        playCount: z.number().nullable(),
        language: z.string(),
        explicitContent: z.boolean(),
        artists: z.object(SongModel.shape.artists.shape),
        url: z.string(),
        image: z.array(DownloadLinkModel)
    }))
});
