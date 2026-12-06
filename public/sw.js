/**
 * TuHe PDF Service Worker
 * Caches WASM files and static assets for offline support and faster loading
 * Uses same-origin resources only
 * Version: 2.0.0
 */

const CACHE_VERSION = 'tuhe-pdf-v4';
const CACHE_NAME = `${CACHE_VERSION}-static`;

const getBasePath = () => {
  const scope = self.registration?.scope || self.location.href;
  const url = new URL(scope);
  return url.pathname.replace(/\/$/, '') || '';
};

const buildCriticalAssets = () => {
  // 最小预缓存清单：首页与站点页（HTML 走 network-first，在线时始终取最新，
  // 离线时这些页面才有缓存可用）。工具页有 115×2 个，体量大且很少离线访问，
  // 仍按“访问过才缓存”的运行时策略处理。
  const base = getBasePath();
  return [
    `${base}/`,
    `${base}/en/`,
    `${base}/about.html`,
    `${base}/contact.html`,
    `${base}/privacy.html`,
    `${base}/terms.html`,
    `${base}/licensing.html`,
  ];
};

self.addEventListener('install', (event) => {
  const CRITICAL_ASSETS = buildCriticalAssets();
  // console.log('🚀 [ServiceWorker] Installing version:', CACHE_VERSION);
  // console.log('📍 [ServiceWorker] Base path detected:', basePath || '/');
  // console.log('📦 [ServiceWorker] Will cache', CRITICAL_ASSETS.length, 'critical assets');

  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        // console.log('[ServiceWorker] Caching critical assets...');
        return cacheInBatches(cache, CRITICAL_ASSETS, 5);
      })
      .then(() => {
        // console.log('✅ [ServiceWorker] All critical assets cached successfully!');
        // console.log('⏭️  [ServiceWorker] Skipping waiting, activating immediately...');
        return self.skipWaiting();
      })
      .catch((error) => {
        console.error('[ServiceWorker] Cache installation failed:', error);
      })
  );
});

self.addEventListener('activate', (event) => {
  // console.log('🔄 [ServiceWorker] Activating version:', CACHE_VERSION);

  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName.startsWith('tuhe-pdf-') && cacheName !== CACHE_NAME) {
              // console.log('[ServiceWorker] Deleting old cache:', cacheName);
              return caches.delete(cacheName);
            }
          })
        );
      })
      .then(() => {
        // console.log('✅ [ServiceWorker] Activated successfully!');
        // console.log('🎯 [ServiceWorker] Taking control of all pages...');
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  const isLocal = url.origin === location.origin;

  if (!isLocal) {
    return;
  }
  if (
    isLocal &&
    (url.searchParams.has('t') ||
      url.searchParams.has('import') ||
      url.searchParams.has('direct'))
  ) {
    // console.log('🔧 [Dev Mode] Skipping Vite HMR request:', url.pathname);
    return;
  }

  if (
    isLocal &&
    (url.pathname.includes('/@vite') ||
      url.pathname.includes('/@id') ||
      url.pathname.includes('/@fs'))
  ) {
    return;
  }

  if (isLocal && url.pathname.includes('/locales/')) {
    event.respondWith(networkFirstStrategy(event.request));
  } else if (isLocal && url.pathname.endsWith('/config.json')) {
    // 运行时配置（disabledTools / editorDisabledCategories）必须每次向网络取：
    // 曾经落入 cache-first 分支，一旦缓存就永远返回旧配置，运营侧禁用/恢复工具
    // 对老用户不生效。这里直接放行，由浏览器 HTTP 缓存与 `cache: 'no-cache'` 处理。
  } else if (shouldCache(url.pathname)) {
    event.respondWith(cacheFirstStrategyWithDedup(event.request));
  } else if (
    isLocal &&
    (url.pathname.endsWith('.html') ||
      url.pathname === '/' ||
      /^\/(zh|en)(\/|$)/.test(url.pathname))
  ) {
    event.respondWith(networkFirstStrategy(event.request));
  }
});

/**
 * Cache-first strategy for same-origin static assets.
 */
async function cacheFirstStrategyWithDedup(request) {
  const url = new URL(request.url);
  const fileName = url.pathname.split('/').pop();

  try {
    const cachedResponse = await findCachedFile(fileName, request.url);
    if (cachedResponse) {
      // console.log('⚡ [Cache HIT] Instant load:', fileName);
      return cachedResponse;
    }

    // console.log(`📥 [Cache MISS] Downloading from ${isCDN ? 'CDN' : 'local'}:`, fileName);

    const networkResponse = await fetch(request);

    if (!networkResponse || !networkResponse.ok) {
      throw new Error(
        `Resource request failed: ${networkResponse?.status || 'network error'}`
      );
    }

    if (networkResponse.status === 200) {
      const clone = networkResponse.clone();
      const buffer = await clone.arrayBuffer();
      if (buffer.byteLength > 0) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(
          request,
          new Response(buffer, {
            status: networkResponse.status,
            statusText: networkResponse.statusText,
            headers: networkResponse.headers,
          })
        );
      }
    }

    return networkResponse;
  } catch (error) {
    throw error;
  }
}

