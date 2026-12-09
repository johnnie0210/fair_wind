// 순풍 화면 (항구·함대·지도·일지·선장·설정)
import * as E from './engine.js';
import { icon, img, imgSrc, shipToken, tokenClip, MAP_POS, MAP_VIEWBOX, routePath, routePoint } from './art.js';
import { ROUTE_PATHS, ROUTE_ASPECT } from './routes.js';
import * as Snd from './sound.js';
import { playFx, preloadFx } from './fx.js';

const SAVE_KEY = 'fairwind.save.v1';
const DEV = new URLSearchParams(location.search).has('dev');
const DEV_KEY = 'fairwind.devOffset';
const SUMMARY_MIN_AWAY = 60 * 1000;
const H = E.HOUR;

let W = null;
let S = null;
const ui = { tab: 'port', portId: 'lisbon', shipUid: null, mapFrom: null, sheet: null, summaryOpen: false, sig: '', voyage: null, routePreview: null, devRouteKey: null };
let lastSave = 0;

/* ---------- 저장 ---------- */
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 무시 */ } },
};
const devOffset = () => (DEV ? Number(store.get(DEV_KEY) || 0) : 0);
const now = () => Date.now() + devOffset();
function save() {
  lastSave = Date.now();
  store.set(SAVE_KEY, JSON.stringify(S));
}
function loadSave() {
  const raw = store.get(SAVE_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (s && s.v === 1 && Array.isArray(s.ships) && s.ships.length) return s;
  } catch { /* 깨진 저장은 새로 시작 */ }
  return null;
}

/* ---------- 도우미 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = E.fmtNum;
const pct = (v) => `${Math.round(v * 100)}%`;
const shipByUid = (uid) => S.ships.find((s) => s.uid === Number(uid));
const captainName = (ship) => (ship.captainId ? W.captain[ship.captainId].name : '선장 없음');
const TAG_LABEL = { cheap: '특산', expensive: '수요', rare: '귀함' };
const countdown = (at, t) => `<span class="cd" data-at="${at}">${E.fmtClock(at - t)}</span>`;
function timeText(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function bar(label, value, max, cls = '') {
  const r = Math.max(0, Math.min(1, value / max));
  const tone = r <= 0.3 ? 'low' : r <= 0.6 ? 'mid' : 'ok';
  return `<div class="bar ${cls} ${tone}"><span class="bar-label">${label}</span><span class="bar-track"><i style="width:${r * 100}%"></i></span><b>${n(value)}<small>/${n(max)}</small></b></div>`;
}
function defaultPort() {
  const docked = S.ships.find((s) => s.status === 'docked');
  return docked ? docked.port : W.data.ports[0].id;
}

/* ---------- 알림·토스트 ---------- */
function toast(text, kind = 'info') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(KIND_ICON[kind] || 'check')}<span>${esc(text)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), 3600);
  setTimeout(() => el.remove(), 4200);
  while (box.children.length > 4) box.firstChild.remove();
}
const KIND_ICON = { arrive: 'anchor', pirate: 'pirate', storm: 'storm', mutiny: 'skull', event: 'event', error: 'close', info: 'check', ransom: 'coin', win: 'check', lose: 'skull' };
const KIND_SOUND = { arrive: 'bell', pirate: 'alarm', storm: 'thunder', mutiny: 'alarm', event: 'click' };

function announce(happened, visible) {
  for (const h of happened) {
    if (visible) toast(h.text, h.kind);
    if (KIND_SOUND[h.kind] && visible) Snd.play(KIND_SOUND[h.kind]);
  }
  if (!visible && S.settings.notify && 'Notification' in window && Notification.permission === 'granted') {
    const important = happened.filter((h) => ['arrive', 'pirate', 'storm', 'mutiny', 'event'].includes(h.kind));
    if (important.length && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then((reg) => {
        for (const h of important.slice(-3)) {
          reg.showNotification('순풍', { body: h.text, icon: 'assets/images/ship-galleon.webp', tag: `fw-${h.kind}-${h.t}` });
        }
      }).catch(() => {});
    }
  }
}

/* ---------- 시작 ---------- */
async function boot() {
  let data;
  try {
    const res = await fetch('data/game-data.json');
    data = await res.json();
    W = E.makeWorld(data);
  } catch (err) {
    $('#view').innerHTML = `<section class="card"><h2>게임 데이터를 읽지 못했어요</h2><p>${esc(err.message)}</p></section>`;
    return;
  }
  const t = now();
  S = loadSave();
  let since = null;
  const firstRun = !S;
  if (!S) S = E.newGame(W, t);
  else since = S.lastSeen;
  // 이 기록이 없던 예전 저장 : 첫 무역(4단계)까지 왔으면 축하 카드는 이미 본 것
  if (!S.tutorial.done && S.tutorial.step === 4 && S.tutorial.firstTradeCelebrated === undefined) S.tutorial.firstTradeCelebrated = true;
  Snd.setVolume(S.settings.volume / 100);
  E.advance(W, S, t);
  E.syncTutorial(W, S);
  ui.portId = defaultPort();
  render();
  if (firstRun) showTitle();
  else if (since != null && t - since >= SUMMARY_MIN_AWAY) showSummary(since, t);
  if (!firstRun && !ui.summaryOpen) maybeShowOverview();
  S.lastSeen = t;
  save();
  maybeShowAttendance();
  preloadFx();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', () => save());
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

function signature(t) {
  const lots = [...S.ships.flatMap((s) => s.cargo), ...Object.values(S.warehouse).flat()];
  return [
    E.marketPeriod(W, S, t),
    E.activeEvents(S, t).map((e) => e.id).join(','),
    lots.reduce((a, l) => a + E.decaySteps(W, l, t, S), 0),
    Object.keys(S.buffs || {}).join(',') + E.tarpUntil(S, t),
    S.ships.map((s) => s.status).join(','),
    E.localDate(t),
  ].join('|');
}

function tick() {
  const t = now();
  const happened = E.advance(W, S, t);
  E.syncTutorial(W, S);
  const visible = document.visibilityState === 'visible';
  if (happened.length) announce(happened, visible);
  if (visible) S.lastSeen = t;
  const sig = signature(t);
  if (happened.length || sig !== ui.sig) {
    render();
    save();
    if (visible) maybeShowAttendance();
  } else {
    updateLive(t);
    if (Date.now() - lastSave > 5000) save();
  }
}

function onVisibility() {
  if (document.visibilityState === 'hidden') { save(); return; }
  const t = now();
  const since = S.lastSeen;
  E.advance(W, S, t);
  E.syncTutorial(W, S);
  if (t - since >= SUMMARY_MIN_AWAY && !ui.summaryOpen) showSummary(since, t);
  S.lastSeen = t;
  save();
  render();
  maybeShowAttendance();
}

/* ---------- 그리기 ---------- */
function render() {
  const t = now();
  ui.sig = signature(t);
  renderTop(t);
  const views = { port: viewPort, fleet: viewFleet, map: viewMap, log: viewLog, captain: viewCaptain, shop: viewShop, settings: viewSettings, quest: viewQuest };
  $('#view').innerHTML = views[ui.tab](t);
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === ui.tab);
  const pirates = S.ships.filter((s) => s.status === 'pirate').length;
  const badge = $('#fleet-badge');
  badge.textContent = pirates ? '!' : '';
  badge.hidden = !pirates;
  const qb = $('#quest-badge');
  const claimable = E.hasClaimable(W, S, t);
  qb.textContent = claimable ? '!' : '';
  qb.hidden = !claimable;
  if (ui.voyage) renderVoyage();
  lockBusyButtons();
}

function nextArrival(t) {
  const sailing = S.ships.filter((s) => s.status === 'sailing');
  if (!sailing.length) return null;
  return Math.min(...sailing.map((s) => t + E.voyageRemaining(W, s, t)));
}
function renderTop(t) {
  $('#gold').textContent = n(S.gold);
  $('#fame').textContent = n(S.fame);
  const next = nextArrival(t);
  const pirates = S.ships.filter((s) => s.status === 'pirate').length;
  const idle = S.ships.filter((s) => s.status === 'docked').length;
  const el = $('#next');
  if (pirates) { el.innerHTML = `<b class="danger">해적 ${pirates}척</b>`; el.dataset.at = ''; }
  else if (next) { el.innerHTML = `<b>${E.fmtClock(next - t)}</b>`; el.dataset.at = next; }
  else { el.innerHTML = `<b>대기 ${idle}척</b>`; el.dataset.at = ''; }
  $('#next-label').textContent = pirates ? '조우' : next ? '다음 도착' : '항해 없음';
}

