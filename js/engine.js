// 순풍 게임 규칙 (화면과 무관한 순수 로직)
// 오프라인 진행은 타이머 없이 "지금 시각"까지의 경과 시간으로 계산한다 (advance).
// 무작위 결과는 출항할 때 미리 정해 저장해 두므로, 언제 계산해도 같은 결과가 나온다.
import { parseRules } from './rules.js';

export const HOUR = 3600 * 1000;
const LOG_MAX = 300;

/* ---------- 무작위 ---------- */
function hash32(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= 0x7c; h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return h >>> 0;
}
const hash01 = (...p) => hash32(...p) / 4294967296;
export function rand(S) {
  let t = (S.rng = (S.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/* ---------- 세계 (데이터 + 규칙) ---------- */
export function makeWorld(data) {
  const R = parseRules(data);
  const W = {
    data, R,
    ports: data.ports.slice().sort((a, b) => a.position - b.position),
    goods: data.goods,
    ships: data.ships,
    captains: data.captains,
    events: data.events,
    items: data.items || [],
    port: {}, good: {}, ship: {}, captain: {}, goodByName: {}, item: {},
  };
  for (const it of W.items) W.item[it.id] = it;
  for (const p of data.ports) W.port[p.id] = p;
  for (const g of data.goods) { W.good[g.id] = g; W.goodByName[g.name] = g; }
  for (const s of data.ships) W.ship[s.id] = s;
  for (const c of data.captains) W.captain[c.id] = c;
  // 항구별 물건 배율 : 특산 0.6 / 보통 1.0 / 수요 1.4 / 귀함 1.8
  // 귀함 : 수요 물건 중 기본가가 가장 높은 물건 (예 : 런던은 향신료 1.8, 와인 1.4)
  W.portTag = {};
  for (const p of data.ports) {
    const tag = {};
    for (const n of p.cheap) tag[W.goodByName[n].id] = 'cheap';
    const wanted = p.expensive.map((n) => W.goodByName[n]);
    const top = Math.max(...wanted.map((g) => g.base_price));
    for (const g of wanted) tag[g.id] = g.base_price === top ? 'rare' : 'expensive';
    W.portTag[p.id] = tag;
  }
  return W;
}

/* ---------- 새 게임 ---------- */
export function newGame(W, now, seed = (Math.random() * 2 ** 32) >>> 0) {
  const st = W.data.start;
  const startPort = W.ports.find((p) => p.name === st.port) || W.ports[0];
  const capt = W.captains.find((c) => c.name === st.captain) || W.captains[0];
  const S = {
    v: 1, seed: seed >>> 0, rng: seed >>> 0,
    startedAt: now, lastSeen: now,
    gold: st.gold, fame: 0,
    fleetSlots: W.R.fleet.start,
    warehouseCap: st.warehouse_capacity,
    warehouse: {},
    visited: [startPort.id],
    ships: [], captains: [capt.id],
    events: [], eventCursor: 0,
    rareRewarded: [],
    log: [],
    nextUid: 1, voyageSeq: 1,
    tutorial: { step: 0, done: false },
    settings: { notify: false, volume: 50 },
    inventory: {}, buffs: {}, tarp: [],
    attendance: { last_claim_date: null, streak: 0 },
    daily: null,
  };
  for (const name of st.ships) {
    const type = W.ships.find((s) => s.name === name);
    addShip(W, S, type.id, startPort.id, now);
  }
  S.ships[0].captainId = capt.id;
  addLog(S, now, 'start', `${startPort.name}에서 무역 회사를 세웠어요. 금화 ${fmtNum(st.gold)}로 시작합니다.`);
  return S;
}

function addShip(W, S, typeId, portId, now) {
  const type = W.ship[typeId];
  const same = S.ships.filter((s) => s.typeId === typeId).length;
  const ship = {
    uid: S.nextUid++, typeId,
    name: same ? `${type.name} ${same + 1}호` : type.name,
    captainId: null,
    durability: type.durability, morale: W.R.morale.max, restFrom: now,
    status: 'docked', port: portId, cargo: [], voyage: null,
  };
  S.ships.push(ship);
  return ship;
}

/* ---------- 계산 도우미 ---------- */
export const fmtNum = (n) => Math.round(n).toLocaleString('ko-KR');
export const shipType = (W, ship) => W.ship[ship.typeId];
export const captainOf = (W, ship) => (ship.captainId ? W.R.captain[ship.captainId] : null);
export const cargoUsed = (ship) => ship.cargo.reduce((a, l) => a + l.qty, 0);
export const cargoFree = (W, ship) => shipType(W, ship).cargo - cargoUsed(ship);
export const warehouseUsed = (S) => Object.values(S.warehouse).flat().reduce((a, l) => a + l.qty, 0);
export const warehouseFree = (S) => S.warehouseCap - warehouseUsed(S);
export const isPortUnlocked = (W, S, portId) => S.fame >= W.R.portUnlock[portId];
export const isShipUnlocked = (W, S, typeId) => S.fame >= W.R.shipUnlock[typeId];
export const isRare = (W, goodId) => W.good[goodId].base_price >= W.R.rarePrice;
export const marketPeriod = (W, S, t) => Math.max(0, Math.floor((t - S.startedAt) / (W.R.fluctuation.hours * HOUR)));
export const nextMarketChange = (W, S, t) => S.startedAt + (marketPeriod(W, S, t) + 1) * W.R.fluctuation.hours * HOUR;

/** 시세 변동 배율 (첫 6시간은 1.0 : 튜토리얼 가격을 예시와 맞춤) */
export function fluctuation(W, S, portId, goodId, t) {
  const p = marketPeriod(W, S, t);
  if (p === 0) return 1;
  const { min, max } = W.R.fluctuation;
  return Math.round((min + hash01(S.seed, 'mkt', p, portId, goodId) * (max - min)) * 100) / 100;
}

export function activeEvents(S, t) {
  return S.events.filter((e) => e.startAt <= t && t < e.endAt);
}
export const isPlagued = (S, portId, t) => activeEvents(S, t).some((e) => e.type === 'plague' && e.portId === portId);

/** 시장 기준가 (구매가·판매가의 공통 부분) */
export function basePrice(W, S, portId, goodId, t) {
  const g = W.good[goodId];
  const tag = W.portTag[portId][goodId] || 'normal';
  let price = g.base_price * W.R.portMult[tag] * fluctuation(W, S, portId, goodId, t);
  for (const e of activeEvents(S, t)) {
    if (e.type === 'harvest' && e.portId === portId && e.goodId === goodId) price *= W.R.events.harvest.mult;
  }
  return price;
}
export function buyPrice(W, S, portId, goodId, t, ship) {
  const c = ship ? captainOf(W, ship) : null;
  return Math.max(1, Math.round(basePrice(W, S, portId, goodId, t) * (1 - (c?.buyDiscount || 0))));
}
/** 판매 단가 (화물 가치 하락 전) */
export function sellPrice(W, S, portId, goodId, t, ship) {
  const c = ship ? captainOf(W, ship) : null;
  let price = basePrice(W, S, portId, goodId, t) * (1 + (c?.sellBonus || 0));
  for (const e of activeEvents(S, t)) {
    if (e.portId !== portId) continue;
    if (e.type === 'festival') price *= W.R.events.festival.mult;
    if (e.type === 'royal_order' && e.goodId === goodId) price *= W.R.events.royal_order.mult;
  }
  return Math.max(1, Math.round(price));
}

/** 방수 천막 기간 중 [a, b) 와 겹치는 시간 */
function tarpOverlap(S, a, b) {
  let sum = 0;
  for (const [ws, we] of S?.tarp || []) sum += Math.max(0, Math.min(b, we) - Math.max(a, ws));
  return sum;
}
/** 대기 화물 가치 하락 단계 (12시간마다 1단계, 방수 천막 기간은 세지 않음) */
export function decaySteps(W, lot, t, S) {
  if (lot.since == null) return 0;
  const elapsed = Math.max(0, t - lot.since) - tarpOverlap(S, lot.since, t);
  const steps = Math.floor(Math.max(0, elapsed) / (W.R.decay.hours * HOUR));
  return Math.min(steps, Math.round(W.R.decay.max / W.R.decay.step));
}
export const decayLoss = (W, lot, t, S) => decaySteps(W, lot, t, S) * W.R.decay.step;
export const nextDecayAt = (W, lot, t, S) => {
  if (lot.since == null || decayLoss(W, lot, t, S) >= W.R.decay.max - 1e-9) return null;
  // 다음 단계까지 남은 '하락 시간'을 천막 기간을 건너뛰며 실제 시각으로 바꾼다
  let rem = (decaySteps(W, lot, t, S) + 1) * W.R.decay.hours * HOUR;
  let cur = lot.since;
  for (const [ws, we] of (S?.tarp || []).filter(([, e]) => e > lot.since).sort((a, b) => a[0] - b[0])) {
    if (ws > cur) { if (ws - cur >= rem) return cur + rem; rem -= ws - cur; }
    cur = Math.max(cur, we);
  }
  return cur + rem;
};

/** 항해 시간(ms) */
export function voyageHours(W, fromId, toId) {
  const d = Math.abs(W.port[fromId].position - W.port[toId].position);
  return Math.max(W.R.voyage.minHours, d * W.R.voyage.hoursPerStep);
}
export function shipSpeed(W, ship, moraleAfter) {
  const c = captainOf(W, ship);
  let speed = shipType(W, ship).speed * (1 + (c?.speedBonus || 0));
  if (moraleAfter <= W.R.morale.lowThreshold) speed *= 1 - W.R.morale.lowSpeedLoss;
  return speed;
}
/** 다음 출항 항해 시간 (순풍 돛 효과 포함) */
export function nextVoyageMs(W, S, ship, toId) {
  const m = S.buffs?.voyage_time_mult;
  return Math.round(plannedVoyageMs(W, ship, toId) * (m ? m.value : 1));
}
export function plannedVoyageMs(W, ship, toId) {
  const moraleAfter = ship.morale - W.R.morale.perVoyage;
  return Math.round((voyageHours(W, ship.port, toId) / shipSpeed(W, ship, moraleAfter)) * HOUR);
}
export function pirateChance(W, S, fromId, toId, t) {
  const war = activeEvents(S, t).some((e) => e.type === 'war' && (e.portId === fromId || e.portId === toId));
  return Math.min(1, W.R.pirate.chance * (war ? W.R.pirate.warMult : 1));
}
export function battleWinChance(W, ship) {
  const c = captainOf(W, ship);
  const durRatio = ship.durability / shipType(W, ship).durability;
  const p = W.R.pirate.baseWin + (c?.battleBonus || 0) + (durRatio - 0.5) * W.R.pirate.durabilityWeight;
  return Math.min(0.95, Math.max(0.05, p));
}
export function cargoValue(W, S, ship, t) {
  const portId = ship.status === 'docked' ? ship.port : ship.voyage?.to;
  return ship.cargo.reduce((a, l) => a + sellPrice(W, S, portId, l.good, t, ship) * (1 - decayLoss(W, l, t, S)) * l.qty, 0);
}

/** 항해 시각 계산 */
export function voyageArrival(W, v) {
  return v.departAt + v.baseMs + (v.stormDone ? W.R.storm.extraHours * HOUR : 0) + v.pauseTotal;
}
export function voyageProgress(W, ship, t) {
  const v = ship.voyage;
  if (!v) return 1;
  const at = ship.status === 'pirate' ? v.pausedAt : t;
  const total = v.baseMs + (v.stormDone ? W.R.storm.extraHours * HOUR : 0);
  const done = at - v.departAt - v.pauseTotal;
  return Math.min(1, Math.max(0, done / total));
}
/** 노선 그림 파일 (route_image_rule) : position이 낮은 항구를 먼저 쓴다 */
export function routeImage(W, aId, bId) {
  const [lo, hi] = [W.port[aId], W.port[bId]].sort((x, y) => x.position - y.position);
  return `route-${lo.id}-${hi.id}.webp`;
}
/** 노선 그림 위 방향 : 그림 왼쪽 = position 낮은 항구이므로 position이 커지면 오른쪽(동쪽)으로 간다 */
export const routeGoesRight = (W, fromId, toId) => W.port[toId].position > W.port[fromId].position;
/** 그림 왼쪽 끝 0 ~ 오른쪽 끝 1 위의 배 자리 */
export const routeX = (W, fromId, toId, progress) => (routeGoesRight(W, fromId, toId) ? progress : 1 - progress);
/** 뱃머리가 진행 방향을 보도록 배 그림을 뒤집을지 (ships.facing) */
export function shipFlip(W, ship, fromId, toId) {
  const right = routeGoesRight(W, fromId, toId);
  return shipType(W, ship).facing === 'right' ? !right : right;
}

/** 화면에 보여 줄 남은 시간 (아직 안 일어난 폭풍은 미리 알려 주지 않음) */
export function voyageRemaining(W, ship, t) {
  const v = ship.voyage;
  if (!v) return 0;
  if (ship.status === 'pirate') return voyageArrival(W, v) - v.pausedAt;
  return Math.max(0, voyageArrival(W, v) - t);
}

/* ---------- 기록 ---------- */
export function addLog(S, t, kind, text, extra = {}) {
  S.log.push({ t, kind, text, ...extra });
  S.log.sort((a, b) => a.t - b.t);
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
}

/* ---------- 화물 묶음 ---------- */
function pushLot(list, lot) {
  const same = list.find((l) => l.good === lot.good && l.since === lot.since && !!l.arrived === !!lot.arrived && l.voyageId === lot.voyageId);
  if (same) {
    same.cost = (same.cost * same.qty + lot.cost * lot.qty) / (same.qty + lot.qty);
    same.qty += lot.qty;
  } else list.push({ ...lot });
}
function shrinkCargo(cargo, keepRatio) {
  let lost = 0;
  for (const l of cargo) {
    const keep = Math.floor(l.qty * keepRatio + 1e-9);
    lost += l.qty - keep;
    l.qty = keep;
  }
  for (let i = cargo.length - 1; i >= 0; i--) if (cargo[i].qty <= 0) cargo.splice(i, 1);
  return lost;
}

/* ---------- 오프라인 진행 ---------- */
/** now까지 일어난 일을 계산해 상태에 반영하고, 새로 일어난 일 목록을 돌려준다. */
export function advance(W, S, now) {
  ensureItemState(S);
  ensureDaily(W, S, now);
  const happened = [];
  const note = (t, kind, text, extra) => { addLog(S, t, kind, text, extra); happened.push({ t, kind, text, ...extra }); };

  generateEvents(W, S, now, note);

  for (const ship of S.ships) {
    if (ship.status === 'docked') { restMorale(W, ship, now); continue; }
    advanceShip(W, S, ship, now, note);
  }
  happened.sort((a, b) => a.t - b.t);
  return happened;
}

function restMorale(W, ship, now) {
  const hours = Math.floor((now - ship.restFrom) / HOUR);
  if (hours <= 0) return;
  ship.morale = Math.min(W.R.morale.max, ship.morale + hours * W.R.morale.restHourGain);
  ship.restFrom += hours * HOUR;
}

function advanceShip(W, S, ship, now, note) {
  for (let guard = 0; guard < 10 && ship.status === 'sailing'; guard++) {
    const v = ship.voyage;
    const steps = [];
    if (v.stormAt != null && !v.stormDone) steps.push({ kind: 'storm', at: v.departAt + v.stormAt + (v.pirateAt != null && v.stormAt > v.pirateAt ? v.pauseTotal : 0) });
    if (v.pirateAt != null && !v.pirateDone) steps.push({ kind: 'pirate', at: v.departAt + v.pirateAt });
    if (v.mutinyAt != null && !v.mutinyDone) steps.push({ kind: 'mutiny', at: v.departAt + v.mutinyAt + (v.pirateAt != null && v.mutinyAt > v.pirateAt ? v.pauseTotal : 0) });
    steps.push({ kind: 'arrive', at: voyageArrival(W, v) });
    steps.sort((a, b) => a.at - b.at);
    const s = steps[0];
    if (s.at > now) return;
    const to = W.port[v.to];

    if (s.kind === 'storm') {
      v.stormDone = true;
      const dmg = Math.round(W.R.storm.durability * (captainOf(W, ship)?.stormDamageMult || 1));
      ship.durability = Math.max(0, ship.durability - dmg);
      note(s.at, 'storm', `${ship.name}이(가) ${to.name}로 가다 폭풍을 만났어요. 내구 -${dmg}, 항해 +${W.R.storm.extraHours}시간.`, { ship: ship.uid });
    } else if (s.kind === 'pirate') {
      ship.status = 'pirate';
      v.pausedAt = s.at;
      note(s.at, 'pirate', `${ship.name}이(가) 해적을 만났어요! 몸값을 낼지 싸울지 정해야 항해를 계속해요.`, { ship: ship.uid });
      return;
    } else if (s.kind === 'mutiny') {
      v.mutinyDone = true;
      const lost = shrinkCargo(ship.cargo, 1 - W.R.morale.mutinyCargoLoss);
      const elapsed = s.at - v.departAt - v.pauseTotal;
      const from = v.from;
      ship.voyage = {
        id: v.id, from: v.to, to: from, departAt: s.at, baseMs: Math.max(elapsed, 1),
        stormAt: null, stormDone: false, pirateAt: null, pirateDone: false, pauseTotal: 0, pausedAt: null,
        mutinyAt: null, mutinyDone: false, returning: true,
      };
      ship.morale = 0;
      note(s.at, 'mutiny', `${ship.name}에서 반란이 일어났어요! 화물 ${lost}개를 잃고 ${W.port[from].name}로 되돌아가요.`, { ship: ship.uid });
    } else {
      arrive(W, S, ship, s.at, note);
    }
  }
}

function arrive(W, S, ship, t, note) {
  const v = ship.voyage;
  const port = W.port[v.to];
  ship.status = 'docked';
  ship.port = v.to;
  ship.voyage = null;
  ship.restFrom = t;
  for (const l of ship.cargo) { l.arrived = true; l.since = t; l.voyageId = v.id; }
  const parts = [];
  if (v.returning) {
    note(t, 'arrive', `${ship.name}이(가) 반란 끝에 ${port.name}로 돌아왔어요.`, { ship: ship.uid, port: port.id });
    return;
  }
  questBump(W, S, t, 'voyage_complete', 1);
  if (v.stormDone) questBump(W, S, t, 'storm_voyage_complete', 1);
  if (v.pirateWon) questBump(W, S, t, 'pirate_win', 1);
  S.fame += W.R.fame.voyage;
  parts.push(`명성 +${W.R.fame.voyage}`);
  if (!S.visited.includes(port.id)) {
    S.visited.push(port.id);
    const gain = W.R.fame.newPort * (captainOf(W, ship)?.discoveryFameMult || 1);
    S.fame += gain;
    parts.push(`새 항구 발견 명성 +${gain}`);
  }
  const cargoText = ship.cargo.length ? ' 화물이 팔리길 기다리고 있어요.' : '';
  note(t, 'arrive', `${ship.name}이(가) ${port.name}에 도착했어요 (${parts.join(', ')}).${cargoText}`, { ship: ship.uid, port: port.id });
}

/** 6시간마다 돌발 이벤트 (시드로 정해져 언제 계산해도 같음) */
function generateEvents(W, S, now, note) {
  const period = marketPeriod(W, S, now);
  const types = W.events.map((e) => e.id);
  while (S.eventCursor < period) {
    S.eventCursor += 1;
    const p = S.eventCursor;
    if (hash01(S.seed, 'ev', p) >= W.R.events.chancePerPeriod) continue;
    const type = types[Math.floor(hash01(S.seed, 'evt', p) * types.length)];
    const ports = W.ports.filter((x) => isPortUnlocked(W, S, x.id));
    const port = ports[Math.floor(hash01(S.seed, 'evp', p) * ports.length)];
    const startAt = S.startedAt + p * W.R.fluctuation.hours * HOUR;
    const def = W.events.find((e) => e.id === type);
    const e = { id: `${p}`, type, portId: port.id, startAt, endAt: startAt + W.R.events[type].hours * HOUR };
    let text;
    if (type === 'harvest') {
      const cheap = port.cheap.map((n) => W.goodByName[n]);
      const g = cheap[Math.floor(hash01(S.seed, 'evg', p) * cheap.length)];
      e.goodId = g.id;
      text = `${port.name}에 ${g.name} 풍년! ${g.name} 값이 ${Math.round((1 - W.R.events.harvest.mult) * 100)}% 내렸어요.`;
    } else if (type === 'war') {
      text = `${port.name} 근해에 전쟁이 났어요. ${port.name}을(를) 오가는 항로의 해적이 ${W.R.pirate.warMult}배로 늘었어요.`;
    } else if (type === 'royal_order') {
      const g = W.goods[Math.floor(hash01(S.seed, 'evg', p) * W.goods.length)];
      e.goodId = g.id;
      text = `왕실 특주! ${port.name}에서 ${g.name}을(를) ${W.R.events.royal_order.mult}배 값에 사들여요.`;
    } else if (type === 'plague') {
      text = `${port.name}에 역병이 돌아 항구가 봉쇄됐어요. 입항과 거래를 할 수 없어요.`;
    } else {
      text = `${port.name}에서 항구 축제가 열렸어요. 모든 물건 판매가 +${Math.round((W.R.events.festival.mult - 1) * 100)}%.`;
    }
    e.text = text;
    S.events.push(e);
    note(startAt, 'event', `[${def.name}] ${text} (${W.R.events[type].hours}시간)`, { event: e.id });
  }
  S.events = S.events.filter((e) => e.endAt > now - 48 * HOUR);
}

/* ---------- 행동 ---------- */
const ok = (msg, extra) => ({ ok: true, msg, ...extra });
const fail = (error) => ({ ok: false, error });
const findShip = (S, uid) => S.ships.find((s) => s.uid === uid);
function tutorialCheck(W, S, ev) {
  const T = S.tutorial;
  if (T.done) return;
  if (T.step === 0 && ev === 'buy-wine') T.step = 1;
  else if (T.step === 1 && ev === 'depart-london') T.step = 2;
  else if (T.step === 2 && ev === 'arrive-london') T.step = 3;
  else if (T.step === 3 && ev === 'sell-wine') { T.step = 4; }
}
export function syncTutorial(W, S) {
  const T = S.tutorial;
  if (T.done || T.step !== 2) return;
  const s = S.ships.find((x) => x.status === 'docked' && x.port === 'london' && x.cargo.some((l) => l.good === 'wine' && l.arrived));
  if (s) tutorialCheck(W, S, 'arrive-london');
}

export function buy(W, S, { portId, goodId, qty, shipUid }, now) {
  qty = Math.floor(qty);
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'docked' || ship.port !== portId) return fail('이 항구에 정박한 배에만 실을 수 있어요.');
  if (isPlagued(S, portId, now)) return fail('역병으로 시장이 닫혀 있어요.');
  if (qty <= 0) return fail('수량을 정해 주세요.');
  if (qty > cargoFree(W, ship)) return fail(`배에 자리가 ${cargoFree(W, ship)}칸 남았어요.`);
  const unit = buyPrice(W, S, portId, goodId, now, ship);
  const cost = unit * qty;
  if (cost > S.gold) return fail(`금화가 부족해요 (필요 ${fmtNum(cost)}).`);
  S.gold -= cost;
  pushLot(ship.cargo, { good: goodId, qty, cost: unit, since: null, arrived: false, voyageId: null });
  questBump(W, S, now, 'goods_bought', qty);
  if (goodId === 'wine' && portId === 'lisbon' && ship.cargo.filter((l) => l.good === 'wine').reduce((a, l) => a + l.qty, 0) >= 20) tutorialCheck(W, S, 'buy-wine');
  return ok(`${W.good[goodId].name} ${qty}개를 ${fmtNum(cost)}금화에 샀어요.`, { cost });
}

function sellLot(W, S, list, idx, qty, portId, ship, now) {
  const lot = list[idx];
  if (!lot) return fail('화물을 찾을 수 없어요.');
  if (isPlagued(S, portId, now)) return fail('역병으로 시장이 닫혀 있어요.');
  qty = Math.min(Math.floor(qty), lot.qty);
  if (qty <= 0) return fail('수량을 정해 주세요.');
  const unit = sellPrice(W, S, portId, lot.good, now, ship) * (1 - decayLoss(W, lot, now, S));
  // 황금 깃발 : 다음 판매 1회 수익 배율 (선장 교섭술과 곱)
  const flag = S.buffs?.sale_price_mult;
  const revenue = Math.round(unit * qty * (flag ? flag.value : 1));
  if (flag) delete S.buffs.sale_price_mult;
  S.gold += revenue;
  const profit = Math.round(revenue - lot.cost * qty);
  let fameText = '';
  if (lot.arrived && lot.voyageId != null && isRare(W, lot.good) && !S.rareRewarded.includes(lot.voyageId)) {
    S.rareRewarded.push(lot.voyageId);
    if (S.rareRewarded.length > 200) S.rareRewarded.splice(0, 100);
    S.fame += W.R.fame.rareSold;
    fameText = ` 희귀품 판매 명성 +${W.R.fame.rareSold}.`;
  }
  questBump(W, S, now, 'goods_sold', qty);
  questBump(W, S, now, 'daily_sale_profit', revenue);
  questBump(W, S, now, 'ports_sold_today', 0, portId);
  const good = lot.good;
  lot.qty -= qty;
  if (lot.qty <= 0) list.splice(idx, 1);
  if (good === 'wine' && portId === 'london') tutorialCheck(W, S, 'sell-wine');
  const flagText = flag ? ` ${W.item[flag.itemId]?.name || '황금 깃발'} ×${flag.value} 적용.` : '';
  return ok(`${W.good[good].name} ${qty}개를 ${fmtNum(revenue)}금화에 팔았어요 (이익 ${profit >= 0 ? '+' : ''}${fmtNum(profit)}).${fameText}${flagText}`, { revenue, profit });
}

export function sellFromShip(W, S, { shipUid, lotIndex, qty }, now) {
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'docked') return fail('항구에 정박한 배의 화물만 팔 수 있어요.');
  return sellLot(W, S, ship.cargo, lotIndex, qty, ship.port, ship, now);
}
export function sellFromWarehouse(W, S, { portId, lotIndex, qty }, now) {
  const list = S.warehouse[portId] || [];
  const r = sellLot(W, S, list, lotIndex, qty, portId, null, now);
  if (!list.length) delete S.warehouse[portId];
  return r;
}

/** 배 → 창고 (창고가 차면 못 내림) */
export function unload(W, S, { shipUid, lotIndex, qty }, now) {
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'docked') return fail('정박한 배만 화물을 내릴 수 있어요.');
  const lot = ship.cargo[lotIndex];
  if (!lot) return fail('화물을 찾을 수 없어요.');
  const free = warehouseFree(S);
  if (free <= 0) return fail(`창고가 가득 찼어요 (${fmtNum(warehouseUsed(S))}/${fmtNum(S.warehouseCap)}). 화물을 팔거나 창고를 넓혀야 배가 출항할 수 있어요.`);
  qty = Math.min(Math.floor(qty), lot.qty, free);
  if (qty <= 0) return fail('수량을 정해 주세요.');
  const list = (S.warehouse[ship.port] ||= []);
  pushLot(list, { good: lot.good, qty, cost: lot.cost, since: lot.since ?? now, arrived: true, voyageId: lot.voyageId });
  lot.qty -= qty;
  if (lot.qty <= 0) ship.cargo.splice(lotIndex, 1);
  const short = qty < (lot.qty + qty) && warehouseFree(S) === 0 ? ' 창고가 가득 차서 일부만 내렸어요.' : '';
  return ok(`${W.good[lot.good].name} ${qty}개를 창고에 내렸어요.${short}`);
}

