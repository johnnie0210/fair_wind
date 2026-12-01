// 버튼 피드백 애니메이션 (Lottie)
// 플레이어는 vendor/lottie_light.min.js (lottie-web, SVG 전용 경량판)를 프로젝트에 포함해 오프라인에서도 동작한다.
// 파일을 못 읽거나 플레이어가 없으면 조용히 false를 돌려주고, 호출한 쪽은 바로 효과를 적용한다.

const FILES = {
  repair: 'assets/animations/repair.json',
  purchase: 'assets/animations/purchase.json',
  departure: 'assets/animations/departure.json',
  attendance: 'assets/animations/attendance.json',
  sell: 'assets/animations/sell.json',
  rest: 'assets/animations/rest3.json',
  battle: 'assets/animations/battle.json',
  ransom: 'assets/animations/ransom.json',
  victory: 'assets/animations/victory.json',
  defeat: 'assets/animations/defeat.json',
};
/** 재생 상한 (이보다 길면 끊고 넘어감). 출항·전투는 3초짜리 */
const MAX_MS = 2000;
const MAX_MS_BY = { departure: 3000, battle: 3000 };

/** 애니메이션 JSON 원문 (lottie가 데이터를 고쳐 쓰므로 재생할 때마다 새로 파싱) */
const cache = new Map();
function loadText(name) {
  if (!FILES[name]) return Promise.resolve(null);
  if (!cache.has(name)) {
    const p = fetch(FILES[name])
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null)
      .then((text) => { if (!text) cache.delete(name); return text; });
    cache.set(name, p);
  }
  return cache.get(name);
}

/** 앱 시작 때 미리 받아 둔다 (첫 재생 지연·오프라인 대비) */
export function preloadFx() {
  for (const name of Object.keys(FILES)) loadText(name);
}

/** 움직임 줄이기 설정이면 애니메이션 없이 바로 적용 */
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * 1회 재생. 끝나면 true, 재생하지 못하면 false (둘 다 resolve).
 * anchor 요소가 있으면 그 위에, 없으면 화면 가운데에 띄운다. 화면을 덮지 않는다 (클릭은 그대로 통과).
 */
export async function playFx(name, { anchor = null, size = 160 } = {}) {
  const lottie = globalThis.lottie;
  if (!lottie || reducedMotion()) return false;
  const text = await loadText(name);
  if (!text) return false;
  let data;
  try { data = JSON.parse(text); } catch { return false; }

  const box = document.createElement('div');
  box.className = 'fx';
  box.dataset.fx = name;
  box.setAttribute('aria-hidden', 'true');
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  const r = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
  const x = r && r.width ? r.left + r.width / 2 : innerWidth / 2;
  // 버튼 위쪽에 띄우되 화면 밖으로 나가지 않게
  const y = r && r.height ? Math.max(size / 2 + 8, r.top - size / 2 + 12) : innerHeight / 2;
  box.style.left = `${Math.min(innerWidth - size / 2 - 4, Math.max(size / 2 + 4, x))}px`;
  box.style.top = `${y}px`;
  document.body.append(box);

  return new Promise((resolve) => {
    let anim = null;
    let done = false;
    const finish = (played) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { anim?.destroy(); } catch { /* 무시 */ }
      box.remove();
      resolve(played);
    };
    const timer = setTimeout(() => finish(true), (MAX_MS_BY[name] || MAX_MS) + 150);
    try {
      anim = lottie.loadAnimation({ container: box, renderer: 'svg', loop: false, autoplay: true, animationData: data });
      anim.addEventListener('complete', () => finish(true));
      anim.addEventListener('data_failed', () => finish(false));
      anim.addEventListener('error', () => finish(false));
    } catch {
      finish(false);
    }
  });
}