/** 1초마다 숫자만 갱신 */
function updateLive(t) {
  for (const el of document.querySelectorAll('.cd[data-at]')) el.textContent = E.fmtClock(Number(el.dataset.at) - t);
  const nx = $('#next');
  if (nx.dataset.at) nx.innerHTML = `<b>${E.fmtClock(Number(nx.dataset.at) - t)}</b>`;
  for (const el of document.querySelectorAll('[data-progress]')) {
    const ship = shipByUid(el.dataset.progress);
    if (ship) el.style.width = `${E.voyageProgress(W, ship, t) * 100}%`;
  }
  for (const el of document.querySelectorAll('[data-wait]')) {
    el.textContent = `${Math.floor((t - Number(el.dataset.wait)) / H)}시간째`;
  }
  for (const g of document.querySelectorAll('[data-mship]')) {
    const ship = shipByUid(g.dataset.mship);
    if (ship?.voyage) {
      const [x, y] = routePoint(routePath(ship.voyage.from, ship.voyage.to), E.voyageProgress(W, ship, t));
      g.style.cssText = tokenPos(x, y);
    }
  }
  updateVoyageLive(t);
}
/** SVG 토큰 위치 (CSS transform이라 1초 간격 갱신 사이를 부드럽게 이어 준다) */
const tokenPos = (x, y) => `transform:translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;

/* ---------- 공통 카드 ---------- */
function pirateAlerts() {
  // 전투 결과 애니메이션이 끝날 때까지는 (이미 판정됐어도) 잠긴 버튼과 함께 남겨 둔다
  return S.ships.filter((s) => s.status === 'pirate' || busy.has(`pirate:${s.uid}`)).map((ship) => {
    const t = now();
    const value = E.cargoValue(W, S, ship, t);
    const win = E.battleWinChance(W, ship);
    const R = W.R.pirate;
    return `<section class="alert pirate-alert">
      <div class="alert-head">${icon('pirate')}<div><b>${esc(ship.name)} 해적 조우!</b><p>${esc(W.port[ship.voyage.from].name)} → ${esc(W.port[ship.voyage.to].name)} 항해가 멈췄어요. 정하기 전까지 배가 움직이지 않아요.</p></div></div>
      <ul class="choice-info">
        <li><b>몸값</b> 화물 ${pct(R.ransomLoss)} (약 ${n(value * R.ransomLoss)}금화어치)를 내주고 지나가요.</li>
        <li><b>전투</b> 승률 ${pct(win)} · 지면 화물 ${pct(R.loseCargo)}와 내구 -${R.loseDurability}</li>
      </ul>
      <div class="row-btns"><button class="btn" data-act="pirate" data-ship="${ship.uid}" data-choice="ransom">${icon('coin')}몸값 내기</button><button class="btn danger" data-act="pirate" data-ship="${ship.uid}" data-choice="fight">${icon('skull')}싸우기</button></div>
    </section>`;
  }).join('');
}

function royalBanners(t) {
  return E.activeEvents(S, t).filter((e) => e.type === 'royal_order').map((e) => `
    <section class="alert royal">
      <div class="alert-head">${icon('crown')}<div><b>왕실 특주 · ${esc(W.port[e.portId].name)}</b><p>${esc(W.good[e.goodId].name)}을(를) ${W.R.events.royal_order.mult}배 값에 사들여요. 남은 시간 ${countdown(e.endAt, t)}</p></div></div>
      ${ui.tab === 'port' && ui.portId === e.portId ? '' : `<button class="btn small gold" data-act="port" data-port="${e.portId}">${esc(W.port[e.portId].name)} 보기</button>`}
    </section>`).join('');
}

/** 첫 무역 성공 카드 : 처음 보여 주는 순간 '보여 줌'을 저장해 새로고침·재실행 때 다시 안 띄운다 (그 접속 중에는 계속 보임) */
function markFirstTradeCard() {
  const T = S.tutorial;
  if (T.done || T.step !== 4 || T.firstTradeCelebrated) return;
  T.firstTradeCelebrated = true;
  ui.firstTradeCard = true;
  save();
}

function tutorialCard() {
  const T = S.tutorial;
  if (T.done) return '';
  if (T.step === 4 && !ui.firstTradeCard) return '';
  const route = W.data.example_route;
  const steps = [
    { title: '첫 항해 1/4 · 와인 사기', text: '리스본 시장에서 와인 20개를 사세요 (약 480금화). 와인은 리스본 특산이라 싸요.', btn: ui.portId === 'lisbon' ? '' : '<button class="btn small" data-act="port" data-port="lisbon">리스본으로</button>' },
    { title: '첫 항해 2/4 · 런던으로 출항', text: '배의 [출항] 버튼을 눌러 런던을 고르세요. 4시간 걸려요.', btn: ui.portId === 'lisbon' ? '' : '<button class="btn small" data-act="port" data-port="lisbon">리스본으로</button>' },
    { title: '첫 항해 3/4 · 기다리기', text: '앱을 꺼도 배는 계속 항해해요. 4시간 뒤 돌아오면 그동안 일어난 일을 알려 드려요. 도착한 화물은 저절로 팔리지 않아요.', btn: S.settings.notify ? '' : '<button class="btn small" data-act="tab" data-tab="settings">알림 켜기</button>' },
    { title: '첫 항해 4/4 · 와인 팔기', text: '런던에 도착했어요! 런던은 와인 수요가 많아 비싸게 팔려요 (약 1,120금화). 배의 와인 [팔기]를 누르세요.', btn: ui.portId === 'london' ? '' : '<button class="btn small" data-act="port" data-port="london">런던으로</button>' },
    { title: '첫 무역 성공!', text: `${route} 명성이 쌓이면 새 항구와 배가 열려요.`, btn: '<button class="btn small gold" data-act="tut-done">시작하기</button>' },
  ];
  const s = steps[T.step];
  return `<section class="tutorial">${T.step === 0 ? img(W.data.title_image, '순풍', 'tut-hero') : ''}
    <div class="tut-head">${icon('sail')}<b>${s.title}</b>${T.step < 4 ? '<button class="link" data-act="tut-done">건너뛰기</button>' : ''}</div>
    <p>${esc(s.text)}</p>${s.btn}
  </section>`;
}

/* ---------- 1. 항구 ---------- */
function viewPort(t) {
  const port = W.port[ui.portId];
  const plague = E.isPlagued(S, port.id, t);
  const docked = S.ships.filter((s) => s.status === 'docked' && s.port === port.id);
  if (!docked.some((s) => s.uid === ui.shipUid)) ui.shipUid = docked[0]?.uid ?? null;
  const active = docked.find((s) => s.uid === ui.shipUid) || null;
  markFirstTradeCard();
  return pirateAlerts() + royalBanners(t) + buffBar(t) + tutorialCard() + portChips(t) + portBanner(port, plague, t)
    + dockedShips(port, docked, t) + market(port, docked, active, plague, t) + warehouseBlock(port, docked, active, t);
}

function portChips(t) {
  const chips = W.ports.filter((p) => E.isPortUnlocked(W, S, p.id)).map((p) => {
    const ships = S.ships.filter((s) => s.status === 'docked' && s.port === p.id).length;
    const wh = (S.warehouse[p.id] || []).length;
    const plague = E.isPlagued(S, p.id, t);
    return `<button class="chip ${p.id === ui.portId ? 'on' : ''} ${plague ? 'plague' : ''}" data-act="port" data-port="${p.id}">${esc(p.name)}${ships ? `<i class="dot ship">${ships}</i>` : ''}${wh ? '<i class="dot wh"></i>' : ''}</button>`;
  }).join('');
  return `<nav class="chips" aria-label="항구 선택">${chips}</nav>`;
}

function portBanner(port, plague, t) {
  const events = E.activeEvents(S, t).filter((e) => e.portId === port.id && e.type !== 'royal_order');
  return `<section class="port-banner">
    ${img(port.image, `${esc(port.name)} 항구`, 'port-art')}
    ${plague ? '<div class="plague-veil"></div>' : ''}
    <div class="port-title"><h1>${esc(port.name)}</h1><span>${esc(port.country)}</span></div>
    <div class="port-tags"><span class="tag cheap">특산 ${esc(port.cheap.join('·'))}</span><span class="tag expensive">수요 ${esc(port.expensive.join('·'))}</span></div>
  </section>
  ${events.map((e) => `<div class="event-chip ${e.type}">${icon(e.type === 'plague' ? 'plague' : 'event')}<span>${esc(e.text)}</span>${countdown(e.endAt, t)}</div>`).join('')}`;
}

function dockedShips(port, docked, t) {
  if (!docked.length) {
    const elsewhere = S.ships.map((s) => `<li>${esc(s.name)} · ${s.status === 'docked' ? `${esc(W.port[s.port].name)} 정박` : s.status === 'pirate' ? '해적과 대치 중' : `${esc(W.port[s.voyage.to].name)}로 항해 중`}</li>`).join('');
    return `<section class="card empty"><p>${icon('anchor')} ${esc(port.name)}에 정박한 배가 없어요.</p><ul class="plain">${elsewhere}</ul></section>`;
  }
  return docked.map((ship) => shipCard(ship, t, true)).join('');
}

function lotRow(lot, i, ctx, t) {
  const portId = ctx.portId;
  const unit = Math.round(E.sellPrice(W, S, portId, lot.good, t, ctx.ship) * (1 - E.decayLoss(W, lot, t, S)));
  const loss = E.decayLoss(W, lot, t, S);
  const next = E.nextDecayAt(W, lot, t, S);
  const waitH = lot.since != null ? Math.floor((t - lot.since) / H) : 0;
  const warn = loss > 0 ? 'bad' : lot.since != null && waitH >= 6 ? 'warn' : '';
  let state = '';
  if (lot.since != null) {
    state = `<span class="decay ${warn}">${icon('clock')}<span data-wait="${lot.since}">${waitH}시간째</span> 대기 · 가치 ${loss > 0 ? `-${pct(loss)}` : '그대로'}${next ? ` · 다음 -${pct(W.R.decay.step)}까지 ${countdown(next, t)}` : ' · 최대 하락'}</span>`;
  } else if (ctx.kind === 'ship') state = '<span class="muted">출항하면 목적지에서 팔 수 있어요</span>';
  const profit = unit - lot.cost;
  const acts = ctx.kind === 'ship'
    ? `<button class="btn small" data-act="sell-ship" data-ship="${ctx.ship.uid}" data-lot="${i}" ${ctx.closed ? 'disabled' : ''}>팔기</button><button class="btn small ghost" data-act="unload" data-ship="${ctx.ship.uid}" data-lot="${i}">창고로</button>`
    : `<button class="btn small" data-act="sell-wh" data-port="${portId}" data-lot="${i}" ${ctx.closed ? 'disabled' : ''}>팔기</button>${ctx.active ? `<button class="btn small ghost" data-act="load" data-port="${portId}" data-lot="${i}">배에 싣기</button>` : ''}`;
  return `<li class="lot ${warn} ${lot.arrived ? 'arrived' : ''}">
    <div class="lot-main"><b class="lot-name">${img(W.good[lot.good].image, '', 'lot-img')}${esc(W.good[lot.good].name)} <span class="qty">${n(lot.qty)}</span></b><span class="price">개당 ${n(unit)} <small class="${profit >= 0 ? 'up' : 'down'}">(산 값 ${n(lot.cost)})</small></span></div>
    <div class="lot-sub">${state}</div>
    <div class="lot-act">${acts}</div>
  </li>`;
}

function shipCard(ship, t, atPort) {
  const type = E.shipType(W, ship);
  const R = W.R;
  const plague = ship.status === 'docked' && E.isPlagued(S, ship.port, t);
  let status = '';
  if (ship.status === 'docked') status = `${icon('anchor')} ${esc(W.port[ship.port].name)} 정박`;
  else if (ship.status === 'pirate') status = `<span class="danger">${icon('pirate')} 해적과 대치 중</span>`;
  else {
    const v = ship.voyage;
    status = `${icon('sail')} ${esc(W.port[v.from].name)} → ${esc(W.port[v.to].name)}${v.returning ? ' (반란 귀항)' : ''} · 남은 ${countdown(t + E.voyageRemaining(W, ship, t), t)}`;
  }
  const arrivedLeft = ship.cargo.some((l) => l.arrived);
  const repairCost = E.repairCost(W, ship);
  const restCost = E.restCost(W, ship);
  const lowMorale = ship.morale - R.morale.perVoyage <= R.morale.lowThreshold;
  const cargo = ship.cargo.length
    ? `<ul class="lots">${ship.cargo.map((l, i) => (atPort && ship.status === 'docked'
      ? lotRow(l, i, { kind: 'ship', ship, portId: ship.port, closed: plague }, t)
      : `<li class="lot compact">${img(W.good[l.good].image, '', 'lot-img')}<b>${esc(W.good[l.good].name)}</b><span class="qty">${n(l.qty)}</span></li>`)).join('')}</ul>`
    : '<p class="muted small">화물칸이 비어 있어요.</p>';
  const warnings = [];
  if (ship.status === 'docked') {
    if (arrivedLeft) warnings.push('도착한 화물을 팔거나 창고에 내려야 출항할 수 있어요.');
    if (ship.durability <= 0) warnings.push('내구도가 0이라 출항할 수 없어요.');
    if (lowMorale) warnings.push(ship.morale - R.morale.perVoyage <= 0 ? '이대로 출항하면 반란이 일어나요!' : `사기가 낮아 다음 항해는 속도 -${pct(R.morale.lowSpeedLoss)}.`);
  }
  const actions = ship.status === 'docked'
    ? `<div class="row-btns">
        ${atPort ? `<button class="btn primary ${S.tutorial.step === 1 && !S.tutorial.done ? 'pulse' : ''}" data-act="depart" data-ship="${ship.uid}">${icon('sail')}출항</button>` : `<button class="btn" data-act="port" data-port="${ship.port}">${icon('port')}항구 보기</button>`}
        <button class="btn" data-act="repair" data-ship="${ship.uid}" ${repairCost ? '' : 'disabled'}>${icon('wrench')}수리 ${repairCost ? n(repairCost) : ''}</button>
        <button class="btn" data-act="rest" data-ship="${ship.uid}" ${restCost ? '' : 'disabled'}>${icon('heart')}급여 ${restCost ? n(restCost) : ''}</button>
      </div>`
    : '';
  return `<section class="card ship-card ${ship.status}">
    <div class="ship-head">${img(type.image, esc(type.name), 'ship-art')}
      <div class="ship-name"><h3>${esc(ship.name)}</h3><p>${esc(type.name)} · ${esc(captainName(ship))}</p><p class="status">${status}</p></div>
    </div>
    ${ship.voyage && ship.status !== 'docked' ? `<div class="voyage-bar"><i data-progress="${ship.uid}" style="width:${E.voyageProgress(W, ship, t) * 100}%"></i></div>` : ''}
    <div class="bars">${bar('내구', ship.durability, type.durability)}${bar('사기', ship.morale, R.morale.max)}${bar('화물', E.cargoUsed(ship), type.cargo, 'cargo')}</div>
    ${warnings.map((w) => `<p class="warn-line">${esc(w)}</p>`).join('')}
    ${cargo}
    ${actions}
  </section>`;
}

function market(port, docked, active, plague, t) {
  if (plague) return `<section class="card"><h2>${icon('plague')} 시장</h2><p class="warn-line">역병으로 시장이 닫혀 있어요.</p></section>`;
  const shipPick = docked.length > 1
    ? `<div class="ship-pick"><span>실을 배</span>${docked.map((s) => `<button class="chip small ${s.uid === ui.shipUid ? 'on' : ''}" data-act="pick-ship" data-ship="${s.uid}">${esc(s.name)} <small>${E.cargoFree(W, s)}칸</small></button>`).join('')}</div>`
    : active ? `<p class="muted small">${esc(active.name)}에 싣습니다 · 빈 칸 ${E.cargoFree(W, active)}</p>` : '<p class="muted small">이 항구에 배가 있어야 살 수 있어요.</p>';
  const events = E.activeEvents(S, t);
  const rows = W.goods.map((g) => {
    const tag = W.portTag[port.id][g.id];
    const f = E.fluctuation(W, S, port.id, g.id, t);
    const buyP = E.buyPrice(W, S, port.id, g.id, t, active);
    const sellP = E.sellPrice(W, S, port.id, g.id, t, active);
    const trend = f <= 0.92 ? '<span class="trend cheap">지금 싸요</span>' : f >= 1.08 ? '<span class="trend dear">지금 비싸요</span>' : '';
    const flags = events.filter((e) => e.portId === port.id && e.goodId === g.id).map((e) => (e.type === 'royal_order' ? `<span class="trend royal">특주 ×${W.R.events.royal_order.mult}</span>` : '<span class="trend cheap">풍년</span>')).join('');
    const tut = !S.tutorial.done && S.tutorial.step === 0 && g.id === 'wine' && port.id === 'lisbon' ? 'tut-target' : '';
    return `<li class="good ${tut}">
      ${img(g.image, '', 'good-img')}
      <div class="good-name"><b>${esc(g.name)}</b>${tag ? `<span class="tag ${tag}">${TAG_LABEL[tag]}</span>` : ''}${trend}${flags}</div>
      <div class="good-price"><span><small>사기</small>${n(buyP)}</span><span><small>팔기</small>${n(sellP)}</span></div>
      <button class="btn small ${tut ? 'pulse' : ''}" data-act="buy" data-good="${g.id}" ${active ? '' : 'disabled'}>사기</button>
    </li>`;
  }).join('');
  return `<section class="card market">
    <div class="card-head"><h2>${icon('coin')} 시장</h2><span class="muted small">시세 변동까지 ${countdown(E.nextMarketChange(W, S, t), t)}</span></div>
    ${shipPick}
    <ul class="goods">${rows}</ul>
  </section>`;
}

function warehouseBlock(port, docked, active, t) {
  const used = E.warehouseUsed(S);
  const full = used >= S.warehouseCap;
  const lots = S.warehouse[port.id] || [];
  const plague = E.isPlagued(S, port.id, t);
  const others = Object.entries(S.warehouse).filter(([pid, l]) => pid !== port.id && l.length)
    .map(([pid, l]) => `${W.port[pid].name} ${n(l.reduce((a, x) => a + x.qty, 0))}`).join(' · ');
  const cost = E.warehouseExpandCost(W, S);
  return `<section class="card warehouse ${full ? 'full' : ''}">
    <div class="card-head"><h2>${icon('box')} 창고</h2>${cost != null ? `<button class="btn small ghost" data-act="expand-wh">+${W.R.warehouse.expandStep}칸 ${n(cost)}</button>` : ''}</div>
    ${bar('사용', used, S.warehouseCap, 'wh')}
    ${full ? '<p class="warn-line">창고가 가득 찼어요. 배에서 화물을 내릴 수 없어 배가 항구에 묶여요.</p>' : ''}
    <p class="muted small">창고 화물도 12시간마다 가치 -${pct(W.R.decay.step)} (최대 -${pct(W.R.decay.max)}). 보관한 항구에서만 팔거나 실을 수 있어요.</p>
    ${lots.length ? `<ul class="lots">${lots.map((l, i) => lotRow(l, i, { kind: 'wh', portId: port.id, active, closed: plague }, t)).join('')}</ul>` : `<p class="muted small">${esc(port.name)} 창고는 비어 있어요.</p>`}
    ${others ? `<p class="muted small">다른 항구 창고 : ${esc(others)}</p>` : ''}
  </section>`;
}

/* ---------- 2. 함대 ---------- */
function viewFleet(t) {
  const fleetCost = E.fleetExpandCost(W, S);
  const types = W.ships.map((type) => {
    const unlocked = E.isShipUnlocked(W, S, type.id);
    const can = unlocked && S.ships.length < S.fleetSlots && S.gold >= type.price;
    return `<li class="ship-type ${unlocked ? '' : 'locked'}">
      ${img(type.image, esc(type.name), 'ship-art')}
      <div><b>${esc(type.name)}</b><p class="muted small">${esc(type.note)} · 화물 ${type.cargo} · 속도 ×${type.speed} · 내구 ${type.durability}</p>
      <p class="small">${unlocked ? `${type.price ? `${n(type.price)}금화` : '무료'}` : `${icon('lock')} 명성 ${n(W.R.shipUnlock[type.id])}`}</p></div>
      <button class="btn small" data-act="buy-ship" data-type="${type.id}" ${can ? '' : 'disabled'}>구입</button>
    </li>`;
  }).join('');
  return pirateAlerts() + `
    <section class="card"><div class="card-head"><h2>${icon('fleet')} 함대 ${S.ships.length}/${S.fleetSlots}척</h2></div>
      <p class="muted small">새 배는 지금 보고 있는 항구(${esc(W.port[ui.portId].name)})에서 받아요.</p></section>
    ${S.ships.map((s) => shipCard(s, t, false)).join('')}
    <section class="card"><div class="card-head"><h2>${icon('anchor')} 조선소</h2>${fleetCost != null ? `<button class="btn small ghost" data-act="expand-fleet">${S.fleetSlots + 1}척째 자리 ${n(fleetCost)}</button>` : '<span class="muted small">최대</span>'}</div>
      <p class="muted small">${esc(W.data.balance.fleet.unlock_rule)}</p>
      <ul class="ship-types">${types}</ul></section>`;
}

/* ---------- 3. 지도 ---------- */
function viewMap(t) {
  const from = ui.mapFrom || ui.portId;
  const ports = W.ports;
  const routes = ports.filter((p) => p.id !== from && E.isPortUnlocked(W, S, p.id)).map((p) => {
    const r = routePath(from, p.id);
    return `<path d="M${r.x1} ${r.y1} Q${r.cx} ${r.cy} ${r.x2} ${r.y2}" class="route"/>`;
  }).join('');
  const voyages = S.ships.filter((s) => s.voyage).map((s) => {
    const r = routePath(s.voyage.from, s.voyage.to);
    const [x, y] = routePoint(r, E.voyageProgress(W, s, t));
    return `<path d="M${r.x1} ${r.y1} Q${r.cx} ${r.cy} ${r.x2} ${r.y2}" class="route active"/>
      <g class="mtok-pos" data-mship="${s.uid}" data-act="voyage-open" data-ship="${s.uid}" style="${tokenPos(x, y)}">${shipToken(E.shipType(W, s).image, s.status === 'pirate', E.shipFlip(W, s, s.voyage.from, s.voyage.to))}</g>`;
  }).join('');
  const nodes = ports.map((p) => {
    const [x, y] = MAP_POS[p.id];
    const unlocked = E.isPortUnlocked(W, S, p.id);
    const plague = E.isPlagued(S, p.id, t);
    const docked = S.ships.filter((s) => s.status === 'docked' && s.port === p.id).length;
    const below = ['seville', 'venice', 'mumbai', 'macau'].includes(p.id);
    const edge = p.id === 'macau'; // 오른쪽 끝 항구 이름은 지도 밖으로 나가지 않게 왼쪽으로
    return `<g class="node ${unlocked ? '' : 'locked'} ${p.id === from ? 'from' : ''} ${plague ? 'plague' : ''}" data-act="map-port" data-port="${p.id}">
      <circle cx="${x}" cy="${y}" r="${p.id === from ? 10 : 8}"/>
      ${docked ? `<text x="${x + 11}" y="${y - 8}" class="dock-n">${docked}</text>` : ''}
      <text x="${edge ? x + 12 : x}" y="${below ? y + 25 : y - 15}" text-anchor="${edge ? 'end' : 'middle'}">${esc(p.name)}${unlocked ? '' : ` · ${W.R.portUnlock[p.id]}`}</text>
    </g>`;
  }).join('');
  const list = ports.filter((p) => p.id !== from).map((p) => {
    const unlocked = E.isPortUnlocked(W, S, p.id);
    const hrs = E.voyageHours(W, from, p.id);
    return `<li class="${unlocked ? '' : 'locked'}"><span>${esc(p.name)}</span><span>${unlocked ? `${hrs}시간` : `${icon('lock')} 명성 ${n(W.R.portUnlock[p.id])}`}</span>${E.isPlagued(S, p.id, t) ? '<span class="tag rare">봉쇄</span>' : ''}</li>`;
  }).join('');
  const sailing = S.ships.filter((s) => s.voyage).map((s) => `<li><div class="sail-head"><span><b>${esc(s.name)}</b> ${esc(W.port[s.voyage.from].name)} → ${esc(W.port[s.voyage.to].name)}</span>
      <button class="btn small" data-act="voyage-open" data-ship="${s.uid}">상세보기</button></div>
      <div class="voyage-bar"><i data-progress="${s.uid}" style="width:${E.voyageProgress(W, s, t) * 100}%"></i></div>
      <span class="muted small">${s.status === 'pirate' ? '해적과 대치 중' : `남은 ${countdown(t + E.voyageRemaining(W, s, t), t)}`}</span></li>`).join('');
  return pirateAlerts() + `<section class="card map-card">
    <div class="card-head"><h2>${icon('map')} 항로 지도</h2><span class="muted small">항구를 누르면 출발지가 바뀌어요</span></div>
    <svg class="sea-map" viewBox="${MAP_VIEWBOX}" role="img" aria-label="항로 지도">
      <defs>${tokenClip()}</defs>
      <image href="${imgSrc(W.data.map_image)}" width="512" height="512"/>
      ${routes}${nodes}${voyages}
    </svg>
    <p class="muted small">${esc(W.data.voyage_time_rule)}</p>
  </section>
  <section class="card"><h2>${esc(W.port[from].name)}에서 (소형 범선 기준)</h2><ul class="route-list">${list}</ul></section>
  ${sailing ? `<section class="card"><h2>${icon('sail')} 항해 중</h2><ul class="sailing-list">${sailing}</ul></section>` : ''}`;
}

/* ---------- 항해 상세 (지도 탭 위에 겹쳐 여는 전체 화면) ---------- */
// 노선 그림(route_image_rule) 위를 배가 출항지 쪽 끝에서 목적지 쪽 끝으로 간다
function openVoyage(uid) {
  const ship = shipByUid(uid);
  if (!ship?.voyage) return;
  ui.routePreview = null;
  ui.voyage = { uid: ship.uid, from: ship.voyage.from, to: ship.voyage.to };
  try { history.pushState({ voyage: ship.uid }, ''); } catch { /* 무시 */ }
  renderVoyage();
  $('#voyage').scrollTop = 0;
}
function closeVoyage(fromHistory = false) {
  if (!ui.voyage) return;
  ui.voyage = null;
  renderVoyage();
  if (!fromHistory && history.state?.voyage) history.back();
}
function cargoSummary(ship) {
  const sum = {};
  for (const l of ship.cargo) sum[l.good] = (sum[l.good] || 0) + l.qty;
  const ids = Object.keys(sum);
  return ids.length
    ? `<ul class="vd-cargo">${ids.map((id) => `<li>${img(W.good[id].image, '', 'lot-img')}<b>${esc(W.good[id].name)}</b><span>x ${n(sum[id])}</span></li>`).join('')}</ul>`
    : '<p class="muted small">실은 화물이 없어요.</p>';
}
function renderVoyage() {
  const el = $('#voyage');
  const v = ui.voyage;
  if (!v) { el.hidden = true; el.innerHTML = ''; return; }
  const t = now();
  const ship = shipByUid(v.uid);
  if (!ship) { ui.voyage = null; el.hidden = true; el.innerHTML = ''; return; }
  const sailing = !!ship.voyage;
  if (sailing) { v.from = ship.voyage.from; v.to = ship.voyage.to; }
  const from = W.port[v.from];
  const to = W.port[v.to];
  const p = sailing ? E.voyageProgress(W, ship, t) : 1;
  const remain = sailing ? E.voyageRemaining(W, ship, t) : 0;
  const type = E.shipType(W, ship);
  // 노선 그림은 뒤집지 않는다 : 왼쪽 끝 = position 낮은 항구, 오른쪽 끝 = 높은 항구
  const [left, right] = [from, to].sort((a, b) => a.position - b.position);
  const flip = E.shipFlip(W, ship, v.from, v.to);
  const geo = routeGeo(v.from, v.to);
  let state;
  if (!sailing) state = `<p class="vd-state ok">${icon('anchor')} ${esc(to.name)}에 도착했어요. 항구에서 화물을 팔 수 있어요.</p>`;
  else if (ship.status === 'pirate') state = `<p class="vd-state bad">${icon('pirate')} 해적과 대치 중이에요. 몸값을 낼지 싸울지 정해야 항해를 계속해요.</p>`;
  else if (ship.voyage.returning) state = `<p class="vd-state bad">${icon('skull')} 반란이 일어나 되돌아가는 중이에요.</p>`;
  else state = '';
  const remainText = !sailing ? '도착' : ship.status === 'pirate' ? `${E.fmtDuration(remain)} (멈춤)` : `${countdown(t + remain, t)}`;
  el.innerHTML = `<div class="vd" role="dialog" aria-modal="true" aria-label="항해 상세">
    <header class="vd-top">
      <button class="vd-close" data-act="voyage-close" aria-label="닫기">${icon('close')}</button>
      <div class="vd-ports">
        <span class="vd-port">${img(from.image, '', 'vd-port-img')}<span><small>출항지</small><b>${esc(from.name)}</b></span></span>
        ${icon('arrow', 'vd-arrow')}
        <span class="vd-port to"><span><small>목적지</small><b>${esc(to.name)}</b></span>${img(to.image, '', 'vd-port-img')}</span>
      </div>
    </header>
    <div class="vd-sea">
      ${img(geo.file, `${esc(left.name)}–${esc(right.name)} 항로`, 'vd-route')}
      ${compassHtml(geo)}
      <svg class="vd-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline class="vd-line" points="${ptsAttr(geo.pts)}" vector-effect="non-scaling-stroke"/>
        <polyline class="vd-done" data-vd-done points="${ptsAttr(donePts(geo, p))}" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="vd-end ${left.id === v.from ? 'start' : ''}" style="left:${geo.L[0]}%;top:${geo.L[1]}%"></span>
      <span class="vd-end ${right.id === v.from ? 'start' : ''}" style="left:${geo.R[0]}%;top:${geo.R[1]}%"></span>
      <b class="vd-name left" style="left:max(4px, calc(${geo.L[0]}% - 28px));top:calc(${geo.L[1]}% + 12px)">${esc(left.name)}</b>
      <b class="vd-name right" style="right:max(4px, calc(${(100 - geo.R[0]).toFixed(1)}% - 28px));top:calc(${geo.R[1]}% + 12px)">${esc(right.name)}</b>
      <div class="vd-ship" data-vd-ship="${ship.uid}" style="${shipStyle(geo, p)}">
        <div class="vd-token ${ship.status === 'pirate' ? 'alert' : ''}">${img(type.image, esc(type.name), flip ? 'flip' : '')}</div>
      </div>
    </div>
    <section class="vd-info">
      ${state}${buffBar(t)}
      <div class="vd-pct"><span>진행률</span><b data-vd-pct>${Math.floor(p * 100)}%</b></div>
      <div class="voyage-bar"><i data-progress="${ship.uid}" style="width:${p * 100}%"></i></div>
      <dl class="vd-grid">
        <div><dt>남은 시간</dt><dd data-vd-remain>${remainText}</dd></div>
        <div><dt>도착 예정</dt><dd>${sailing ? timeText(t + remain) : '-'}</dd></div>
        <div><dt>배</dt><dd>${esc(ship.name)}${ship.name !== type.name ? ` <small class="muted">${esc(type.name)}</small>` : ""}</dd></div>
        <div><dt>선장</dt><dd>${esc(captainName(ship))}</dd></div>
      </dl>
      <h3 class="vd-h">실은 화물</h3>
      ${cargoSummary(ship)}
      <button class="btn primary wide" data-act="voyage-close">지도로 돌아가기</button>
    </section>
  </div>`;
  el.hidden = false;
  spinNeedle(v, routeBearing(v.from, v.to));
}

/* 나침반 : 항로 방위(route_bearing)를 가리키는 바늘. 상세보기를 열 때마다 북쪽(0도)에서 방위까지 돈다 */
const COMPASS_SIZE = 90; // 배 토큰(72px) x 1.25
const COMPASS_PAD = 12;
const COMPASS_CORNERS = ['tr', 'tl', 'br', 'bl'];
/** 방위 (0 북, 90 동). 키는 "{출발}-{도착}", 없으면 북쪽 */
function routeBearing(fromId, toId) {
  const deg = Number(W.data.route_bearing?.[`${fromId}-${toId}`]);
  return Number.isFinite(deg) ? deg : 0;
}
/** 오른쪽 위가 기본. 항로선·항구 이름과 겹치면 가장 덜 겹치는 모서리 */
function compassCorner(geo) {
  const w = Math.min(innerWidth, 560);
  const h = w / ROUTE_ASPECT;
  const px = geo.pts.map(([x, y]) => [(x / 100) * w, (y / 100) * h]);
  const marks = [];
  for (let i = 1; i < px.length; i++) {
    for (let k = 0; k <= 10; k++) {
      const x = px[i - 1][0] + ((px[i][0] - px[i - 1][0]) * k) / 10;
      const y = px[i - 1][1] + ((px[i][1] - px[i - 1][1]) * k) / 10;
      marks.push([x - 6, y - 6, x + 6, y + 6]);
    }
  }
  const [L, R] = [px[0], px[px.length - 1]];
  marks.push([L[0] - 30, L[1] + 12, L[0] + 70, L[1] + 42], [R[0] - 70, R[1] + 12, R[0] + 30, R[1] + 42]);
  let best = COMPASS_CORNERS[0];
  let fewest = Infinity;
  for (const c of COMPASS_CORNERS) {
    const x0 = c[1] === 'r' ? w - COMPASS_PAD - COMPASS_SIZE : COMPASS_PAD;
    const y0 = c[0] === 't' ? COMPASS_PAD : h - COMPASS_PAD - COMPASS_SIZE;
    const hit = marks.filter((m) => m[0] < x0 + COMPASS_SIZE && m[2] > x0 && m[1] < y0 + COMPASS_SIZE && m[3] > y0).length;
    if (hit < fewest) { best = c; fewest = hit; }
    if (!hit) break;
  }
  return best;
}
/** 나침반 그림 + 바늘 (그림을 못 읽으면 나침반 전체를 뺀다) */
function compassHtml(geo) {
  return `<div class="vd-compass ${compassCorner(geo)}" aria-hidden="true">
        <img src="${imgSrc('compass-rose.webp')}" alt="" onerror="this.parentNode.remove()">
        <div class="vd-needle" data-vd-needle><svg viewBox="0 0 100 100">
          <polygon points="50,6 58,50 42,50" fill="#C0392B"/>
          <polygon points="50,94 58,50 42,50" fill="#FFF8E7"/>
          <circle cx="50" cy="50" r="6" fill="#D99A26"/>
        </svg></div>
      </div>`;
}
/** 바늘 회전 : 직전 각도(처음 열면 0)에서 방위까지. 다시 그려도 같은 방위면 그 자리 */
function spinNeedle(v, deg) {
  const nd = document.querySelector('[data-vd-needle]');
  if (!nd) return;
  const start = v.needleDeg ?? 0;
  v.needleDeg = deg;
  nd.style.transform = `rotate(${start}deg)`;
  if (start === deg) return;
  nd.getBoundingClientRect();
  nd.classList.add('turning');
  nd.style.transform = `rotate(${deg}deg)`;
}
/** 노선 그림과 그 위 항로 (pts 첫 점 L = 왼쪽 = position 낮은 항구 표지, 끝 점 R = 오른쪽) */
function routeGeo(fromId, toId) {
  const file = E.routeImage(W, fromId, toId);
  const pts = ROUTE_PATHS[file.replace(/^route-|.webp$/g, '')];
  // 구간 길이는 그림 실제 비율(가로 x1.5)로 잰다
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * ROUTE_ASPECT, pts[i][1] - pts[i - 1][1]));
  return { file, pts, acc, L: pts[0], R: pts[pts.length - 1], fromId, toId };
}
/** 왼쪽 끝에서 항로 길이 비율 u (0~1)인 곳 : [x, y, 구간 번호] */
function pointAlong(geo, u) {
  const { pts, acc } = geo;
  const d = Math.min(1, Math.max(0, u)) * acc[acc.length - 1];
  let i = 1;
  while (i < acc.length - 1 && acc[i] < d) i++;
  const k = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k, i];
}
/** 진행률 p일 때 그림 위 배 자리 (%) : 출항지 표지 → 목적지 표지, 항로 길이 기준 */
function routeAt(geo, p) {
  const [x, y] = pointAlong(geo, E.routeX(W, geo.fromId, geo.toId, p));
  return [x, y];
}
/** 배 토큰 자리 : 그림 끝에서 토큰(지름 72px, 항로점 위 62px~아래 10px)이 잘리지 않게 안쪽으로 붙인다 */
function shipStyle(geo, p) {
  const [x, y] = routeAt(geo, p);
  return `left:clamp(38px, ${x.toFixed(3)}%, calc(100% - 38px));top:clamp(64px, ${y.toFixed(3)}%, calc(100% - 20px))`;
}
/** 지나온 항로 : 출항지 쪽 표지부터 배 자리까지의 꺾은선 */
function donePts(geo, p) {
  const u = E.routeX(W, geo.fromId, geo.toId, p);
  const [x, y, i] = pointAlong(geo, u);
  return E.routeGoesRight(W, geo.fromId, geo.toId) ? [...geo.pts.slice(0, i), [x, y]] : [[x, y], ...geo.pts.slice(i)];
}
const ptsAttr = (pts) => pts.map(([x, y]) => `${+x.toFixed(3)},${+y.toFixed(3)}`).join(' ');

/* 개발용 항로 미리보기 (?dev) : 노선 그림 위 항로·항구 표지·배 자리 확인. 저장 데이터는 건드리지 않는다 */
const ROUTE_KEYS = Object.keys(ROUTE_PATHS);
const routeLabel = (key) => key.split('-').map((id) => W.port[id]?.name || id).join('–');
const devRouteOptions = (sel) => ROUTE_KEYS.map((k) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(routeLabel(k))}</option>`).join('');
/** 미리보기 열기 (key 없으면 설정 화면에서 고른 노선) */
function openRoutePreview(key) {
  if (ui.voyage) closeVoyage();
  ui.routePreview = { key: key || ui.devRouteKey || ROUTE_KEYS[0], p: 0.5, rev: false, ship: 0 };
  renderRoutePreview();
  $('#voyage').scrollTop = 0;
}
function closeRoutePreview() {
  ui.routePreview = null;
  const el = $('#voyage');
  el.hidden = true; el.innerHTML = '';
}
/** 미리보기 그리기 : 항해 상세와 같은 그림·항로선·표지·배 토큰 */
function renderRoutePreview() {
  const rp = ui.routePreview;
  const el = $('#voyage');
  const [a, b] = rp.key.split('-');
  const [fromId, toId] = rp.rev ? [b, a] : [a, b];
  const geo = routeGeo(fromId, toId);
  const [left, right] = [W.port[a], W.port[b]].sort((x, y) => x.position - y.position);
  const type = W.ships[rp.ship] || W.ships[0];
  const goesRight = E.routeGoesRight(W, fromId, toId);
  const flip = type.facing === 'right' ? !goesRight : goesRight;
  const idx = ROUTE_KEYS.indexOf(rp.key);
  el.innerHTML = `<div class="vd" role="dialog" aria-modal="true" aria-label="항로 미리보기">
    <header class="vd-top">
      <button class="vd-close" data-act="dev-route-close" aria-label="닫기">${icon('close')}</button>
      <div class="vd-ports"><span class="vd-port"><span><small>출항지</small><b>${esc(W.port[fromId].name)}</b></span></span>
        ${icon('arrow', 'vd-arrow')}
        <span class="vd-port to"><span><small>목적지</small><b>${esc(W.port[toId].name)}</b></span></span></div>
    </header>
    <div class="vd-sea">
      ${img(geo.file, `${esc(left.name)}–${esc(right.name)} 항로`, 'vd-route')}
      ${compassHtml(geo)}
      <svg class="vd-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline class="vd-line" points="${ptsAttr(geo.pts)}" vector-effect="non-scaling-stroke"/>
        <polyline class="vd-done" data-vd-done points="${ptsAttr(donePts(geo, rp.p))}" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="vd-end ${left.id === fromId ? 'start' : ''}" style="left:${geo.L[0]}%;top:${geo.L[1]}%"></span>
      <span class="vd-end ${right.id === fromId ? 'start' : ''}" style="left:${geo.R[0]}%;top:${geo.R[1]}%"></span>
      <b class="vd-name left" style="left:max(4px, calc(${geo.L[0]}% - 28px));top:calc(${geo.L[1]}% + 12px)">${esc(left.name)}</b>
      <b class="vd-name right" style="right:max(4px, calc(${(100 - geo.R[0]).toFixed(1)}% - 28px));top:calc(${geo.R[1]}% + 12px)">${esc(right.name)}</b>
      <div class="vd-ship" data-vd-ship style="${shipStyle(geo, rp.p)}">
        <div class="vd-token">${img(type.image, esc(type.name), flip ? 'flip' : '')}</div>
      </div>
    </div>
    <section class="vd-info">
      <p class="muted small">개발용 항로 미리보기예요. ${esc(geo.file)} · 항로점 ${geo.pts.length}개 · 왼쪽 표지 (${geo.L.join(', ')}) · 오른쪽 표지 (${geo.R.join(', ')})</p>
      <label class="assign">노선 <select data-change="dev-route">${devRouteOptions(rp.key)}</select></label>
      <label class="assign">배 <select data-change="dev-route-ship">${W.ships.map((s, i) => `<option value="${i}" ${i === rp.ship ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label class="slider"><span>진행률 <b data-vd-pct>${Math.round(rp.p * 100)}%</b></span><input type="range" min="0" max="100" step="1" value="${Math.round(rp.p * 100)}" data-change="dev-route-p"></label>
      <div class="row-btns">
        <button class="btn small" data-act="dev-route-step" data-d="-1" ${idx <= 0 ? 'disabled' : ''}>이전 노선</button>
        <button class="btn small" data-act="dev-route-rev">방향 바꾸기</button>
        <button class="btn small" data-act="dev-route-play">처음부터 재생</button>
        <button class="btn small" data-act="dev-route-step" data-d="1" ${idx >= ROUTE_KEYS.length - 1 ? 'disabled' : ''}>다음 노선</button>
      </div>
      <button class="btn primary wide" data-act="dev-route-close">닫기</button>
    </section>
  </div>`;
  el.hidden = false;
  spinNeedle(rp, routeBearing(fromId, toId));
}
/** 진행률만 바꿔 배 자리·지나온 항로 갱신 */
function setRoutePreviewP(p) {
  const rp = ui.routePreview;
  if (!rp) return;
  rp.p = Math.min(1, Math.max(0, p));
  const [a, b] = rp.key.split('-');
  const geo = rp.rev ? routeGeo(b, a) : routeGeo(a, b);
  const sh = document.querySelector('[data-vd-ship]');
  const done = document.querySelector('[data-vd-done]');
  const pc = document.querySelector('[data-vd-pct]');
  const rg = document.querySelector('[data-change="dev-route-p"]');
  if (sh) sh.style.cssText = shipStyle(geo, rp.p);
  if (done) done.setAttribute('points', ptsAttr(donePts(geo, rp.p)));
  if (pc) pc.textContent = `${Math.round(rp.p * 100)}%`;
  if (rg && document.activeElement !== rg) rg.value = String(Math.round(rp.p * 100));
}
/** 0%에서 100%까지 4초 재생 */
function playRoutePreview() {
  const rp = ui.routePreview;
  if (!rp) return;
  const id = (rp.playId = (rp.playId || 0) + 1);
  const t0 = performance.now();
  const step = (ts) => {
    if (ui.routePreview !== rp || rp.playId !== id) return;
    const p = (ts - t0) / 4000;
    setRoutePreviewP(p);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/** 1초마다 배 위치·진행률만 갱신 */
function updateVoyageLive(t) {
  if (!ui.voyage) return;
  const ship = shipByUid(ui.voyage.uid);
  if (!ship?.voyage) return;
  const p = E.voyageProgress(W, ship, t);
  const sh = document.querySelector('[data-vd-ship]');
  const done = document.querySelector('[data-vd-done]');
  const pc = document.querySelector('[data-vd-pct]');
  const geo = routeGeo(ship.voyage.from, ship.voyage.to);
  if (sh) sh.style.cssText = shipStyle(geo, p);
  if (done) done.setAttribute('points', ptsAttr(donePts(geo, p)));
  if (pc) pc.textContent = `${Math.floor(p * 100)}%`;
}

/* ---------- 4. 항해일지 ---------- */
function viewLog() {
  const items = S.log.slice().reverse().slice(0, 150).map((l) => `<li class="log-item ${l.kind}">${icon(KIND_ICON[l.kind] || LOG_ICON[l.kind] || 'log')}<div><p>${esc(l.text)}</p><time>${timeText(l.t)}</time></div></li>`).join('');
  return `<section class="card"><h2>${icon('log')} 항해일지</h2><ul class="log-list">${items || '<li class="muted">아직 기록이 없어요.</li>'}</ul></section>`;
}
const LOG_ICON = { depart: 'sail', repair: 'wrench', rest: 'heart', build: 'anchor', hire: 'captain', start: 'port', shop: 'shop', item: 'box', attend: 'calendar', quest: 'flag' };

/* ---------- 5. 선장 ---------- */
function viewCaptain() {
  const cards = W.captains.map((c) => {
    const hired = S.captains.includes(c.id);
    const ship = S.ships.find((s) => s.captainId === c.id);
    let control;
    if (hired) {
      const opts = [`<option value="">쉬는 중</option>`].concat(S.ships.map((s) => `<option value="${s.uid}" ${ship?.uid === s.uid ? 'selected' : ''} ${s.status !== 'docked' && ship?.uid !== s.uid ? 'disabled' : ''}>${esc(s.name)}${s.status !== 'docked' ? ' (항해 중)' : ''}</option>`));
      control = `<label class="assign">맡은 배 <select data-change="assign" data-captain="${c.id}" ${ship && ship.status !== 'docked' ? 'disabled' : ''}>${opts.join('')}</select></label>`;
    } else {
      control = `<button class="btn small gold" data-act="hire" data-captain="${c.id}" ${S.gold >= c.hire_cost ? '' : 'disabled'}>고용 ${n(c.hire_cost)}금화</button>`;
    }
    return `<li class="capt ${hired ? 'hired' : ''}">${img(c.image, esc(c.name), 'capt-art')}
      <div class="capt-body"><b>${esc(c.name)}</b>${c.note ? `<span class="muted small"> · ${esc(c.note)}</span>` : ''}
        <p><span class="tag skill">${esc(c.skill)}</span> ${esc(c.effect)}</p>${control}</div></li>`;
  }).join('');
  return `<section class="card"><h2>${icon('captain')} 선장</h2><p class="muted small">선장은 한 배를 맡아 그 배의 거래·항해·전투에 능력을 더해요. 항구에 정박한 배만 선장을 바꿀 수 있어요.</p><ul class="capts">${cards}</ul></section>`;
}

/* ---------- 6. 상점 (아이템 구매·보관함) ---------- */
/** 사용 중인 효과(버프) 띠 */
function buffBar(t) {
  const list = E.activeBuffs(W, S, t);
  if (!list.length) return '';
  return `<ul class="buffs">${list.map((b) => `<li>${b.item ? img(b.item.image, '', 'buff-img') : ''}<span>${b.until ? `${esc(b.item?.name || '')} 사용 중 — 남은 ${countdown(b.until, t)}` : esc(b.text)}</span></li>`).join('')}</ul>`;
}
/** 관리자 테스트 버튼 (주소에 ?dev 를 붙였을 때만) */
function devTools() {
  return `<p class="muted small">아이템 사용 테스트용이에요. 일반 주소에서는 보이지 않아요.</p>
    <div class="row-btns">${[10000, 100000].map((a) => `<button class="btn small gold" data-act="dev-gold" data-amount="${a}">금화 +${n(a)}</button>`).join('')}<button class="btn small" data-act="dev-items">아이템 8종 +1</button></div>
    <p class="muted small">항해 중인 배 1척을 해적과 마주치게 해요. 항구 화면에서 [싸우기]를 누르면 정한 결과가 나와요.</p>
    <div class="row-btns"><button class="btn small" data-act="dev-pirate" data-won="1">해적 조우 (승리)</button><button class="btn small" data-act="dev-pirate" data-won="0">해적 조우 (패배)</button></div>`;
}
/** 관리자 테스트 : 해적 전투 결과 고정 (dev-pirate로 정한 배만, 판정 직전 난수 상태를 맞춘다) */
const devPirate = new Map();
function devForcedBattle(shipUid) {
  if (!DEV || !devPirate.has(shipUid)) return E.resolvePirate;
  const won = devPirate.get(shipUid);
  return (W2, S2, args, t) => {
    const ship = S2.ships.find((x) => x.uid === shipUid);
    const chance = ship ? E.battleWinChance(W2, ship) : 0.5;
    for (let k = 1; k < 100000; k++) if ((E.rand({ rng: k }) < chance) === won) { S2.rng = k; break; }
    const r = E.resolvePirate(W2, S2, args, t);
    if (S2 === S && r.ok) devPirate.delete(shipUid);
    return r;
  };
}
/** 다음 판매에 붙는 황금 깃발 배율 (판매 미리보기용) */
function saleFlag() {
  const b = S.buffs?.sale_price_mult;
  return b ? { mult: b.value, text: ` · ${W.item[b.itemId]?.name || ''} ×${b.value}` } : { mult: 1, text: '' };
}
function viewShop(t) {
  const goods = W.items.map((it) => {
    const gold = E.isGoldItem(it);
    return `<li class="item">${img(it.image, esc(it.name), 'item-art')}
      <div class="item-body"><b>${esc(it.name)}</b><p>${esc(it.desc)}</p>
        <span class="price">${gold ? `${icon('coin')} ${n(it.price_gold)}금화` : '유료 아이템 (준비 중)'}</span></div>
      <button class="btn small gold" data-act="item-buy" data-item="${it.id}" ${gold ? '' : 'disabled'}>구매</button></li>`;
  }).join('');
  const bag = W.items.map((it) => {
    const c = E.itemCount(S, it.id);
    return `<li class="item ${c ? '' : 'empty'}">${img(it.image, esc(it.name), 'item-art small')}
      <div class="item-body"><b>${esc(it.name)} <span class="qty">x ${c}</span></b><p>${esc(it.desc)}</p></div>
      <button class="btn small primary" data-act="item-use" data-item="${it.id}" ${c ? '' : 'disabled'}>사용</button></li>`;
  }).join('');
  return `<section class="card shop-head"><h2>${icon('shop')} 상점</h2><p class="shop-gold">${icon('coin')} 보유 금화 <b>${n(S.gold)}</b></p>
    <p class="muted small">아이템은 금화로 사서 보관함에 모아 두고, 필요할 때 씁니다. 같은 효과는 겹치지 않고 새로 쓴 것으로 바뀌며, 쓴 아이템은 환불되지 않아요.</p>${buffBar(t)}</section>
  ${DEV ? `<section class="card dev"><h2>관리자 테스트</h2>${devTools()}</section>` : ''}
  <section class="card"><h2>${icon('coin')} 아이템</h2><ul class="items">${goods}</ul></section>
  <section class="card"><h2>${icon('box')} 보관함</h2><ul class="items bag">${bag}</ul></section>`;
}
/** 아이템 사용 : 배를 고르는 아이템은 배가 1척이면 바로, 여러 척이면 고르게 한다 */
function useItemFlow(itemId) {
  const it = W.item[itemId];
  const type = it.effect.type;
  const sound = type === 'instant_arrival' ? 'bell' : 'click';
  const run = (shipUid) => (type === 'durability'
    ? (closeSheet(), actWithFx({ key: `item-use:${itemId}`, sel: `[data-act="item-use"][data-item="${itemId}"]`, fx: 'repair' }, E.useItem, { itemId, shipUid }, sound))
    : act(E.useItem, { itemId, shipUid }, sound));
  if (it.effect.target !== 'selected_ship' && type !== 'instant_arrival') { run(null); return; }
  const ships = type === 'instant_arrival' ? S.ships.filter((x) => x.status === 'sailing') : S.ships;
  if (!ships.length) { toast('항해 중인 배가 없습니다', 'error'); Snd.play('error'); return; }
  if (ships.length === 1) { run(ships[0].uid); return; }
  const stat = (x) => (type === 'durability' ? `내구 ${x.durability}/${E.shipType(W, x).durability}`
    : type === 'morale' ? `사기 ${x.morale}/${W.R.morale.max}`
      : `${W.port[x.voyage.to].name}까지 ${E.fmtClock(E.voyageRemaining(W, x, now()))}`);
  openSheet(`<h3>${esc(it.name)} — 어느 배에 쓸까요?</h3><ul class="dests">${ships.map((x) => `<li class="dest"><button data-sheet="go" data-to="${x.uid}"><span class="dest-name"><b>${esc(x.name)}</b></span><span class="dest-time">${esc(stat(x))}</span></button></li>`).join('')}</ul>
    <div class="row-btns"><button class="btn ghost" data-sheet="close">취소</button></div>`, { go: (uid) => run(Number(uid)) });
}

/* ---------- 8. 임무 (출석 보상 · 일일 미션) ---------- */
/** 보상 그림 : 아이템은 기존 아이템 그림, 금화는 SVG 동전 */
function rewardArt(r, cls = 'rw-art') {
  return r.type === 'item' && W.item[r.item] ? img(W.item[r.item].image, esc(W.item[r.item].name), cls) : `<span class="${cls} coin-art">${icon('coin')}</span>`;
}
const QUEST_UNIT = { voyage_complete: '회', storm_voyage_complete: '회', pirate_win: '회', attendance_claim: '회', goods_sold: '개', goods_bought: '개', daily_sale_profit: '금화', ships_sailing: '척', ports_sold_today: '곳' };
function viewQuest(t) {
  const A = W.data.attendance;
  const st = E.attendanceState(W, S, t);
  const cells = A.rewards.map((r) => {
    const state = st.claimed ? (r.day <= st.day ? 'got' : 'wait') : r.day < st.day ? 'got' : r.day === st.day ? 'today' : 'wait';
    const label = { got: '받음', today: '오늘', wait: '아직' }[state];
    return `<li class="att ${state}"><small>${r.day}일차</small>${rewardArt(r)}<b>${esc(E.rewardText(W, r))}</b><span class="att-state">${state === 'got' ? icon('check') : ''}${label}</span></li>`;
  }).join('');
  const today = A.rewards.find((r) => r.day === st.day);
  const attBtn = st.claimed
    ? `<button class="btn wide" disabled>오늘 받음 (${st.day}일차)</button>`
    : `<button class="btn gold wide" data-act="attend-claim">${st.day}일차 보상 받기 — ${esc(E.rewardText(W, today))}</button>`;
  const quests = E.dailyQuests(W, S, t).map((q) => {
    const unit = QUEST_UNIT[q.track] || '';
    const btn = q.claimed ? `<button class="btn small" disabled>${icon('check')}받음</button>`
      : `<button class="btn small gold" data-act="quest-claim" data-quest="${q.id}" ${q.done ? '' : 'disabled'}>받기</button>`;
    return `<li class="quest ${q.claimed ? 'claimed' : q.done ? 'done' : ''}">${rewardArt(q.reward, 'q-art')}
      <div class="q-body"><b>${esc(q.name)}</b><p>${esc(q.desc)}</p>
        <div class="q-bar"><i style="width:${(q.value / q.target) * 100}%"></i></div>
        <span class="q-prog">${n(q.value)}/${n(q.target)}${unit}</span><span class="q-reward">보상 ${esc(E.rewardText(W, q.reward))}</span></div>${btn}</li>`;
  }).join('');
  return `<section class="card"><h2>${icon('calendar')} 출석 보상</h2>
    <p class="muted small">하루 한 번 받아요. 이어서 받으면 다음 일차, 하루라도 빠지면 1일차부터, 7일차 다음 날도 1일차부터예요.</p>
    <ul class="att-board">${cells}</ul>${attBtn}</section>
  <section class="card"><h2>${icon('flag')} 오늘의 미션</h2>
    <p class="muted small">${esc(st.today)} · 자정에 새 미션 3개로 바뀌어요. 못 해도 불이익은 없어요.</p>
    <ul class="quests">${quests}</ul></section>`;
}
/** 오늘 받을 출석 보상이 있으면 팝업 (요약·타이틀·다른 창이 없을 때, 하루 한 번) */
function maybeShowAttendance() {
  if (!W.data.attendance || ui.summaryOpen || ui.sheet || !$('#title').hidden || !$('#overview').hidden) return;
  const t = now();
  const st = E.attendanceState(W, S, t);
  if (st.claimed || ui.attendPopup === st.today) return;
  ui.attendPopup = st.today;
  const r = W.data.attendance.rewards.find((x) => x.day === st.day);
  openSheet(`<div class="att-pop"><h3>${icon('calendar')} 오늘의 출석 보상</h3><p class="muted">${st.day}일차 / ${st.cycle}일</p>
    ${rewardArt(r, 'pop-art')}<p class="pop-reward">${esc(E.rewardText(W, r))}</p></div>
    <div class="row-btns"><button class="btn ghost" data-sheet="close">나중에</button><button class="btn gold" data-sheet="ok">받기</button></div>`, {
    ok: () => { closeSheet(); actWithFx({ key: 'attend', sel: '[data-act="attend-claim"]', fx: 'attendance', size: 180 }, E.claimAttendance, null, 'bell'); },
  });
}

/* ---------- 7. 설정 ---------- */
function viewSettings() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const R = W.R;
  const dev = DEV ? `<section class="card dev"><h2>개발용 시간 이동</h2><p class="muted small">현재 +${(devOffset() / H).toFixed(1)}시간</p>
    <div class="row-btns">${[1, 4, 6, 12, 24].map((h) => `<button class="btn small" data-act="dev-skip" data-h="${h}">+${h}시간</button>`).join('')}<button class="btn small ghost" data-act="dev-close">앱 끄고 다시 열기(8시간)</button></div></section>
    <section class="card dev"><h2>관리자 테스트</h2>${devTools()}</section>
    <section class="card dev"><h2>항로 미리보기</h2><p class="muted small">노선 그림 위 항로·항구 표지·배 자리를 확인해요. 저장 데이터는 바뀌지 않아요.</p>
      <div class="row-btns"><select data-change="dev-route-pick">${devRouteOptions(ui.devRouteKey)}</select><button class="btn small" data-act="dev-route">미리보기</button></div></section>` : '';
  return `<section class="card settings">
    <h2>${icon('gear')} 설정</h2>
    <label class="toggle"><span>${icon('bell')} 알림</span><input type="checkbox" data-change="notify" ${S.settings.notify ? 'checked' : ''}></label>
    <p class="muted small">${perm === 'unsupported' ? '이 브라우저는 알림을 지원하지 않아요.' : perm === 'denied' ? '브라우저에서 알림이 차단돼 있어요. 사이트 설정에서 허용해 주세요.' : '앱(탭)이 열려 있는 동안 배 도착·해적·폭풍을 알려 드려요. 서버가 없어 앱을 완전히 끄면 알림이 오지 않고, 다시 열 때 그동안 일어난 일을 보여 드려요.'}</p>
    <label class="slider"><span>${icon('volume')} 음량 <b id="vol-val">${S.settings.volume}</b></span><input type="range" min="0" max="100" step="5" value="${S.settings.volume}" data-change="volume"></label>
    <button class="btn" data-act="overview-open">${icon('log')}게임 개요 다시 보기</button>
    <button class="btn danger" data-act="reset">저장 초기화</button>
  </section>
  <section class="card rules"><h2>${icon('log')} 규칙 한눈에</h2>
    <ul class="plain small">
      <li>물건 값 = 기본가 × 항구 배율(특산 ${R.portMult.cheap} · 보통 ${R.portMult.normal} · 수요 ${R.portMult.expensive} · 귀함 ${R.portMult.rare}) × 시세(${R.fluctuation.hours}시간마다 ${R.fluctuation.min}~${R.fluctuation.max})</li>
      <li>도착한 배는 멈춰서 기다려요. 화물은 저절로 팔리지 않아요.</li>
      <li>대기·창고 화물은 ${R.decay.hours}시간마다 가치 -${pct(R.decay.step)} (최대 -${pct(R.decay.max)})</li>
      <li>항해마다 내구 -${R.wear.perVoyage} (수리 1당 ${R.wear.repairCost}금화) · 사기 -${R.morale.perVoyage}</li>
      <li>사기 ${R.morale.lowThreshold} 이하 속도 -${pct(R.morale.lowSpeedLoss)}, 0이면 반란 (화물 -${pct(R.morale.mutinyCargoLoss)}, 강제 귀항). 항구에서 1시간마다 +${R.morale.restHourGain}, 급여 ${R.morale.restUnit}당 ${R.morale.restCost}금화</li>
      <li>해적 ${pct(R.pirate.chance)} · 폭풍 ${pct(R.storm.chance)} (내구 -${R.storm.durability}, +${R.storm.extraHours}시간)</li>
      <li>명성 : 항해 완료 ${R.fame.voyage} · 새 항구 ${R.fame.newPort} · 희귀품(비단·향신료·은) 판매 ${R.fame.rareSold}</li>
    </ul></section>
  <section class="card about"><p class="muted small">${esc(W.data.game)} · 항구 ${W.ports.length} · 물건 ${W.goods.length} · 배 ${W.ships.length} · 선장 ${W.captains.length} · 데이터 v${W.data.version}<br>로그인·광고·결제 없음. 저장은 이 기기 브라우저에만 남아요.</p></section>
  ${dev}`;
}

/* ---------- 시트(아래에서 올라오는 창) ---------- */
function openSheet(html, handlers = {}) {
  ui.sheet = handlers;
  const el = $('#sheet');
  el.innerHTML = `<div class="sheet-back" data-sheet="close"></div><div class="sheet-body" role="dialog" aria-modal="true">${html}</div>`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('open'));
}
function closeSheet() {
  const el = $('#sheet');
  el.classList.remove('open');
  el.hidden = true;
  el.innerHTML = '';
  ui.sheet = null;
}

function qtySheet({ title, sub = '', max, preview, okLabel, onOk, initial }) {
  if (max <= 0) return;
  const start = Math.max(1, Math.min(max, initial ?? max));
  openSheet(`
    <h3>${esc(title)}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}
    <div class="qty"><button class="btn small" data-sheet="step" data-d="-10">-10</button><button class="btn small" data-sheet="step" data-d="-1">-1</button>
      <input type="number" id="qty-num" min="1" max="${max}" value="${start}" inputmode="numeric"><button class="btn small" data-sheet="step" data-d="1">+1</button><button class="btn small" data-sheet="step" data-d="10">+10</button></div>
    <input type="range" id="qty-range" min="1" max="${max}" value="${start}">
    <div class="qty-foot"><button class="link" data-sheet="max">최대 ${n(max)}</button><b id="qty-preview">${preview(start)}</b></div>
    <div class="row-btns"><button class="btn ghost" data-sheet="close">취소</button><button class="btn primary" data-sheet="ok">${esc(okLabel)}</button></div>`, {
    max, preview,
    get: () => Math.max(1, Math.min(max, Math.floor(Number($('#qty-num').value) || 1))),
    ok: () => onOk(ui.sheet.get()),
  });
}
function setQty(v) {
  const h = ui.sheet;
  const q = Math.max(1, Math.min(h.max, Math.floor(v) || 1));
  $('#qty-num').value = q;
  $('#qty-range').value = q;
  $('#qty-preview').innerHTML = h.preview(q);
}

function confirmSheet({ title, text, okLabel = '확인', danger = false, onOk }) {
  openSheet(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row-btns"><button class="btn ghost" data-sheet="close">취소</button><button class="btn ${danger ? 'danger' : 'primary'}" data-sheet="ok">${esc(okLabel)}</button></div>`, { ok: onOk });
}