/** 창고 → 배 */
export function load(W, S, { portId, lotIndex, qty, shipUid }, now) {
  const ship = findShip(S, shipUid);
  const list = S.warehouse[portId] || [];
  const lot = list[lotIndex];
  if (!ship || ship.status !== 'docked' || ship.port !== portId) return fail('이 항구에 정박한 배에만 실을 수 있어요.');
  if (!lot) return fail('화물을 찾을 수 없어요.');
  qty = Math.min(Math.floor(qty), lot.qty, cargoFree(W, ship));
  if (qty <= 0) return fail('배에 자리가 없어요.');
  pushLot(ship.cargo, { good: lot.good, qty, cost: lot.cost, since: lot.since, arrived: false, voyageId: null });
  lot.qty -= qty;
  if (lot.qty <= 0) list.splice(lotIndex, 1);
  if (!list.length) delete S.warehouse[portId];
  return ok(`${W.good[lot.good].name} ${qty}개를 ${ship.name}에 실었어요.`);
}

/** 출항 가능 여부 */
export function departCheck(W, S, ship, toId, now) {
  if (!ship || ship.status !== 'docked') return '항구에 정박한 배만 출항할 수 있어요.';
  if (toId === ship.port) return '지금 있는 항구예요.';
  if (!isPortUnlocked(W, S, toId)) return `명성 ${fmtNum(W.R.portUnlock[toId])}이 되면 갈 수 있어요.`;
  if (isPlagued(S, toId, now)) return '역병으로 봉쇄된 항구예요.';
  if (ship.durability <= 0) return '내구도가 0이라 출항할 수 없어요. 먼저 수리하세요.';
  if (ship.cargo.some((l) => l.arrived)) return '도착한 화물이 남아 있어요. 팔거나 창고에 내려야 출항할 수 있어요.';
  return null;
}

