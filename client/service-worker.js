/**
 * Lets Flute open without a connection, by keeping its own files. The lessons
 * are kept by `src/lib/offline`. `vite.config.ts` fills in the names of the
 * files when it builds this.
 */
const VERSION = "__VERSION__";
const FILES = ["__FILES__"];

const CACHE = `flute-${VERSION}`;
/** How long to wait for the newest version of Flute */
const PATIENCE = 3_000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(
        // The names of assets change with their contents, but not these
        FILES.map((file) =>
          file.startsWith("/assets/") ? file : new Request(file, { cache: "reload" }),
        ),
      ),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("flute-") && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** All pages are the same file. The newest one, unless that takes too long. */
async function openPage(request) {
  const page = fetch(request).then((response) => {
    if (!response.ok) throw new Error(`${response.status}`);
    return response;
  });
  const tooLong = new Promise((_, reject) => setTimeout(reject, PATIENCE));
  try {
    return await Promise.race([page, tooLong]);
  } catch {
    return (await caches.match("/", { cacheName: CACHE })) ?? page;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(openPage(request));
  else if (FILES.includes(url.pathname))
    event.respondWith(
      caches
        .match(url.pathname, { cacheName: CACHE })
        .then((response) => response ?? fetch(request)),
    );
});