function departSheet(ship) {
  const t = now();
  const rows = W.ports.filter((p) => p.id !== ship.port).map((p) => {
    const why = E.departCheck(W, S, ship, p.id, t);
    const blockedByShip = why && E.isPortUnlocked(W, S, p.id) && !E.isPlagued(S, p.id, t);
    const ms = E.nextVoyageMs(W, S, ship, p.id);
    const chance = E.pirateChance(W, S, ship.port, p.id, t);
    const sell = ship.cargo.length
      ? ship.cargo.map((l) => `${W.good[l.good].name} ${n(E.sellPrice(W, S, p.id, l.good, t, ship))}`).join(' · ')
      : '';
    return `<li class="dest ${why && !blockedByShip ? 'off' : ''}">
      <button data-sheet="go" data-to="${p.id}" ${why ? 'disabled' : ''}>
        <span class="dest-name"><b>${esc(p.name)}</b>${chance > W.R.pirate.chance ? '<span class="tag rare">해적 주의</span>' : ''}</span>
        <span class="dest-time">${E.isPortUnlocked(W, S, p.id) ? E.fmtDuration(ms) : `${icon('lock')} 명성 ${n(W.R.portUnlock[p.id])}`}</span>
        ${sell ? `<span class="dest-sell muted small">지금 시세 ${esc(sell)}</span>` : ''}
        ${why && !blockedByShip && E.isPortUnlocked(W, S, p.id) ? `<span class="dest-sell small danger">${esc(why)}</span>` : ''}
      </button></li>`;
  }).join('');
  const shipWhy = E.departCheck(W, S, ship, ship.port === 'lisbon' ? 'seville' : 'lisbon', t);
  const shipBlock = shipWhy && !shipWhy.includes('명성') && !shipWhy.includes('역병') ? `<p class="warn-line">${esc(shipWhy)}</p>` : '';
  openSheet(`<h3>${esc(ship.name)} 출항</h3>
    <p class="muted small">${esc(W.port[ship.port].name)}에서 · 화물 ${E.cargoUsed(ship)}/${E.shipType(W, ship).cargo} · 내구 ${ship.durability} · 사기 ${ship.morale} → ${Math.max(0, ship.morale - W.R.morale.perVoyage)}</p>
    ${shipBlock}<ul class="dests">${rows}</ul>
    <div class="row-btns"><button class="btn ghost" data-sheet="close">닫기</button></div>`, {
    go: (toId) => {
      const after = ship.morale - W.R.morale.perVoyage;
      const doGo = () => {
        closeSheet();
        actWithFx({ key: `depart:${ship.uid}`, sel: `[data-act="depart"][data-ship="${ship.uid}"]`, fx: 'departure', center: true, size: 200 },
          E.depart, { shipUid: ship.uid, toId }, 'sail');
      };
      const warns = [];
      if (after <= 0) warns.push('사기가 바닥이라 항해 도중 반란이 일어나요 (화물 30% 손실, 강제 귀항).');
      if (!ship.cargo.length) warns.push('화물칸이 비어 있어요.');
      if (warns.length) {
        closeSheet();
        confirmSheet({ title: `${W.port[toId].name}로 출항할까요?`, text: warns.join(' '), okLabel: '출항', danger: after <= 0, onOk: doGo });
      } else doGo();
    },
  });
}