async function findCachedFile(fileName, requestUrl) {
  const cache = await caches.open(CACHE_NAME);

  const exactMatch = await cache.match(requestUrl);
  if (exactMatch) {
    const clone = exactMatch.clone();
    const buffer = await clone.arrayBuffer();
    if (buffer.byteLength > 0) {
      return exactMatch;
    }
    await cache.delete(requestUrl);
  }

  // 兜底：只在“去掉 BASE_URL 前缀后路径完全相同”时复用缓存，用于兼容部署在
  // 子目录（如 /pdf/）时缓存键与当前路径前缀不一致的历史条目。旧实现只比对
  // 文件名，会把不同目录下的同名资源（多个 locale/*.json、*.ttf）串用成错误文件。
  const targetPath = stripBasePath(new URL(requestUrl).pathname);
  const requests = await cache.keys();
  for (const req of requests) {
    const reqUrl = new URL(req.url);
    if (
      reqUrl.origin === location.origin &&
      stripBasePath(reqUrl.pathname) === targetPath
    ) {
      const response = await cache.match(req);
      if (response) {
        const clone = response.clone();
        const buffer = await clone.arrayBuffer();
        if (buffer.byteLength > 0) {
          return response;
        }
        await cache.delete(req);
      }
    }
  }
  return null;
}

/**
 * 去掉 Service Worker 作用域对应的 BASE_URL 前缀，使子目录部署与根路径部署
 * 得到同一条相对路径。
 */
function stripBasePath(pathname) {
  const base = getBasePath();
  if (!base) return pathname;
  if (pathname === base) return '/';
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);
  return pathname;
}

/**
 * Network-first strategy: Try network first, fallback to cache
 * Perfect for HTML files that might update
 */
async function networkFirstStrategy(request) {
  try {
    const networkResponse = await fetch(request);

    if (networkResponse && networkResponse.status === 200) {
      const clone = networkResponse.clone();
      const buffer = await clone.arrayBuffer();
      if (buffer.byteLength > 0) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(
          request,
          new Response(buffer, {
            status: networkResponse.status,
            statusText: networkResponse.statusText,
            headers: networkResponse.headers,
          })
        );
      }
    }

    return networkResponse;
  } catch (error) {
    const cachedResponse = await caches.match(request);
    if (cachedResponse) {
      // console.log('[Offline Mode] Serving from cache:', request.url.split('/').pop());
      return cachedResponse;
    }
    throw error;
  }
}

/**
 * Determine whether a same-origin URL should be cached.
 */
const CACHEABLE_EXTENSIONS =
  /\.(js|mjs|css|wasm|whl|zip|json|png|jpg|jpeg|gif|svg|woff|woff2|ttf|gz|br)$/;

function shouldCache(pathname) {
  if (pathname.endsWith('/config.json')) return false;
  return (
    pathname.includes('/wasm/') ||
    pathname.includes('/libreoffice-wasm/') ||
    pathname.includes('/embedpdf/') ||
    pathname.includes('/assets/') ||
    CACHEABLE_EXTENSIONS.test(pathname)
  );
}

/**
 * Cache assets in batches to avoid overwhelming the browser
 */
async function cacheInBatches(cache, urls, batchSize = 5) {
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);

    await Promise.all(
      batch.map(async (url) => {
        try {
          const response = await fetch(url);
          if (response.ok && response.status === 200) {
            const clone = response.clone();
            const buffer = await clone.arrayBuffer();
            if (buffer.byteLength > 0) {
              await cache.put(url, response);
            }
          }
        } catch (error) {
          console.warn('[ServiceWorker] Failed to cache:', url, error.message);
        }
      })
    );
  }
}

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.origin && event.origin !== self.location.origin) {
    return;
  }

  const source = event.source;
  if (source && typeof source === 'object' && 'url' in source) {
    try {
      const sourceOrigin = new URL(source.url).origin;
      if (sourceOrigin !== self.location.origin) {
        return;
      }
    } catch (e) {
      return;
    }
  }

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.delete(CACHE_NAME).then(() => {
        console.log('[ServiceWorker] Cache cleared');
      })
    );
    return;
  }
});

// console.log('🎉 [ServiceWorker] Script loaded successfully! Ready to cache assets.');
// console.log('📊 [ServiceWorker] Cache version:', CACHE_VERSION);
