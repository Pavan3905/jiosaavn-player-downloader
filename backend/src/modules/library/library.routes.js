import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { getDb, isDbConfigured } from '../../common/db/mongo.js';
import { isFirebaseConfigured, verifyFirebaseToken } from '../../common/auth/firebase.js';

const TrackSnapshotSchema = z.object({
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(300),
    artist: z.string().max(300).optional().default('Various Artists'),
    album: z.object({
        id: z.string().nullable().optional(),
        name: z.string().max(300).optional(),
        url: z.string().optional()
    }).optional(),
    duration: z.number().nonnegative().optional().default(0),
    year: z.union([z.string(), z.number()]).optional(),
    releaseDate: z.string().optional(),
    language: z.string().optional(),
    explicitContent: z.boolean().optional(),
    url: z.string().optional(),
    image: z.string().optional(),
    coverImage: z.string().optional(),
    hasLyrics: z.boolean().optional(),
    lyricsId: z.string().nullable().optional()
});

const serializePlaylist = (doc) => ({
    id: String(doc._id),
    name: doc.name,
    trackCount: doc.trackCount || 0,
    cover: doc.cover || '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
});

export const createLibraryRoutes = () => {
    const router = new Hono();

    router.use('*', async (c, next) => {
        const authHeader = c.req.header('authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!token) {
            return c.json({ success: false, message: 'Authentication required' }, 401);
        }
        if (!isFirebaseConfigured() || !isDbConfigured()) {
            return c.json({
                success: false,
                code: 'LIBRARY_NOT_CONFIGURED',
                message: 'MongoDB & Firebase are not configured on the server yet.'
            }, 503);
        }
        try {
            const user = await verifyFirebaseToken(token);
            c.set('user', user);
            await next();
        } catch {
            return c.json({ success: false, message: 'Invalid or expired authentication token' }, 401);
        }
    });

    router.get('/library', async (c) => {
        const user = c.get('user');
        const db = await getDb();
        const [likedDocs, playlistDocs] = await Promise.all([
            db.collection('liked_songs')
                .find({ userId: user.uid })
                .sort({ createdAt: -1 })
                .limit(500)
                .toArray(),
            db.collection('playlists')
                .find({ userId: user.uid })
                .sort({ updatedAt: -1 })
                .limit(100)
                .toArray()
        ]);

        return c.json({
            success: true,
            data: {
                user,
                likes: likedDocs.map((d) => d.track),
                playlists: playlistDocs.map(serializePlaylist)
            }
        });
    });

    router.post('/likes', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ track: TrackSnapshotSchema }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid track payload' }, 400);
        }

        const track = parsed.data.track;
        const db = await getDb();
        await db.collection('liked_songs').updateOne(
            { userId: user.uid, trackId: track.id },
            {
                $setOnInsert: {
                    userId: user.uid,
                    trackId: track.id,
                    createdAt: new Date()
                },
                $set: { track }
            },
            { upsert: true }
        );
        return c.json({ success: true, data: track });
    });

    router.delete('/likes/:trackId', async (c) => {
        const user = c.get('user');
        const trackId = c.req.param('trackId');
        const db = await getDb();
        await db.collection('liked_songs').deleteOne({ userId: user.uid, trackId });
        return c.json({ success: true });
    });

    router.post('/playlists', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({
            name: z.string().trim().min(1).max(80),
            track: TrackSnapshotSchema.optional()
        }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Playlist name is required (max 80 chars)' }, 400);
        }

        const db = await getDb();
        const now = new Date();
        const initialTrack = parsed.data.track;
        const playlistDoc = {
            userId: user.uid,
            name: parsed.data.name,
            trackCount: initialTrack ? 1 : 0,
            cover: initialTrack ? (initialTrack.coverImage || initialTrack.image || '') : '',
            createdAt: now,
            updatedAt: now
        };
        const inserted = await db.collection('playlists').insertOne(playlistDoc);

        if (initialTrack) {
            await db.collection('playlist_tracks').insertOne({
                playlistId: inserted.insertedId,
                userId: user.uid,
                trackId: initialTrack.id,
                track: initialTrack,
                order: 0,
                addedAt: now
            });
        }

        return c.json({
            success: true,
            data: serializePlaylist({ ...playlistDoc, _id: inserted.insertedId })
        }, 201);
    });

    router.get('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDb();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        const tracks = await db.collection('playlist_tracks')
            .find({ playlistId, userId: user.uid })
            .sort({ order: 1, addedAt: 1 })
            .toArray();

        return c.json({
            success: true,
            data: {
                ...serializePlaylist(playlist),
                songs: tracks.map((t) => t.track)
            }
        });
    });

    router.patch('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Playlist name is required' }, 400);
        }

        const db = await getDb();
        const result = await db.collection('playlists').findOneAndUpdate(
            { _id: new ObjectId(id), userId: user.uid },
            { $set: { name: parsed.data.name, updatedAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!result) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }
        return c.json({ success: true, data: serializePlaylist(result) });
    });

    router.delete('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDb();
        const playlistId = new ObjectId(id);
        const deleted = await db.collection('playlists').deleteOne({ _id: playlistId, userId: user.uid });
        if (!deleted.deletedCount) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }
        await db.collection('playlist_tracks').deleteMany({ playlistId, userId: user.uid });
        return c.json({ success: true });
    });

    router.post('/playlists/:id/tracks', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ track: TrackSnapshotSchema }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid track payload' }, 400);
        }

        const db = await getDb();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        const track = parsed.data.track;
        const now = new Date();
        const upsertRes = await db.collection('playlist_tracks').updateOne(
            { playlistId, trackId: track.id },
            {
                $setOnInsert: {
                    playlistId,
                    userId: user.uid,
                    trackId: track.id,
                    order: playlist.trackCount || 0,
                    addedAt: now
                },
                $set: { track }
            },
            { upsert: true }
        );

        const nextCount = (playlist.trackCount || 0) + (upsertRes.upsertedCount ? 1 : 0);
        const nextCover = playlist.cover || track.coverImage || track.image || '';
        await db.collection('playlists').updateOne(
            { _id: playlistId, userId: user.uid },
            { $set: { trackCount: nextCount, cover: nextCover, updatedAt: now } }
        );

        return c.json({
            success: true,
            data: serializePlaylist({ ...playlist, trackCount: nextCount, cover: nextCover, updatedAt: now })
        });
    });

    router.delete('/playlists/:id/tracks/:trackId', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        const trackId = c.req.param('trackId');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDb();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        await db.collection('playlist_tracks').deleteOne({ playlistId, userId: user.uid, trackId });
        const remaining = await db.collection('playlist_tracks')
            .find({ playlistId, userId: user.uid })
            .sort({ order: 1, addedAt: 1 })
            .toArray();
        const nextCover = remaining[0]?.track?.coverImage || remaining[0]?.track?.image || '';
        const now = new Date();
        await db.collection('playlists').updateOne(
            { _id: playlistId, userId: user.uid },
            { $set: { trackCount: remaining.length, cover: nextCover, updatedAt: now } }
        );

        return c.json({
            success: true,
            data: serializePlaylist({ ...playlist, trackCount: remaining.length, cover: nextCover, updatedAt: now })
        });
    });

    return router;
};