/** 타이틀 화면 (첫 실행) */
function showTitle() {
  const d = W.data;
  const el = $('#title');
  el.innerHTML = `<div class="title-card">
    ${img(d.title_image, '순풍 타이틀', 'title-hero')}
    <h1>${esc(d.game)}</h1>
    <p class="title-en">${esc(d.english_name)}</p>
    <p class="title-concept">${esc(d.concept)}</p>
    <button class="btn gold wide" data-act="title-start">${icon('sail')}출항하기</button>
  </div>`;
  el.hidden = false;
}

/** 게임 개요 (첫 실행 1번, 설정에서 다시 보기) */
const OVERVIEW_KEY = 'seenGameOverview';
function maybeShowOverview() {
  if (store.get(OVERVIEW_KEY)) return false;
  showOverview(false);
  return true;
}
function showOverview(replay) {
  ui.overviewReplay = replay;
  const cards = [
    ['coin', '무역', '항구마다 물건값이 달라요. 싸게 사서, 비싸게 파는 게 기본이에요.'],
    ['sail', '항해', '배를 보내면 실제 시간으로 항해해요. 자는 동안에도 배는 목적지로 가요.'],
    ['wrench', '관리', '내버려두면 손해예요. 창고가 차고 화물값이 떨어지고, 배도 닳아요. 해적과 폭풍도 조심하세요.'],
  ].map(([ic, title, text], i) => `<li class="ov-card"><span class="ov-num">${i + 1}</span><div><h3>${icon(ic)}${title}</h3><p>${text}</p></div></li>`).join('');
  const el = $('#overview');
  el.innerHTML = `<div class="overview-card" role="dialog" aria-modal="true" aria-labelledby="ov-title">
    <h2 id="ov-title">게임 개요</h2>
    <ol class="ov-cards">${cards}</ol>
    <p class="ov-goal">${icon('fame')}명성을 쌓으면 새 항구와 배가 열려요.</p>
    <button class="btn gold wide" data-act="overview-start">${icon('sail')}게임 시작</button>
  </div>`;
  el.hidden = false;
}

