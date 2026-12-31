/** persist.js - three places the work can live: the browser, the disk, a download. */

// The published site is read only, so probe once at boot for a local server and say which mode.
const DB_NAME = 'cc-studio';
const STORE = 'snapshots';

// A chosen file is parked across the reload that opens it: object URLs die on navigation.
const FILE_STORE = 'files';
const FILE_KEY = 'chart';

// Solves are kept here, stamped with their inputs, and never written to the control point file.
const FIT_STORE = 'fits';
const RING = 20;
const SAVE_DEBOUNCE_MS = 400;

// ---- The local server ----

export async function probeServer() {
  try {
    // HEAD the page itself: a 404 from a missing route would show in every visitor's console.
    const marker = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });

    // Drain the body, or the browser logs the collected response as a failed request.
    await marker.arrayBuffer();
    if (!marker.headers.get('X-Studio-Api')) {
      return { writable: false, reason: 'no local server, so saving to disk is not available' };
    }
    const resp = await fetch('/studio-api/status', { cache: 'no-store' });
    if (!resp.ok) return { writable: false, reason: `the local server answered ${resp.status}` };
    const info = await resp.json();
    return { writable: true, kinds: info.kinds || [], existing: info.existing || [], directory: info.directory };
  } catch {
    return { writable: false, reason: 'no local server, so saving to disk is not available' };
  }
}

export async function writeToDisk(name, payload) {
  const resp = await fetch(`/studio-api/write/${name}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok || !body.ok) throw new Error(body.error || `write failed with ${resp.status}`);
  return body;
}

export function download(name, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---- Crash recovery ----

// IndexedDB: localStorage is synchronous, small and strings only. A ring survives one bad write.

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 3);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      if (!request.result.objectStoreNames.contains(FILE_STORE)) request.result.createObjectStore(FILE_STORE);
      if (!request.result.objectStoreNames.contains(FIT_STORE)) request.result.createObjectStore(FIT_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, fn, name = STORE) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const result = fn(tx.objectStore(name));
    tx.oncomplete = () => resolve(result.result ?? result);
    tx.onerror = () => reject(tx.error);
  });
}

/** The ring of snapshots for one chart, never shared between charts. */
export async function readSnapshots(key) {
  try {
    const ring = await withStore('readonly', (store) => store.get(key));
    return Array.isArray(ring) ? ring : [];
  } catch {
    // Storage refused or cleared: go on without the recovery ring.
    return [];
  }
}

export async function writeSnapshot(key, payload) {
  const ring = await readSnapshots(key);
  ring.push({ at: Date.now(), payload });
  while (ring.length > RING) ring.shift();
  try {
    await withStore('readwrite', (store) => store.put(ring, key));
  } catch {
    // Nothing to do and nothing to say: the work is still on screen and still savable.
  }
}

export async function clearSnapshots(key) {
  try {
    await withStore('readwrite', (store) => store.delete(key));
  } catch {
    // As above.
  }
}

/** How many points and marks a document holds, whether it is open or written down. */
export const workIn = (doc) => (doc?.gcps?.length ?? 0) + (doc?.marks?.length ?? 0);

/**
 * The newest snapshot with anything in it, or null; a ring may end in empty ones.
 */
export function latestWork(ring) {
  return ring.findLast((snapshot) => workIn(snapshot.payload))?.payload ?? null;
}

/**
 * Save on a trailing debounce and when the tab goes away. An emptied document clears its
 * snapshots; an untouched one writes nothing. Use pagehide: beforeunload is unreliable.
 */
export function autosave(key, getDoc) {
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    const doc = getDoc();
    if (workIn(doc)) writeSnapshot(key, doc.toJSON());
    else if (doc.dirty) clearSnapshots(key);
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
  };
  addEventListener('pagehide', flush);
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  return { schedule, flush };
}

// ---- A file, parked across a reload ----

/** Park the chart image the reader chose, and answer once it is safely there. */
export async function putLocalChart(file) {
  await withStore('readwrite', (store) => store.put(file, FILE_KEY), FILE_STORE);
}

/** The parked file, or null. Blobs survive here; object URLs do not survive a navigation. */
export async function getLocalChart() {
  try {
    const file = await withStore('readonly', (store) => store.get(FILE_KEY), FILE_STORE);

    // Test the type: on a missing key withStore answers with the request, which is truthy.
    return file instanceof Blob ? file : null;
  } catch {
    return null;
  }
}

// ---- A solve, kept only as long as its inputs stand ----

/**
 * The inputs of a fit as a comparable string. Include every input a solve reads, or a stale answer
 * comes back looking current.
 */
export function fitStamp(gcps, epoch, chirality, drawnOn) {
  const points = gcps.map((g) => `${g.id}:${g.hip}:${g.resource[0]},${g.resource[1]}:${g.enabled === false ? 0 : 1}`);
  return `${epoch}|${chirality}|${JSON.stringify(drawnOn)}|${points.join(';')}`;
}

/** Keep a solve against the inputs it came from. */
export async function writeFit(key, stamp, report) {
  try {
    await withStore('readwrite', (store) => store.put({ stamp, report }, key), FIT_STORE);
  } catch {
    // The solve is on screen either way; only the reload would have to redo it.
  }
}

/** The kept solve, if it was computed from exactly these inputs. Otherwise nothing. */
export async function readFit(key, stamp) {
  try {
    const held = await withStore('readonly', (store) => store.get(key), FIT_STORE);
    return held && held.stamp === stamp ? held.report : null;
  } catch {
    return null;
  }
}