export function depart(W, S, { shipUid, toId }, now) {
  const ship = findShip(S, shipUid);
  const why = departCheck(W, S, ship, toId, now);
  if (why) return fail(why);
  restMorale(W, ship, now);
  const R = W.R;
  const from = ship.port;
  const moraleAfter = Math.max(0, ship.morale - R.morale.perVoyage);
  ensureItemState(S);
  const B = S.buffs;
  const baseMs = nextVoyageMs(W, S, ship, toId);
  const pChance = pirateChance(W, S, from, toId, now);
  const roll = (lo, hi) => Math.round(baseMs * (lo + rand(S) * (hi - lo)));
  const pirate = rand(S) < pChance && !B.pirate_immunity;
  const storm = rand(S) < R.storm.chance && !B.storm_immunity;
  const NEXT_VOYAGE = ['voyage_time_mult', 'pirate_immunity', 'storm_immunity'];
  const used = NEXT_VOYAGE.filter((k) => B[k]).map((k) => W.item[B[k].itemId]?.name || k);
  for (const k of NEXT_VOYAGE) delete B[k];
  const mutiny = moraleAfter <= 0;
  const v = {
    id: S.voyageSeq++, from, to: toId, departAt: now, baseMs,
    pirateAt: pirate ? roll(0.15, 0.85) : null, pirateDone: false,
    stormAt: storm ? roll(0.15, 0.85) : null, stormDone: false,
    mutinyAt: mutiny ? Math.round(baseMs * 0.5) : null, mutinyDone: false,
    pauseTotal: 0, pausedAt: null, returning: false,
  };
  if (mutiny) {
    if (v.pirateAt != null && v.pirateAt > v.mutinyAt) v.pirateAt = null;
    if (v.stormAt != null && v.stormAt > v.mutinyAt) v.stormAt = null;
  }
  ship.voyage = v;
  ship.status = 'sailing';
  questBump(W, S, now, 'ships_sailing', 0, null, S.ships.filter((x) => x.voyage).length);
  ship.morale = moraleAfter;
  ship.durability = Math.max(0, ship.durability - R.wear.perVoyage);
  for (const l of ship.cargo) { l.arrived = false; l.since = null; }
  if (from === 'lisbon' && toId === 'london' && ship.cargo.some((l) => l.good === 'wine')) tutorialCheck(W, S, 'depart-london');
  const usedText = used.length ? ` ${used.join('·')} 적용.` : '';
  addLog(S, now, 'depart', `${ship.name}이(가) ${W.port[from].name}에서 ${W.port[toId].name}로 출항했어요 (${fmtDuration(baseMs)}).${usedText}`, { ship: ship.uid });
  return ok(`${W.port[toId].name}로 출항! 도착까지 ${fmtDuration(baseMs)}.${usedText}`, { voyage: v });
}

