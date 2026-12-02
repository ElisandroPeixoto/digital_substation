/* Service worker do Eclipse (PWA).
 * - O registro passa a versão do sistema em /sw.js?v=<versão>: cada versão tem seu cache e apaga os antigos.
 * - /api nunca é interceptado (a simulação roda no servidor local e não pode ser servida de cache).
 * - Navegação (index.html): rede primeiro, para a versão nova aparecer sempre; sem servidor, mostra /offline.html.
 * - /assets/* (nomes com hash): cache primeiro. Demais arquivos da raiz (ícones, imagens): atualiza em segundo plano. */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev'
const CACHE = `eclipse-${VERSION}`
const SHELL = ['/offline.html', '/manifest.webmanifest', '/eclipse-icon.png', '/eclipse-logo.png', '/pwa-192.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('eclipse-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(() => caches.match('/offline.html').then((r) => r || new Response('Servidor do Eclipse parado.', { status: 503 }))),
    )
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
    return
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })
      return hit || net.catch(() => hit)
    }),
  )
})
