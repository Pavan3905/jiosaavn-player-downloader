import { Hono } from 'hono';
import { z } from 'zod';

export const MAX_HISTORY_ENTRIES = 500;

const OptionalHttpsUrl = z.string().max(1000).refine(
    (val) => {
        if (!val) return true;
        try {
            const parsed = new URL(val);
            return parsed.protocol === 'https:';
        } catch {
            return false;
        }
    },
    { message: 'URL must use https://' }
).optional();

export const HistoryEntrySchema = z.object({
    id: z.string().min(1).max(128),
    trackId: z.string().min(1).max(128),
    title: z.string().min(1).max(300),
    artist: z.string().max(300).optional().default('Various Artists'),
    album: z.string().max(300).optional().default(''),
    albumId: z.string().max(128).nullable().optional().default(null),
    artworkUrl: OptionalHttpsUrl.default(''),
    duration: z.number().finite().nonnegative().max(86400).optional().default(0),
    playedAt: z.string().max(64).optional(),
    listenedSeconds: z.number().finite().nonnegative().max(86400).optional().default(0),
    completed: z.boolean().optional().default(false),
    contextType: z.string().max(32).optional().default('queue'),
    contextId: z.string().max(128).optional().default(''),
    contextName: z.string().max(300).optional().default(''),
    lastPositionSeconds: z.number().finite().nonnegative().max(86400).optional().default(0),
    unavailable: z.boolean().optional().default(false)
});

const HistoryPatchSchema = z.object({
    lastPositionSeconds: z.number().finite().nonnegative().max(86400).optional(),
    listenedSeconds: z.number().finite().nonnegative().max(86400).optional(),
    completed: z.boolean().optional()
});

const PinnedContextSchema = z.object({
    key: z.string().min(1).max(160),
    kind: z.string().min(1).max(32),
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(300),
    image: OptionalHttpsUrl.default(''),
    sub: z.string().max(200).optional().default('')
});

const PreferencesSchema = z.object({
    paused: z.boolean().optional(),
    pinnedContexts: z.array(PinnedContextSchema).max(6).optional()
});

export function serializeHistoryDoc(doc) {
    if (!doc) return null;
    return {
        id: doc.entryId || String(doc._id),
        trackId: doc.trackId,
        title: doc.title || 'Untitled',
        artist: doc.artist || 'Various Artists',
        album: doc.album || '',
        albumId: doc.albumId || null,
        artworkUrl: doc.artworkUrl || '',
        duration: Number(doc.duration) || 0,
        playedAt: doc.playedAt instanceof Date ? doc.playedAt.toISOString() : (doc.playedAt || new Date().toISOString()),
        listenedSeconds: Number(doc.listenedSeconds) || 0,
        completed: Boolean(doc.completed),
        contextType: doc.contextType || 'queue',
        contextId: doc.contextId || '',
        contextName: doc.contextName || '',
        lastPositionSeconds: Number(doc.lastPositionSeconds) || 0,
        unavailable: Boolean(doc.unavailable)
    };
}

function toHistoryDoc(userId, raw) {
    const parsedTs = raw.playedAt ? Date.parse(raw.playedAt) : Date.now();
    const playedDate = Number.isFinite(parsedTs) ? new Date(parsedTs) : new Date();
    return {
        _id: `${userId}:${raw.id}`,
        userId,
        entryId: raw.id,
        trackId: raw.trackId,
        title: raw.title,
        artist: raw.artist || 'Various Artists',
        album: raw.album || '',
        albumId: raw.albumId || null,
        artworkUrl: raw.artworkUrl || '',
        duration: Math.max(0, Number(raw.duration) || 0),
        playedAt: playedDate,
        listenedSeconds: Math.max(0, Math.round(Number(raw.listenedSeconds) || 0)),
        completed: Boolean(raw.completed),
        contextType: raw.contextType || 'queue',
        contextId: raw.contextId || '',
        contextName: raw.contextName || '',
        lastPositionSeconds: Math.max(0, Math.round(Number(raw.lastPositionSeconds) || 0)),
        unavailable: Boolean(raw.unavailable),
        updatedAt: new Date()
    };
}