function showSummary(since, t) {
  const sum = E.summarize(W, S, since, t);
  if (!sum.lines.length && sum.elapsed < 30 * 60 * 1000) return;
  ui.summaryOpen = true;
  const lines = sum.lines.length ? sum.lines : ['조용한 시간이었어요. 바다에 별일이 없었어요.'];
  const logs = sum.logs.slice(-8).reverse().map((l) => `<li>${icon(KIND_ICON[l.kind] || 'log')}<span>${esc(l.text)}</span><time>${timeText(l.t)}</time></li>`).join('');
  const el = $('#summary');
  el.innerHTML = `<div class="summary-card" role="dialog" aria-modal="true" aria-labelledby="sum-title">
    ${img(W.data.title_image, '', 'night')}
    <h2 id="sum-title">자고 있는 동안 일어난 일</h2>
    <p class="muted">${E.fmtDuration(sum.elapsed)} 지났어요</p>
    <ul class="sum-lines">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    ${logs ? `<details><summary>자세히</summary><ul class="sum-logs">${logs}</ul></details>` : ''}
    <button class="btn primary wide" data-act="summary-close">확인</button>
  </div>`;
  el.hidden = false;
}

/* ---------- 행동 ---------- */
/** 애니메이션 재생 중인 버튼 (키 → 버튼 선택자) : 같은 버튼 중복 클릭만 막는다 */
const busy = new Map();
function lockBusyButtons() {
  for (const sel of busy.values()) for (const b of document.querySelectorAll(sel)) b.disabled = true;
}
/**
 * 버튼 피드백 애니메이션을 1회 재생한 뒤 효과 적용 (act).
 * 미리 사본 상태로 실행해 보고 실패할 일이면 (예 : 금화 부족) 애니메이션 없이 바로 안내한다.
 * 애니메이션을 못 띄우면 바로 적용한다. 재생 중에도 다른 조작은 그대로 된다.
 * outcome(r) : 적용 결과에 맞는 두 번째 애니메이션 이름. 첫 애니메이션 뒤 바로 적용·저장하고,
 *   두 번째 애니메이션이 끝난 뒤 결과를 안내한다 (재생 중 버튼 잠금 유지, 못 띄우면 바로 안내).
 */
