/* 순풍 서비스 워커 : 한 번 열면 오프라인에서도 동작
 * 앱 파일을 설치 때 모두 저장하고, 네트워크가 되면 새 파일로 갱신한다.
 * 앱 파일을 바꾸면 CACHE 버전을 올린다.
 */
const CACHE = 'fair-wind-v38';
// 같은 사이트(github.io)의 다른 앱 캐시는 지우지 않도록 이 앱 캐시만 골라 정리
const CACHE_PREFIX = CACHE.replace(/\d+$/, '');
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/app.js',
  './js/engine.js',
  './js/rules.js',
  './js/art.js',
  './js/sound.js',
  './js/routes.js',
  './js/fx.js',
  './data/game-data.json',
  './manifest.webmanifest',
];
/** 없어도 게임은 도는 파일 (버튼 피드백 애니메이션·나침반) : 하나가 없어도 설치는 계속 */
const OPTIONAL = [
  './vendor/lottie_light.min.js',
  './assets/images/compass-rose.webp',
  './assets/animations/repair.json',
  './assets/animations/purchase.json',
  './assets/animations/departure.json',
  './assets/animations/attendance.json',
  './assets/animations/sell.json',
  './assets/animations/rest3.json',
  './assets/animations/battle.json',
  './assets/animations/ransom.json',
  './assets/animations/victory.json',
  './assets/animations/defeat.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS).then(() => imageUrls(c)).then((urls) => c.addAll(urls))
        .then(() => Promise.allSettled(OPTIONAL.map((u) => c.add(u)))))
      .then(() => self.skipWaiting()),
  );
});

/** 게임 데이터의 image·title_image·map_image 파일과 노선 그림 28장 (route_image_rule) */
async function imageUrls(cache) {
  const res = await cache.match('./data/game-data.json');
  const d = await res.json();
  const files = [d.title_image, d.map_image, ...[d.ports, d.goods, d.ships, d.captains, d.items || []].flat().map((x) => x.image)];
  const ports = [...d.ports].sort((a, b) => a.position - b.position);
  ports.forEach((a, i) => ports.slice(i + 1).forEach((b) => files.push(`route-${a.id}-${b.id}.webp`)));
  return [...new Set(files.filter(Boolean))].map((f) => `./assets/images/${f}`);
}

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // network-first, 실패하면 저장본
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((c) => c || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => 'focus' in c);
      return open ? open.focus() : self.clients.openWindow('./index.html');
    }),
  );
});