async function pruneOldHistory(db, userId) {
    const col = db.collection('listening_history');
    const overflow = await col
        .find({ userId })
        .sort({ playedAt: -1 })
        .skip(MAX_HISTORY_ENTRIES)
        .project({ _id: 1 })
        .limit(100)
        .toArray();
    if (overflow.length > 0) {
        await col.deleteMany({ _id: { $in: overflow.map((d) => d._id) } });
    }
}

export async function fetchUserHistoryState(db, userId, limit = MAX_HISTORY_ENTRIES) {
    const [docs, prefDoc] = await Promise.all([
        db.collection('listening_history')
            .find({ userId })
            .sort({ playedAt: -1 })
            .limit(Math.min(MAX_HISTORY_ENTRIES, Math.max(1, limit)))
            .toArray(),
        db.collection('user_preferences').findOne({ _id: userId })
    ]);
    return {
        entries: docs.map(serializeHistoryDoc).filter(Boolean),
        paused: Boolean(prefDoc?.historyPaused),
        pinnedContexts: Array.isArray(prefDoc?.pinnedContexts) ? prefDoc.pinnedContexts : []
    };
}

/**
 * Creates account-scoped MongoDB listening history and preference endpoints.
 * Relies on parent library router middleware having verified `c.get('user')`.
 */