async function actWithFx({ key, sel, fx, anchor = null, center = false, size, outcome = null }, fn, args, sound) {
  if (busy.has(key)) return null;
  const probe = fn(W, structuredClone(S), args, now());
  if (!probe.ok) return act(fn, args, sound);
  busy.set(key, sel);
  lockBusyButtons();
  const at = center ? null : anchor || document.querySelector(sel);
  let r = null;
  try {
    await playFx(fx, { anchor: at, size });
    if (outcome) {
      r = fn(W, S, args, now());
      save();
      const next = r.ok ? outcome(r) : null;
      if (next) await playFx(next, { anchor: at, size });
    }
  } finally {
    busy.delete(key);
  }
  return r ? showResult(r, sound) : act(fn, args, sound);
}

function act(fn, args, sound = 'coin') {
  return showResult(fn(W, S, args, now()), sound);
}
/** 행동 결과 안내 · 저장 · 다시 그리기 */
function showResult(r, sound = 'coin') {
  if (r.ok) { toast(r.msg, r.won === false ? 'lose' : 'info'); Snd.play(sound); } else { toast(r.error, 'error'); Snd.play('error'); }
  E.syncTutorial(W, S);
  closeSheet();
  save();
  render();
  return r;
}

const ACTIONS = {
  tab: (d) => { ui.tab = d.tab; render(); window.scrollTo(0, 0); },
  port: (d) => { ui.portId = d.port; ui.tab = 'port'; render(); window.scrollTo(0, 0); },
  'pick-ship': (d) => { ui.shipUid = Number(d.ship); render(); },
  'map-port': (d) => { ui.mapFrom = d.port; render(); },
  'voyage-open': (d) => openVoyage(d.ship),
  'voyage-close': () => closeVoyage(),
  buy: (d) => {
    const t = now();
    const ship = shipByUid(ui.shipUid);
    if (!ship) return;
    const unit = E.buyPrice(W, S, ui.portId, d.good, t, ship);
    const max = Math.min(E.cargoFree(W, ship), Math.floor(S.gold / unit));
    if (max <= 0) { toast(E.cargoFree(W, ship) <= 0 ? '배에 자리가 없어요.' : '금화가 부족해요.', 'error'); Snd.play('error'); return; }
    const tut = !S.tutorial.done && S.tutorial.step === 0 && d.good === 'wine';
    qtySheet({
      title: `${W.good[d.good].name} 사기`, sub: `개당 ${n(unit)}금화 · ${esc(ship.name)} 빈 칸 ${E.cargoFree(W, ship)}`,
      max, initial: tut ? Math.min(20, max) : max, okLabel: '사기',
      preview: (q) => `${n(unit * q)}금화`,
      onOk: (q) => act(E.buy, { portId: ui.portId, goodId: d.good, qty: q, shipUid: ship.uid }),
    });
  },
  'sell-ship': (d) => {
    const ship = shipByUid(d.ship);
    const lot = ship?.cargo[Number(d.lot)];
    if (!lot) return;
    const t = now();
    const unit = E.sellPrice(W, S, ship.port, lot.good, t, ship) * (1 - E.decayLoss(W, lot, t, S));
    const flag = saleFlag();
    qtySheet({
      title: `${W.good[lot.good].name} 팔기`, sub: `개당 ${n(unit)}금화${E.decayLoss(W, lot, t, S) ? ` (가치 -${pct(E.decayLoss(W, lot, t, S))} 반영)` : ''}${flag.text}`,
      max: lot.qty, okLabel: '팔기', preview: (q) => `${n(unit * q * flag.mult)}금화`,
      // 판매 애니메이션 : 재생 중에는 이 배의 판매·창고 내리기를 막아 화물 순서가 바뀌지 않게 함
      onOk: (q) => {
        closeSheet();
        actWithFx({ key: `sell:ship:${ship.uid}`, sel: `[data-act="sell-ship"][data-ship="${ship.uid}"], [data-act="unload"][data-ship="${ship.uid}"]`, fx: 'sell', size: 160,
          anchor: document.querySelector(`[data-act="sell-ship"][data-ship="${ship.uid}"][data-lot="${d.lot}"]`) },
        E.sellFromShip, { shipUid: ship.uid, lotIndex: Number(d.lot), qty: q });
      },
    });
  },
  'sell-wh': (d) => {
    const lot = (S.warehouse[d.port] || [])[Number(d.lot)];
    if (!lot) return;
    const t = now();
    const unit = E.sellPrice(W, S, d.port, lot.good, t, null) * (1 - E.decayLoss(W, lot, t, S));
    const flag = saleFlag();
    qtySheet({
      title: `${W.good[lot.good].name} 팔기 (창고)`, sub: `개당 ${n(unit)}금화${flag.text}`, max: lot.qty, okLabel: '팔기',
      preview: (q) => `${n(unit * q * flag.mult)}금화`,
      // 판매 애니메이션 : 재생 중에는 이 항구 창고의 판매·배에 싣기를 막아 화물 순서가 바뀌지 않게 함
      onOk: (q) => {
        closeSheet();
        actWithFx({ key: `sell:wh:${d.port}`, sel: `[data-act="sell-wh"][data-port="${d.port}"], [data-act="load"][data-port="${d.port}"]`, fx: 'sell', size: 160,
          anchor: document.querySelector(`[data-act="sell-wh"][data-port="${d.port}"][data-lot="${d.lot}"]`) },
        E.sellFromWarehouse, { portId: d.port, lotIndex: Number(d.lot), qty: q });
      },
    });
  },
  unload: (d) => {
    const ship = shipByUid(d.ship);
    const lot = ship?.cargo[Number(d.lot)];
    if (!lot) return;
    const free = E.warehouseFree(S);
    if (free <= 0) { act(E.unload, { shipUid: ship.uid, lotIndex: Number(d.lot), qty: lot.qty }); return; }
    qtySheet({
      title: `${W.good[lot.good].name} 창고에 내리기`, sub: `창고 빈 칸 ${n(free)}`, max: Math.min(lot.qty, free), okLabel: '내리기',
      preview: (q) => `${n(q)}개`,
      onOk: (q) => act(E.unload, { shipUid: ship.uid, lotIndex: Number(d.lot), qty: q }, 'click'),
    });
  },
  load: (d) => {
    const lot = (S.warehouse[d.port] || [])[Number(d.lot)];
    const ship = shipByUid(ui.shipUid);
    if (!lot || !ship) return;
    const max = Math.min(lot.qty, E.cargoFree(W, ship));
    if (max <= 0) { toast('배에 자리가 없어요.', 'error'); return; }
    qtySheet({
      title: `${W.good[lot.good].name} ${ship.name}에 싣기`, sub: `빈 칸 ${E.cargoFree(W, ship)}`, max, okLabel: '싣기',
      preview: (q) => `${n(q)}개`,
      onOk: (q) => act(E.load, { portId: d.port, lotIndex: Number(d.lot), qty: q, shipUid: ship.uid }, 'click'),
    });
  },
  depart: (d) => departSheet(shipByUid(d.ship)),
  repair: (d, el) => actWithFx({ key: `repair:${d.ship}`, sel: `[data-act="repair"][data-ship="${d.ship}"]`, fx: 'repair', anchor: el },
    E.repair, { shipUid: Number(d.ship) }, 'click'),
  rest: (d, el) => actWithFx({ key: `rest:${d.ship}`, sel: `[data-act="rest"][data-ship="${d.ship}"]`, fx: 'rest', anchor: el },
    E.rest, { shipUid: Number(d.ship) }, 'click'),
  pirate: async (d, el) => {
    const args = { shipUid: Number(d.ship), choice: d.choice };
    // 싸우기는 전투 → 승리/패배, 몸값은 몸값 애니메이션 뒤 결과 적용 (재생 중엔 그 배의 몸값·싸우기 버튼 모두 잠금)
    const fight = d.choice === 'fight';
    const r = await actWithFx({ key: `pirate:${d.ship}`, sel: `[data-act="pirate"][data-ship="${d.ship}"]`, fx: fight ? 'battle' : 'ransom', anchor: el.closest('.pirate-alert') || el, size: fight ? 200 : 160,
      outcome: fight ? (res) => (res.won ? 'victory' : 'defeat') : null },
      fight ? devForcedBattle(args.shipUid) : E.resolvePirate, args, fight ? 'thunder' : 'coin');
    if (r?.ok && r.won === false) Snd.play('alarm');
  },
  'expand-wh': () => act(E.expandWarehouse, null, 'click'),
  'expand-fleet': () => act(E.expandFleet, null, 'click'),
  'buy-ship': (d) => act(E.buyShip, { typeId: d.type, portId: ui.portId }, 'bell'),
  hire: (d) => act(E.hireCaptain, { captainId: d.captain }),
  'item-buy': (d, el) => actWithFx({ key: `item-buy:${d.item}`, sel: `[data-act="item-buy"][data-item="${d.item}"]`, fx: 'purchase', anchor: el, size: 140 },
    E.buyItem, { itemId: d.item }),
  'item-use': (d) => useItemFlow(d.item),
  'title-start': () => { $('#title').hidden = true; $('#title').innerHTML = ''; Snd.play('sail'); if (!maybeShowOverview()) maybeShowAttendance(); },
  'overview-open': () => showOverview(true),
  'overview-start': () => {
    $('#overview').hidden = true; $('#overview').innerHTML = '';
    if (ui.overviewReplay) return;
    store.set(OVERVIEW_KEY, '1');
    Snd.play('sail');
    maybeShowAttendance();
  },
  'tut-done': () => { S.tutorial.done = true; save(); render(); },
  'summary-close': () => { $('#summary').hidden = true; $('#summary').innerHTML = ''; ui.summaryOpen = false; ui.portId = defaultPort(); render(); if (!maybeShowOverview()) maybeShowAttendance(); },
  'attend-claim': (d, el) => actWithFx({ key: 'attend', sel: '[data-act="attend-claim"]', fx: 'attendance', anchor: el, size: 180 },
    E.claimAttendance, null, 'bell'),
  'quest-claim': (d) => act(E.claimQuest, { questId: d.quest }, 'coin'),
  reset: () => confirmSheet({
    title: '저장을 초기화할까요?', text: '금화·배·명성·기록이 모두 지워지고 처음부터 다시 시작해요. 되돌릴 수 없어요.', okLabel: '초기화', danger: true,
    onOk: () => { store.del(SAVE_KEY); store.del(DEV_KEY); S = E.newGame(W, now()); ui.tab = 'port'; ui.portId = defaultPort(); save(); closeSheet(); render(); showTitle(); },
  }),
  'dev-skip': (d) => { store.set(DEV_KEY, String(devOffset() + Number(d.h) * H)); tick(); render(); },
  'dev-close': () => { save(); store.set(DEV_KEY, String(devOffset() + 8 * H)); location.reload(); },
  'dev-gold': (d) => {
    const amount = Number(d.amount);
    S.gold += amount;
    E.addLog(S, now(), 'shop', `관리자 테스트 : 금화 +${n(amount)}`);
    toast(`금화 +${n(amount)} (보유 ${n(S.gold)})`, 'info'); Snd.play('coin'); save(); render();
  },
  'dev-pirate': (d) => {
    const ship = S.ships.find((x) => x.status === 'sailing' && x.voyage);
    if (!ship) { toast('항해 중인 배가 없어요. 먼저 출항해 주세요.', 'error'); Snd.play('error'); return; }
    ship.status = 'pirate';
    ship.voyage.pausedAt = now();
    devPirate.set(ship.uid, d.won === '1');
    E.addLog(S, now(), 'pirate', `관리자 테스트 : ${ship.name} 해적 조우 (${d.won === '1' ? '승리' : '패배'} 고정)`, { ship: ship.uid });
    toast(`${ship.name}이(가) 해적을 만났어요. 항구 화면에서 [싸우기]를 눌러 보세요.`, 'info');
    ui.tab = 'port'; save(); render(); window.scrollTo(0, 0);
  },
  'dev-items': () => {
    E.ensureItemState(S);
    for (const it of W.items) S.inventory[it.id] = E.itemCount(S, it.id) + 1;
    E.addLog(S, now(), 'shop', '관리자 테스트 : 아이템 8종 +1');
    toast('아이템 8종을 1개씩 보관함에 넣었어요.', 'info'); Snd.play('coin'); save(); render();
  },
  'dev-route': () => openRoutePreview(),
  'dev-route-close': () => closeRoutePreview(),
  'dev-route-rev': () => { ui.routePreview.rev = !ui.routePreview.rev; ui.routePreview.p = 0; renderRoutePreview(); },
  'dev-route-play': () => playRoutePreview(),
  'dev-route-step': (d) => {
    const i = ROUTE_KEYS.indexOf(ui.routePreview.key) + Number(d.d);
    if (i < 0 || i >= ROUTE_KEYS.length) return;
    ui.routePreview.key = ui.devRouteKey = ROUTE_KEYS[i];
    renderRoutePreview();
  },
};