/** 해적 : 'ransom' 몸값 / 'fight' 전투 */
export function resolvePirate(W, S, { shipUid, choice }, now) {
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'pirate') return fail('해적과 마주친 배가 아니에요.');
  const v = ship.voyage;
  const R = W.R;
  let text;
  let won = null;
  if (choice === 'ransom') {
    const lost = shrinkCargo(ship.cargo, 1 - R.pirate.ransomLoss);
    text = `${ship.name}이(가) 해적에게 몸값을 냈어요 (화물 ${lost}개).`;
  } else {
    won = rand(S) < battleWinChance(W, ship);
    if (won) text = `${ship.name}이(가) 해적을 물리쳤어요!`;
    else {
      const lost = shrinkCargo(ship.cargo, 1 - R.pirate.loseCargo);
      ship.durability = Math.max(0, ship.durability - R.pirate.loseDurability);
      text = `${ship.name}이(가) 해적에게 졌어요. 화물 ${lost}개를 빼앗기고 내구 -${R.pirate.loseDurability}.`;
    }
  }
  v.pauseTotal += Math.max(0, now - v.pausedAt);
  v.pausedAt = null;
  v.pirateDone = true;
  if (won) v.pirateWon = true;
  ship.status = 'sailing';
  addLog(S, now, choice === 'ransom' ? 'ransom' : won ? 'win' : 'lose', text, { ship: ship.uid });
  return ok(text, { won });
}

