/**
 * Translation cache in IndexedDB. Some hardened browsers block IndexedDB; the
 * cache is then simply empty.
 */

const NAME = 'langscape'; // of the database, and of the one store in it
let database;

const resultOf = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

async function open() {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(NAME);
    return resultOf(request);
}

// Run action(store), and resolve with its result or, if that fails, with fallback.
async function withStore(mode, fallback, action) {
    try {
        database ??= open();
        return await action((await database).transaction(NAME, mode).objectStore(NAME));
    } catch {
        return fallback;
    }
}

// The cached values, in the order of the keys; undefined where there is none.
export const getAll = (keys) =>
    withStore('readonly', [], (store) => Promise.all(keys.map((key) => resultOf(store.get(key)))));

export const setAll = (entries) =>
    withStore('readwrite', null, (store) => Promise.all(entries.map(([key, value]) => resultOf(store.put(value, key)))));

export const count = () => withStore('readonly', 0, (store) => resultOf(store.count()));

export const clear = () => withStore('readwrite', null, (store) => resultOf(store.clear()));
