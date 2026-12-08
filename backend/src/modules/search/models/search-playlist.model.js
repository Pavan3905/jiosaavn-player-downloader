import { DownloadLinkModel } from '../../../common/models/index.js';
import { z } from 'zod';
export const SearchPlaylistModel = z.object({
    total: z.number(),
    start: z.number(),
    results: z.array(z.object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
        image: z.array(DownloadLinkModel),
        url: z.string(),
        songCount: z.number().nullable(),
        language: z.string(),
        explicitContent: z.boolean()
    }))
});