export function repairCost(W, ship) {
  return (shipType(W, ship).durability - ship.durability) * W.R.wear.repairCost;
}
export function repair(W, S, { shipUid }, now) {
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'docked') return fail('항구에 정박한 배만 수리할 수 있어요.');
  const need = shipType(W, ship).durability - ship.durability;
  if (need <= 0) return fail('수리할 곳이 없어요.');
  const points = Math.min(need, Math.floor(S.gold / W.R.wear.repairCost));
  if (points <= 0) return fail('수리할 금화가 없어요.');
  const cost = points * W.R.wear.repairCost;
  S.gold -= cost;
  ship.durability += points;
  addLog(S, now, 'repair', `${ship.name} 수리 +${points} (${fmtNum(cost)}금화).`, { ship: ship.uid });
  return ok(`${ship.name}을(를) ${points}만큼 수리했어요 (${fmtNum(cost)}금화).`);
}

/** 급여·휴식 : 금화로 사기를 바로 채움 */
export function restCost(W, ship) {
  const { max, restUnit, restCost: unitCost } = W.R.morale;
  return Math.ceil((max - ship.morale) / restUnit) * unitCost;
}
export function rest(W, S, { shipUid }, now) {
  const ship = findShip(S, shipUid);
  if (!ship || ship.status !== 'docked') return fail('항구에 정박한 배만 쉴 수 있어요.');
  restMorale(W, ship, now);
  const { max, restUnit, restCost: unitCost } = W.R.morale;
  const units = Math.min(Math.ceil((max - ship.morale) / restUnit), Math.floor(S.gold / unitCost));
  if (ship.morale >= max) return fail('사기가 이미 가득해요.');
  if (units <= 0) return fail('급여를 줄 금화가 없어요.');
  S.gold -= units * unitCost;
  ship.morale = Math.min(max, ship.morale + units * restUnit);
  addLog(S, now, 'rest', `${ship.name} 선원에게 급여를 주고 쉬게 했어요. 사기 ${ship.morale} (${fmtNum(units * unitCost)}금화).`, { ship: ship.uid });
  return ok(`사기가 ${ship.morale}이 됐어요 (${fmtNum(units * unitCost)}금화).`);
}

