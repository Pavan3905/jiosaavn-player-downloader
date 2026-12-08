/**
 * Per-user in-process event bus enabling sub-50ms Server-Sent Events (SSE)
 * and adaptive long-poll wakeups across tabs/devices connected to the backend.
 */
export function createPlaybackBus() {
    const subscribersByUser = new Map();

    const subscribeUserEvents = (userId, listener) => {
        if (!userId || typeof listener !== 'function') return () => {};
        let set = subscribersByUser.get(userId);
        if (!set) {
            set = new Set();
            subscribersByUser.set(userId, set);
        }
        set.add(listener);
        return () => {
            const current = subscribersByUser.get(userId);
            if (!current) return;
            current.delete(listener);
            if (current.size === 0) subscribersByUser.delete(userId);
        };
    };

    const emitUserEvent = (userId, type, data = {}) => {
        if (!userId || !type) return;
        const set = subscribersByUser.get(userId);
        if (!set || set.size === 0) return;
        const payload = { type, ts: Date.now(), ...data };
        for (const listener of [...set]) {
            try {
                listener(payload);
            } catch {
                // Ignore isolated dead stream listeners
            }
        }
    };

    const waitForUserEvent = (userId, timeoutMs = 2500, signal = null, predicate = null) => {
        if (!userId || timeoutMs <= 0) return Promise.resolve(null);
        return new Promise((resolve) => {
            let settled = false;
            let timer = 0;
            let unsubscribe = () => {};

            const finish = (value) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                signal?.removeEventListener('abort', onAbort);
                unsubscribe();
                resolve(value);
            };

            const onAbort = () => finish(null);
            if (signal?.aborted) {
                resolve(null);
                return;
            }
            signal?.addEventListener('abort', onAbort, { once: true });

            unsubscribe = subscribeUserEvents(userId, (evt) => {
                if (!predicate || predicate(evt)) {
                    finish(evt);
                }
            });

            timer = setTimeout(() => finish(null), timeoutMs);
        });
    };

    return { subscribeUserEvents, emitUserEvent, waitForUserEvent };
}

export const playbackBus = createPlaybackBus();