export const createHistoryRoutes = ({ getDatabase, bus }) => {
    const router = new Hono();

    router.get('/history', async (c) => {
        const user = c.get('user');
        const limitRaw = Number(c.req.query('limit') || MAX_HISTORY_ENTRIES);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(MAX_HISTORY_ENTRIES, Math.floor(limitRaw)) : MAX_HISTORY_ENTRIES;
        const db = await getDatabase();
        const data = await fetchUserHistoryState(db, user.uid, limit);
        return c.json({ success: true, data });
    });

    router.post('/history', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = HistoryEntrySchema.safeParse(body?.entry ?? body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid history entry' }, 400);
        }

        const db = await getDatabase();
        const doc = toHistoryDoc(user.uid, parsed.data);
        await db.collection('listening_history').updateOne(
            { _id: doc._id },
            { $set: doc },
            { upsert: true }
        );
        pruneOldHistory(db, user.uid).catch(() => {});

        const serialized = serializeHistoryDoc(doc);
        bus?.emitUserEvent(user.uid, 'history', { action: 'add', entry: serialized });
        return c.json({ success: true, data: serialized }, 201);
    });

    router.post('/history/merge', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({
            entries: z.array(HistoryEntrySchema).max(200).default([]),
            paused: z.boolean().optional(),
            pinnedContexts: z.array(PinnedContextSchema).max(6).optional()
        }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid history merge payload' }, 400);
        }

        const db = await getDatabase();
        const { entries, paused, pinnedContexts } = parsed.data;
        if (entries.length > 0) {
            const ops = entries.map((entry) => {
                const doc = toHistoryDoc(user.uid, entry);
                return {
                    updateOne: {
                        filter: { _id: doc._id },
                        update: { $setOnInsert: doc },
                        upsert: true
                    }
                };
            });
            await db.collection('listening_history').bulkWrite(ops, { ordered: false }).catch(() => {});
            await pruneOldHistory(db, user.uid).catch(() => {});
        }

        if (paused !== undefined || pinnedContexts !== undefined) {
            const existingPref = await db.collection('user_preferences').findOne({ _id: user.uid });
            if (!existingPref) {
                await db.collection('user_preferences').updateOne(
                    { _id: user.uid },
                    {
                        $setOnInsert: {
                            historyPaused: Boolean(paused),
                            pinnedContexts: pinnedContexts || [],
                            updatedAt: new Date()
                        }
                    },
                    { upsert: true }
                );
            }
        }

        const nextState = await fetchUserHistoryState(db, user.uid);
        return c.json({ success: true, data: nextState });
    });

    router.patch('/history/:entryId', async (c) => {
        const user = c.get('user');
        const entryId = c.req.param('entryId');
        const body = await c.req.json().catch(() => null);
        const parsed = HistoryPatchSchema.safeParse(body);
        if (!entryId || !parsed.success) {
            return c.json({ success: false, message: 'Invalid history patch' }, 400);
        }

        const patch = {};
        if (parsed.data.lastPositionSeconds !== undefined) patch.lastPositionSeconds = Math.round(parsed.data.lastPositionSeconds);
        if (parsed.data.listenedSeconds !== undefined) patch.listenedSeconds = Math.round(parsed.data.listenedSeconds);
        if (parsed.data.completed !== undefined) patch.completed = parsed.data.completed;
        patch.updatedAt = new Date();

        const db = await getDatabase();
        const updated = await db.collection('listening_history').findOneAndUpdate(
            { userId: user.uid, entryId },
            { $set: patch },
            { returnDocument: 'after' }
        );
        if (!updated) {
            return c.json({ success: false, message: 'History entry not found' }, 404);
        }
        const serialized = serializeHistoryDoc(updated);
        bus?.emitUserEvent(user.uid, 'history', { action: 'update', entry: serialized });
        return c.json({ success: true, data: serialized });
    });

    router.post('/history/batch-delete', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ ids: z.array(z.string().min(1).max(128)).min(1).max(500) }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid ids list' }, 400);
        }
        const db = await getDatabase();
        await db.collection('listening_history').deleteMany({
            userId: user.uid,
            entryId: { $in: parsed.data.ids }
        });
        bus?.emitUserEvent(user.uid, 'history', { action: 'removeMany', ids: parsed.data.ids });
        return c.json({ success: true });
    });

    router.post('/history/restore', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ entries: z.array(HistoryEntrySchema).min(1).max(50) }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid restore entries' }, 400);
        }
        const db = await getDatabase();
        const ops = parsed.data.entries.map((entry) => {
            const doc = toHistoryDoc(user.uid, entry);
            return {
                updateOne: {
                    filter: { _id: doc._id },
                    update: { $set: doc },
                    upsert: true
                }
            };
        });
        await db.collection('listening_history').bulkWrite(ops, { ordered: false });
        bus?.emitUserEvent(user.uid, 'history', { action: 'restore', entries: parsed.data.entries });
        return c.json({ success: true });
    });

    router.delete('/history/:entryId', async (c) => {
        const user = c.get('user');
        const entryId = c.req.param('entryId');
        const db = await getDatabase();
        await db.collection('listening_history').deleteOne({ userId: user.uid, entryId });
        bus?.emitUserEvent(user.uid, 'history', { action: 'remove', entryId });
        return c.json({ success: true });
    });

    router.delete('/history', async (c) => {
        const user = c.get('user');
        const db = await getDatabase();
        await db.collection('listening_history').deleteMany({ userId: user.uid });
        bus?.emitUserEvent(user.uid, 'history', { action: 'clear' });
        return c.json({ success: true });
    });

    router.put('/preferences', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = PreferencesSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid preferences payload' }, 400);
        }
        const update = { updatedAt: new Date() };
        if (parsed.data.paused !== undefined) update.historyPaused = Boolean(parsed.data.paused);
        if (parsed.data.pinnedContexts !== undefined) update.pinnedContexts = parsed.data.pinnedContexts;

        const db = await getDatabase();
        const doc = await db.collection('user_preferences').findOneAndUpdate(
            { _id: user.uid },
            { $set: update },
            { upsert: true, returnDocument: 'after' }
        );
        const nextPrefs = {
            paused: Boolean(doc?.historyPaused),
            pinnedContexts: Array.isArray(doc?.pinnedContexts) ? doc.pinnedContexts : []
        };
        bus?.emitUserEvent(user.uid, 'history', { action: 'preferences', ...nextPrefs });
        return c.json({ success: true, data: nextPrefs });
    });

    return router;
};