export function warehouseExpandCost(W, S) {
  return S.warehouseCap >= W.R.warehouse.max ? null : W.R.warehouse.expandCost;
}
export function expandWarehouse(W, S, _, now) {
  const cost = warehouseExpandCost(W, S);
  if (cost == null) return fail(`창고는 ${W.R.warehouse.max}까지 넓힐 수 있어요.`);
  if (S.gold < cost) return fail(`금화가 부족해요 (필요 ${fmtNum(cost)}).`);
  S.gold -= cost;
  S.warehouseCap += W.R.warehouse.expandStep;
  addLog(S, now, 'build', `창고를 넓혔어요 (${S.warehouseCap}칸).`);
  return ok(`창고가 ${S.warehouseCap}칸이 됐어요.`);
}

export function fleetExpandCost(W, S) {
  if (S.fleetSlots >= W.R.fleet.max) return null;
  return W.R.fleet.slotCosts[S.fleetSlots - 1] ?? null;
}
export function expandFleet(W, S, _, now) {
  const cost = fleetExpandCost(W, S);
  if (cost == null) return fail(`함대는 ${W.R.fleet.max}척까지예요.`);
  if (S.gold < cost) return fail(`금화가 부족해요 (필요 ${fmtNum(cost)}).`);
  S.gold -= cost;
  S.fleetSlots += 1;
  addLog(S, now, 'build', `조선소를 넓혀 ${S.fleetSlots}척까지 거느릴 수 있어요.`);
  return ok(`이제 배를 ${S.fleetSlots}척까지 가질 수 있어요.`);
}

export function buyShip(W, S, { typeId, portId }, now) {
  const type = W.ship[typeId];
  if (!isShipUnlocked(W, S, typeId)) return fail(`명성 ${fmtNum(W.R.shipUnlock[typeId])}이 되면 살 수 있어요.`);
  if (S.ships.length >= S.fleetSlots) return fail('함대 자리가 없어요. 조선소를 먼저 넓히세요.');
  if (S.gold < type.price) return fail(`금화가 부족해요 (필요 ${fmtNum(type.price)}).`);
  if (isPlagued(S, portId, now)) return fail('역병으로 봉쇄된 항구예요.');
  S.gold -= type.price;
  const ship = addShip(W, S, typeId, portId, now);
  addLog(S, now, 'build', `${W.port[portId].name}에서 ${ship.name}을(를) 들였어요.`, { ship: ship.uid });
  return ok(`${ship.name}이(가) ${W.port[portId].name}에 들어왔어요.`, { ship });
}

export function hireCaptain(W, S, { captainId }, now) {
  const c = W.captain[captainId];
  if (!c) return fail('선장을 찾을 수 없어요.');
  if (S.captains.includes(captainId)) return fail('이미 고용한 선장이에요.');
  if (S.gold < c.hire_cost) return fail(`금화가 부족해요 (필요 ${fmtNum(c.hire_cost)}).`);
  S.gold -= c.hire_cost;
  S.captains.push(captainId);
  const idle = S.ships.find((s) => !s.captainId && s.status === 'docked');
  if (idle) idle.captainId = captainId;
  addLog(S, now, 'hire', `선장 ${c.name}(${c.skill})을(를) 고용했어요.${idle ? ` ${idle.name}을(를) 맡겼어요.` : ''}`);
  return ok(`${c.name} 선장을 고용했어요.`);
}

export function assignCaptain(W, S, { captainId, shipUid }, now) {
  if (!S.captains.includes(captainId)) return fail('고용한 선장만 배를 맡을 수 있어요.');
  const ship = shipUid == null ? null : findShip(S, shipUid);
  if (shipUid != null && (!ship || ship.status !== 'docked')) return fail('항구에 정박한 배만 선장을 바꿀 수 있어요.');
  const current = S.ships.find((s) => s.captainId === captainId);
  if (current && current.status !== 'docked') return fail(`${current.name}이(가) 항해 중이라 선장을 데려올 수 없어요.`);
  if (current) current.captainId = null;
  if (ship) ship.captainId = captainId;
  const name = W.captain[captainId].name;
  addLog(S, now, 'hire', ship ? `${name} 선장이 ${ship.name}을(를) 맡았어요.` : `${name} 선장이 쉬고 있어요.`);
  return ok(ship ? `${name} 선장이 ${ship.name}을(를) 맡았어요.` : `${name} 선장을 배에서 내렸어요.`);
}

