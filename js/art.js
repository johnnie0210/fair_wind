// 아이콘(직접 그린 SVG)·이미지·지도 좌표

const P = {
  wood: '#7a4a24', woodDark: '#4e2e14', sail: '#f6ecd2', sailShade: '#e0d0aa',
  sea: '#1f5f86', seaLight: '#3b86b0', ink: '#22303c', gold: '#d9a62e', red: '#b8432f',
};

/* ---------- 아이콘 (24x24, 선) ---------- */
const ICON = {
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9.5c.6-1 1.7-1.5 3-1.5 1.8 0 3 .9 3 2.1 0 2.8-6 1.6-6 4.4 0 1.2 1.3 2.1 3 2.1 1.4 0 2.5-.6 3-1.6M12 6.5v11"/>',
  fame: '<path d="M12 3.5l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.5l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  port: '<path d="M12 3v15M8 7h8M5 13c0 4 3.2 7 7 7s7-3 7-7M5 13l-2 2M19 13l2 2"/><circle cx="12" cy="4.5" r="1.5"/>',
  fleet: '<path d="M4 15h16l-2.5 4.5h-11zM12 3v12M12 4l6 8h-6M12 6l-5 6h5"/>',
  map: '<path d="M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5zM9 3.5V18M15 6v14.5"/>',
  log: '<path d="M6 3.5h10.5L19 6v14.5H6zM9 8.5h7M9 12h7M9 15.5h4"/>',
  captain: '<path d="M4 11c2.5-4.5 13.5-4.5 16 0l-1.5 2.5h-13zM8 13.5c0 3 1.8 5.5 4 5.5s4-2.5 4-5.5M10 8.5l2-2 2 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  box: '<path d="M3.5 8L12 3.5 20.5 8v8.5L12 21l-8.5-4.5zM3.5 8L12 12.5 20.5 8M12 12.5V21"/>',
  wrench: '<path d="M14.5 4.5a4.5 4.5 0 0 0-4.3 5.9L4 16.6 7.4 20l6.2-6.2a4.5 4.5 0 0 0 5.9-4.3l-2.6 2.6-3-1-1-3z"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  pirate: '<path d="M5 20V4M5 4.5h13l-2.5 4 2.5 4H5"/><circle cx="11" cy="8.3" r="1.6"/>',
  storm: '<path d="M7 15.5a4 4 0 1 1 1-7.9 5 5 0 0 1 9.6 1.4A3.3 3.3 0 0 1 17 15.5zM12 14l-2 4h3l-2 4"/>',
  anchor: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13M7.5 10.5h9M4.5 14c0 3.5 3.3 6 7.5 6s7.5-2.5 7.5-6"/>',
  sail: '<path d="M5 18h14l-2 3H7zM12 3v15M12 4c4 3 5 7 5 11h-5M12 7c-3 2.5-4 5-4 8h4"/>',
  event: '<path d="M4 20V5M4 5h7l1 2h8v8h-7l-1-2H4"/>',
  crown: '<path d="M4 17.5l-1-10 5 4 4-6 4 6 5-4-1 10zM4 20.5h16"/>',
  skull: '<path d="M12 3.5c-4.4 0-7.5 3-7.5 7 0 2.4 1.2 4.1 3 5v3h9v-3c1.8-.9 3-2.6 3-5 0-4-3.1-7-7.5-7z"/><circle cx="9.3" cy="11" r="1.4"/><circle cx="14.7" cy="11" r="1.4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="1.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  shop: '<path d="M5 8.5h14l-1.2 11.5H6.2zM9 8.5V7a3 3 0 0 1 6 0v1.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M12 14h2M16 14h0M8 17.5h2"/>',
  flag: '<path d="M5 21V4M5 4.5h11l-2 3.5 2 3.5H5"/>',
  plague: '<circle cx="12" cy="12" r="4"/><path d="M12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M5.6 18.4l3.2-3.2M15.2 8.8l3.2-3.2"/>',
};
export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[name] || ''}</svg>`;
}

/* ---------- 이미지 ---------- */
export const imgSrc = (file) => `assets/images/${file}`;
export function img(file, alt, cls = '') {
  return `<img class="${cls}" src="${imgSrc(file)}" alt="${alt}" decoding="async">`;
}

/** 지도 위 항해 중인 배 : 배 그림을 원형으로 자른 토큰 (흰 테두리 + 그림자) */
export const TOKEN_R = 17;
export const tokenClip = () => `<clipPath id="tok-clip"><circle r="${TOKEN_R}"/></clipPath>`;
export function shipToken(file, alert = false, flip = false) {
  const r = TOKEN_R;
  return `<g class="mtok">${alert ? `<circle r="${r + 6}" class="pirate-ring"/>` : ''}
    <circle r="${r + 1}" cy="3" class="mtok-shadow"/>
    <circle r="${r}" class="mtok-bg"/>
    <image href="${imgSrc(file)}" x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}" clip-path="url(#tok-clip)" preserveAspectRatio="xMidYMid slice"${flip ? ' transform="scale(-1 1)"' : ''}/>
    <circle r="${r}" class="mtok-ring"/></g>`;
}

/* ---------- 항로 지도 (map-sea 그림 위, viewBox 512x512) ---------- */
// 그림 바깥의 하늘색 여백을 잘라 양피지 부분이 화면 가로를 채우게 한다
export const MAP_VIEWBOX = '40 40 432 432';
// 실제 지형이 아닌 그림 지도 위의 자리 : 서쪽(왼쪽 위)에서 동쪽(오른쪽)으로
export const MAP_POS = {
  lisbon: [100, 212], seville: [146, 262], london: [150, 118], amsterdam: [222, 96],
  venice: [252, 186], istanbul: [330, 132], mumbai: [300, 252], macau: [428, 214],
};
export function routePath(a, b) {
  const [x1, y1] = MAP_POS[a];
  const [x2, y2] = MAP_POS[b];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(36, len * 0.18);
  return { x1, y1, x2, y2, cx: (x1 + x2) / 2 + (dy / len) * bend, cy: (y1 + y2) / 2 - (dx / len) * bend };
}
export function routePoint(r, t) {
  const u = 1 - t;
  return [u * u * r.x1 + 2 * u * t * r.cx + t * t * r.x2, u * u * r.y1 + 2 * u * t * r.cy + t * t * r.y2];
}
