import { AlbumModel } from '../../albums/models/index.js';
import { z } from 'zod';
export const ArtistAlbumModel = z.object({
    total: z.number(),
    albums: z.array(AlbumModel)
});