/* ---------- 표시 도우미 ---------- */
export function fmtDuration(ms) {
  const m = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h && mm) return `${h}시간 ${mm}분`;
  if (h) return `${h}시간`;
  return `${mm}분`;
}
export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** 오프라인 복귀 요약 */
export function summarize(W, S, since, now) {
  const logs = S.log.filter((l) => l.t > since && l.t <= now && !['depart', 'start', 'repair', 'rest', 'build', 'hire'].includes(l.kind));
  const count = (k) => logs.filter((l) => l.kind === k).length;
  const lines = [];
  const arrived = count('arrive');
  if (arrived) lines.push(`${arrived}척이 항구에 도착했어요.`);
  const pirates = S.ships.filter((s) => s.status === 'pirate');
  if (count('pirate')) lines.push(`해적을 ${count('pirate')}번 만났어요.${pirates.length ? ` ${pirates.length}척이 바다에서 결정을 기다려요.` : ''}`);
  if (count('storm')) lines.push(`폭풍을 ${count('storm')}번 만났어요.`);
  if (count('mutiny')) lines.push(`반란이 ${count('mutiny')}번 일어났어요.`);
  if (count('event')) lines.push(`새 소식이 ${count('event')}건 있어요.`);
  const mkt = marketPeriod(W, S, now) - marketPeriod(W, S, since);
  if (mkt > 0) lines.push(`시세가 ${mkt}번 바뀌었어요.`);
  let decayed = 0;
  const allLots = [...S.ships.flatMap((s) => s.cargo), ...Object.values(S.warehouse).flat()];
  for (const l of allLots) if (decaySteps(W, l, now, S) > decaySteps(W, l, since, S)) decayed++;
  if (decayed) lines.push(`대기 화물 ${decayed}묶음의 가치가 떨어졌어요.`);
  const idle = S.ships.filter((s) => s.status === 'docked');
  const idleWithCargo = idle.filter((s) => s.cargo.some((l) => l.arrived));
  if (idleWithCargo.length) lines.push(`${idleWithCargo.length}척이 화물을 실은 채 항구에 묶여 있어요.`);
  else if (idle.length && arrived) lines.push(`${idle.length}척이 다음 지시를 기다려요.`);
  return { elapsed: now - since, lines, logs };
}

/* ---------- 아이템 상점 (items · items_rule) ---------- */
/** 예전 저장에 보관함·효과 칸 만들기 */
export function ensureItemState(S) {
  S.inventory ||= {};
  S.buffs ||= {};
  S.tarp ||= [];
}
/** payment가 gold인 아이템만 지금 금화로 산다 (iap 등은 나중에 결제 연동) */
export const isGoldItem = (item) => (item.payment || 'gold') === 'gold';
export const itemCount = (S, itemId) => S.inventory?.[itemId] || 0;

export function buyItem(W, S, { itemId }, now) {
  ensureItemState(S);
  const item = W.item[itemId];
  if (!item) return fail('없는 아이템이에요.');
  if (!isGoldItem(item)) return fail('유료 아이템은 아직 살 수 없어요.');
  if (S.gold < item.price_gold) return fail('금화가 부족합니다');
  S.gold -= item.price_gold;
  S.inventory[itemId] = itemCount(S, itemId) + 1;
  addLog(S, now, 'shop', `${item.name}을(를) ${fmtNum(item.price_gold)}금화에 샀어요.`);
  return ok(`${item.name} 1개를 샀어요 (${fmtNum(item.price_gold)}금화). 보관함 ${S.inventory[itemId]}개.`);
}

/** 방수 천막이 끝나는 시각 (쓰는 중이 아니면 0) */
export function tarpUntil(S, t) {
  const last = (S.tarp || []).at(-1);
  return last && last[1] > t ? last[1] : 0;
}

/** 사용 중인 효과 목록 (항구·항해 상세 표시용) */
export function activeBuffs(W, S, t) {
  const out = [];
  for (const [type, b] of Object.entries(S.buffs || {})) {
    const item = W.item[b.itemId];
    if (item) out.push({ type, item, text: `${item.name} 사용 중 — ${item.desc}` });
  }
  const until = tarpUntil(S, t);
  if (until) {
    const item = W.items.find((i) => i.effect.type === 'cargo_decay_immunity_hours');
    out.push({ type: 'cargo_decay_immunity_hours', item, until, text: `${item?.name || '방수 천막'} 사용 중 — 남은 ${fmtDuration(until - t)}` });
  }
  return out;
}

/** 아이템 사용 : 성공해야 1개 줄어든다. 같은 종류 효과는 새것이 대체한다 */
export function useItem(W, S, { itemId, shipUid }, now) {
  ensureItemState(S);
  const item = W.item[itemId];
  if (!item) return fail('없는 아이템이에요.');
  if (itemCount(S, itemId) <= 0) return fail('보관함에 없어요.');
  const e = item.effect;
  let msg;
  switch (e.type) {
    case 'voyage_time_mult':
    case 'pirate_immunity':
    case 'storm_immunity':
    case 'sale_price_mult':
      S.buffs[e.type] = { itemId, value: e.value ?? null, at: now };
      msg = `${item.name} 사용 — ${item.desc}.`;
      break;
    case 'cargo_decay_immunity_hours': {
      // 쓰는 시점부터 24시간. 이미 쓰는 중이면 지금 끊고 새로 시작 (겹쳐 늘어나지 않음)
      const last = S.tarp.at(-1);
      if (last && last[1] > now) last[1] = now;
      S.tarp.push([now, now + e.value * HOUR]);
      if (S.tarp.length > 40) S.tarp.splice(0, S.tarp.length - 40);
      msg = `${item.name} 사용 — ${e.value}시간 동안 대기 화물 가치가 떨어지지 않아요.`;
      break;
    }
    case 'durability': {
      const ship = findShip(S, shipUid);
      if (!ship) return fail('배를 골라 주세요.');
      const max = shipType(W, ship).durability;
      if (ship.durability >= max) return fail(`${ship.name}의 내구도가 이미 가득해요.`);
      const before = ship.durability;
      ship.durability = Math.min(max, ship.durability + e.value);
      msg = `${ship.name} 내구도 ${before} → ${ship.durability}.`;
      break;
    }
    case 'morale': {
      const ship = findShip(S, shipUid);
      if (!ship) return fail('배를 골라 주세요.');
      if (ship.status === 'docked') restMorale(W, ship, now);
      const max = W.R.morale.max;
      if (ship.morale >= max) return fail(`${ship.name}의 사기가 이미 가득해요.`);
      const before = ship.morale;
      ship.morale = Math.min(max, ship.morale + e.value);
      msg = `${ship.name} 사기 ${before} → ${ship.morale}.`;
      break;
    }
    case 'instant_arrival': {
      const ship = findShip(S, shipUid);
      if (!ship || ship.status !== 'sailing') return fail('항해 중인 배가 없습니다');
      // 아직 안 일어난 해적·폭풍·반란은 없애고, 도착 시각을 지금으로 당겨 기존 도착 처리를 그대로 쓴다
      const v = ship.voyage;
      if (!v.stormDone) v.stormAt = null;
      if (!v.pirateDone) v.pirateAt = null;
      if (!v.mutinyDone) v.mutinyAt = null;
      v.baseMs = Math.max(0, now - v.departAt - v.pauseTotal - (v.stormDone ? W.R.storm.extraHours * HOUR : 0));
      const to = W.port[v.to].name;
      advance(W, S, now);
      msg = `${ship.name}이(가) 전속력으로 ${to}에 도착했어요.`;
      break;
    }
    default:
      return fail('쓸 수 없는 아이템이에요.');
  }
  S.inventory[itemId] -= 1;
  addLog(S, now, 'item', msg);
  return ok(msg);
}