document.addEventListener('click', (e) => {
  Snd.unlockAudio();
  const sh = e.target.closest('[data-sheet]');
  if (sh && ui.sheet) {
    const k = sh.dataset.sheet;
    if (k === 'close') closeSheet();
    else if (k === 'ok') ui.sheet.ok?.();
    else if (k === 'step') setQty(ui.sheet.get() + Number(sh.dataset.d));
    else if (k === 'max') setQty(ui.sheet.max);
    else if (k === 'go') ui.sheet.go?.(sh.dataset.to);
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) fn(el.dataset, el);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'qty-range' || e.target.id === 'qty-num') {
    if (e.target.id === 'qty-range') setQty(Number(e.target.value));
    else $('#qty-preview').innerHTML = ui.sheet.preview(ui.sheet.get());
  }
  if (e.target.dataset.change === 'dev-route-p') {
    if (ui.routePreview) ui.routePreview.playId = (ui.routePreview.playId || 0) + 1;
    setRoutePreviewP(Number(e.target.value) / 100);
  }
  if (e.target.dataset.change === 'volume') {
    S.settings.volume = Number(e.target.value);
    Snd.setVolume(S.settings.volume / 100);
    $('#vol-val').textContent = S.settings.volume;
  }
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset.change;
  if (k === 'volume') { save(); Snd.play('coin'); }
  if (k === 'dev-route-pick') ui.devRouteKey = e.target.value;
  if (k === 'dev-route' && ui.routePreview) { ui.routePreview.key = ui.devRouteKey = e.target.value; renderRoutePreview(); }
  if (k === 'dev-route-ship' && ui.routePreview) { ui.routePreview.ship = Number(e.target.value); renderRoutePreview(); }
  if (k === 'assign') act(E.assignCaptain, { captainId: e.target.dataset.captain, shipUid: e.target.value ? Number(e.target.value) : null }, 'click');
  if (k === 'notify') {
    const on = e.target.checked;
    if (on && 'Notification' in window && Notification.permission !== 'granted') {
      Notification.requestPermission().then((p) => {
        S.settings.notify = p === 'granted';
        if (p !== 'granted') toast('알림이 허용되지 않았어요.', 'error');
        save(); render();
      }).catch(() => { S.settings.notify = false; render(); });
      return;
    }
    S.settings.notify = on && 'Notification' in window;
    save(); render();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.routePreview) closeRoutePreview();
  else if (e.key === 'Escape' && ui.sheet) closeSheet();
  else if (e.key === 'Escape' && ui.voyage) closeVoyage();
});
window.addEventListener('popstate', () => closeVoyage(true));

boot();
