const CACHE_NAME = "barnaguer-pwa-v20";
const SUPABASE_LIBRARY_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./barnaguer-logo.jpg",
  "./barnaguer-banner.png"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Reutiliza primero los recursos de la versión anterior para que una conexión lenta
    // no obligue a descargar de nuevo todo el paquete antes de activar esta versión.
    for (const asset of APP_SHELL) {
      // Actualiza la página principal primero; si falla la red, conserva la copia local.
      if (asset === "./index.html") {
        try {
          const response = await fetch(asset, { cache: "no-store" });
          if (response && response.ok) {
            await cache.put(asset, response);
            continue;
          }
        } catch (error) {
          console.warn("No se pudo actualizar la página; se usará la copia local.");
        }
      }
      const existing = await caches.match(asset);
      if (existing) {
        await cache.put(asset, existing);
      } else {
        try {
          const response = await fetch(asset, { cache: "no-store" });
          if (response && response.ok) await cache.put(asset, response);
        } catch (error) {
          console.warn("Se conservará pendiente la descarga del recurso:", asset);
        }
      }
    }
    const cachedSupabase = await caches.match(SUPABASE_LIBRARY_URL);
    if (cachedSupabase) {
      await cache.put(SUPABASE_LIBRARY_URL, cachedSupabase);
    } else {
      try {
        const response = await fetch(SUPABASE_LIBRARY_URL);
        if (response && response.ok) await cache.put(SUPABASE_LIBRARY_URL, response);
      } catch (error) {
        console.warn("No se pudo precargar Supabase:", error);
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("barnaguer-pwa-") && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSupabaseLibrary =
    url.hostname === "cdn.jsdelivr.net" &&
    url.pathname.startsWith("/npm/@supabase/supabase-js@2");

  const isGoogleFont =
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com";

  if (isGoogleFont) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && (response.ok || response.type === "opaque")) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return Response.error();
      }
    })());
    return;
  }

  if (isSupabaseLibrary) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return Response.error();
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Devuelve la copia local sin esperar a Internet y actualiza la caché en segundo plano.
    const cachedPage = caches.match("./index.html");
    const updatePromise = fetch(request, { cache: "no-store" }).then(async response => {
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        const previous = await caches.match("./index.html");
        const changed = previous
          ? (await previous.clone().text()) !== (await response.clone().text())
          : false;
        await cache.put("./index.html", response.clone());
        if (changed) {
          const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
          for (const client of windows) {
            // Recarga incluso versiones antiguas de la app que todavía no conocen el mensaje.
            if (typeof client.navigate === "function") {
              await client.navigate(client.url);
            } else {
              client.postMessage({ type: "BARNAGUER_CONTENT_UPDATED" });
            }
          }
        }
      }
      return response;
    });
    event.waitUntil(updatePromise.catch(error => {
      console.warn("BARNAGUER conservará la copia local; no se pudo actualizar:", error);
    }));
    event.respondWith((async () => {
      const cached = await cachedPage;
      if (cached) return cached;
      try {
        return await updatePromise;
      } catch (error) {
        return new Response("BARNAGUER no está disponible todavía. Comprueba tu conexión e inténtalo de nuevo.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  if (["image", "style", "script", "font"].includes(request.destination) ||
      url.pathname.endsWith("/manifest.json")) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return Response.error();
      }
    })());
  }
});