/* ---------- 출석 보상 (attendance) · 일일 미션 (daily_quests) ---------- */
/** 기기 로컬 날짜 YYYY-MM-DD */
export function localDate(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** 날짜 문자열 하루 전 */
export function prevDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return localDate(new Date(y, m - 1, d - 1).getTime());
}
/** 보상 지급 : 금화는 금화에, 아이템은 보관함에 */
function grantReward(W, S, r) {
  if (r.type === 'gold') { S.gold += r.amount; return `금화 ${fmtNum(r.amount)}`; }
  ensureItemState(S);
  S.inventory[r.item] = itemCount(S, r.item) + r.amount;
  return `${W.item[r.item]?.name || r.item} ${r.amount}개`;
}
export const rewardText = (W, r) => (r.type === 'gold' ? `${fmtNum(r.amount)}금화` : `${W.item[r.item]?.name || r.item}${r.amount > 1 ? ` ${r.amount}개` : ''}`);

/** 오늘 출석 상태 : claimed(오늘 받음) · day(오늘 받을/받은 일차) · streakBefore(어제까지 이어진 일수) */
export function attendanceState(W, S, t) {
  const A = S.attendance || { last_claim_date: null, streak: 0 };
  const today = localDate(t);
  const cycle = W.data.attendance?.cycle_days || 7;
  if (A.last_claim_date === today) return { today, claimed: true, day: A.streak, cycle };
  // 어제 받았고 7일차가 아니면 이어서, 그 밖(빠짐·7일차 다음 날·처음)은 1일차
  const cont = A.last_claim_date === prevDate(today) && A.streak < cycle;
  return { today, claimed: false, day: cont ? A.streak + 1 : 1, cycle };
}
export function claimAttendance(W, S, _, now) {
  const st = attendanceState(W, S, now);
  if (st.claimed) return fail('오늘 출석 보상은 이미 받았어요.');
  const reward = W.data.attendance.rewards.find((r) => r.day === st.day);
  if (!reward) return fail('출석 보상을 찾을 수 없어요.');
  S.attendance = { last_claim_date: st.today, streak: st.day };
  const got = grantReward(W, S, reward);
  questBump(W, S, now, 'attendance_claim', 1);
  addLog(S, now, 'attend', `출석 ${st.day}일차 보상 : ${got}.`);
  return ok(`출석 ${st.day}일차 보상 ${got}을(를) 받았어요.`, { day: st.day });
}

/** 날짜 해시로 오늘의 미션 3개 (같은 날짜 = 모든 플레이어 같은 3개, 확률형은 하루 최대 1개) */
const CHANCE_TRACKS = ['pirate_win', 'storm_voyage_complete'];
export function questsForDate(W, dateKey) {
  const dq = W.data.daily_quests;
  if (!dq) return [];
  const order = dq.pool.slice().sort((a, b) => hash32('dq', dateKey, a.id) - hash32('dq', dateKey, b.id) || (a.id < b.id ? -1 : 1));
  const out = [];
  for (const q of order) {
    if (out.length >= dq.count_per_day) break;
    if (CHANCE_TRACKS.includes(q.track) && out.some((x) => CHANCE_TRACKS.includes(x.track))) continue;
    out.push(q);
  }
  return out;
}
/** 오늘 날짜의 미션 상태 준비 (날짜가 바뀌면 어제 진행도는 버림) */
export function ensureDaily(W, S, t) {
  const today = localDate(t);
  if (S.daily?.date === today) return S.daily;
  S.daily = { date: today, quests: questsForDate(W, today).map((q) => q.id), progress: {}, ports: [], claimed: [] };
  return S.daily;
}
/** 진행도 집계 : 일어난 시각의 날짜로 센다 (앱을 꺼 둔 사이 어제 일어난 일은 오늘 미션에 안 들어감) */
function questBump(W, S, t, track, amount, portId = null, atLeast = null) {
  if (!W.data.daily_quests) return;
  const key = localDate(t);
  if (!S.daily || S.daily.date < key) ensureDaily(W, S, t);
  if (S.daily.date !== key) return;
  const P = S.daily.progress;
  if (portId) {
    if (!S.daily.ports.includes(portId)) S.daily.ports.push(portId);
    P[track] = S.daily.ports.length;
  } else if (atLeast != null) {
    P[track] = Math.max(P[track] || 0, atLeast);
  } else {
    P[track] = (P[track] || 0) + amount;
  }
}
/** 화면용 : 오늘의 미션 3개와 진행도 */
export function dailyQuests(W, S, t) {
  const D = ensureDaily(W, S, t);
  return D.quests.map((id) => {
    const q = W.data.daily_quests.pool.find((x) => x.id === id);
    const value = Math.min(q.target, D.progress[q.track] || 0);
    return { ...q, value, done: value >= q.target, claimed: D.claimed.includes(id) };
  });
}
export function claimQuest(W, S, { questId }, now) {
  const q = dailyQuests(W, S, now).find((x) => x.id === questId);
  if (!q) return fail('오늘의 미션이 아니에요.');
  if (q.claimed) return fail('이미 받은 보상이에요.');
  if (!q.done) return fail(`아직 목표에 못 미쳤어요 (${fmtNum(q.value)}/${fmtNum(q.target)}).`);
  S.daily.claimed.push(q.id);
  const got = grantReward(W, S, q.reward);
  addLog(S, now, 'quest', `미션 "${q.name}" 보상 : ${got}.`);
  return ok(`"${q.name}" 보상 ${got}을(를) 받았어요.`);
}
/** 임무 탭 알림 : 받을 수 있는 출석·미션 보상이 있는지 */
export function hasClaimable(W, S, t) {
  if (W.data.attendance && !attendanceState(W, S, t).claimed) return true;
  return dailyQuests(W, S, t).some((q) => q.done && !q.claimed);
}
