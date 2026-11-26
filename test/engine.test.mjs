// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as E from '../js/engine.js';

const data = JSON.parse(readFileSync(new URL('../data/game-data.json', import.meta.url), 'utf8'));
const W = E.makeWorld(data);
const H = E.HOUR;
const T0 = Date.UTC(2026, 0, 1, 0, 0, 0);

function fresh(seed = 12345) { return E.newGame(W, T0, seed); }
/** 해적·폭풍이 안 나오는 시드 찾기 */
function calmVoyage(S, shipUid, toId, now) {
  for (let i = 0; i < 500; i++) {
    const copy = structuredClone(S);
    copy.rng = (S.rng + i * 7919) >>> 0;
    const r = E.depart(W, copy, { shipUid, toId }, now);
    if (r.ok && r.voyage.pirateAt == null && r.voyage.stormAt == null) return copy;
  }
  throw new Error('calm voyage not found');
}
function findVoyage(S, shipUid, toId, now, want) {
  for (let i = 0; i < 2000; i++) {
    const copy = structuredClone(S);
    copy.rng = (S.rng + i * 104729) >>> 0;
    const r = E.depart(W, copy, { shipUid, toId }, now);
    if (r.ok && want(r.voyage)) return copy;
  }
  throw new Error('voyage not found');
}

test('데이터 수 : 항구 8 / 물건 12 / 배 4 / 선장 6, JSON과 일치', () => {
  assert.equal(W.ports.length, 8);
  assert.equal(W.goods.length, 12);
  assert.equal(W.ships.length, 4);
  assert.equal(W.captains.length, 6);
  assert.equal(data.version, 8);
  assert.deepEqual(data.ships.map((s) => s.facing), ['left', 'left', 'right', 'left']);
  const images = [...data.ports, ...data.goods, ...data.ships, ...data.captains].map((x) => x.image).concat(data.title_image, data.map_image);
  assert.equal(images.length, 32);
  for (const f of images) assert.ok(existsSync(new URL(`../assets/images/${f}`, import.meta.url)), f);
  assert.deepEqual(W.ports.map((p) => p.name), ['리스본', '세비야', '런던', '암스테르담', '베네치아', '이스탄불', '뭄바이', '마카오']);
  assert.deepEqual(W.R.fleet.slotCosts, [3000, 10000, 25000, 50000]);
  assert.deepEqual(W.R.portUnlock, { lisbon: 0, seville: 0, london: 0, amsterdam: 0, venice: 100, istanbul: 300, mumbai: 800, macau: 1500 });
  assert.deepEqual(W.R.shipUnlock, { small_sail: 0, caravel: 50, galleon: 400, large_galleon: 1000 });
  assert.equal(W.R.decay.step, 0.05);
  assert.equal(W.R.decay.max, 0.5);
  assert.equal(W.R.pirate.ransomLoss, 0.2);
  assert.equal(W.R.pirate.loseCargo, 0.5);
  assert.equal(W.R.pirate.loseDurability, 30);
  assert.equal(W.R.storm.durability, 20);
  assert.equal(W.R.storm.extraHours, 1);
  assert.equal(W.R.morale.restCost, 100);
  assert.equal(W.R.captain.isabella.sellBonus, 0.1);
  assert.equal(W.R.captain.bartolomeu.speedBonus, 0.2);
  assert.equal(W.R.captain.ahmed.buyDiscount, 0.1);
  assert.equal(W.R.captain.catherine.battleBonus, 0.3);
  assert.equal(W.R.captain.zhenghe.discoveryFameMult, 2);
  assert.equal(W.R.captain.zhenghe.stormDamageMult, 0.5);
});

test('시작 상태 : 금화 1000, 리스본, 소형 범선 1척, 선장 마르코, 창고 100', () => {
  const S = fresh();
  assert.equal(S.gold, 1000);
  assert.equal(S.ships.length, 1);
  assert.equal(S.ships[0].typeId, 'small_sail');
  assert.equal(S.ships[0].port, 'lisbon');
  assert.equal(S.ships[0].captainId, 'marco');
  assert.equal(S.warehouseCap, 100);
});

test('항해 시간 규칙 : 리스본→세비야 2h, 런던 4h, 마카오 14h', () => {
  assert.equal(E.voyageHours(W, 'lisbon', 'seville'), 2);
  assert.equal(E.voyageHours(W, 'lisbon', 'london'), 4);
  assert.equal(E.voyageHours(W, 'lisbon', 'macau'), 14);
});

test('항구 배율 : 귀함 = 수요 중 최고가 (런던 향신료 1.8, 와인 1.4)', () => {
  assert.equal(W.portTag.london.spice, 'rare');
  assert.equal(W.portTag.london.wine, 'expensive');
  assert.equal(W.portTag.mumbai.silver, 'rare');
  assert.equal(W.portTag.amsterdam.porcelain, 'rare');
  const S = fresh();
  assert.equal(E.sellPrice(W, S, 'london', 'wine', T0, null), 56);
  assert.equal(E.buyPrice(W, S, 'london', 'wool', T0, null), 18);
  assert.equal(E.sellPrice(W, S, 'lisbon', 'wool', T0, null), 30);
  assert.equal(W.R.morale.max, 100);
});

test('완료 기준 1 : 리스본→런던 와인 1회 항해 (구매 480 → 4시간 → 판매 1,120)', () => {
  let S = fresh();
  const ship = S.ships[0];
  assert.equal(E.buyPrice(W, S, 'lisbon', 'wine', T0, ship), 24);
  const b = E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: ship.uid }, T0);
  assert.ok(b.ok, b.error);
  assert.equal(b.cost, 480);
  assert.equal(S.gold, 520);
  assert.equal(S.tutorial.step, 1);
  S = calmVoyage(S, ship.uid, 'london', T0);
  assert.equal(S.ships[0].status, 'sailing');
  assert.equal(S.tutorial.step, 2);
  assert.equal(E.voyageArrival(W, S.ships[0].voyage) - T0, 4 * H);
  // 4시간 전에는 도착하지 않음
  E.advance(W, S, T0 + 4 * H - 1000);
  assert.equal(S.ships[0].status, 'sailing');
  const hap = E.advance(W, S, T0 + 4 * H);
  assert.equal(S.ships[0].status, 'docked');
  assert.equal(S.ships[0].port, 'london');
  assert.ok(hap.some((h) => h.kind === 'arrive'));
  // 자동 판매 없음
  assert.equal(S.ships[0].cargo[0].qty, 20);
  E.syncTutorial(W, S);
  assert.equal(S.tutorial.step, 3);
  const s = E.sellFromShip(W, S, { shipUid: ship.uid, lotIndex: 0, qty: 20 }, T0 + 4 * H);
  assert.ok(s.ok, s.error);
  assert.equal(s.revenue, 1120);
  assert.equal(S.gold, 520 + 1120);
  assert.equal(S.tutorial.step, 4);
  // 명성 : 항해 완료 10 + 새 항구(런던) 100
  assert.equal(S.fame, 110);
});

test('완료 기준 2 : 앱을 끈 동안의 경과 시간으로 항해가 진행되고 요약이 나온다', () => {
  let S = fresh(777);
  const ship = S.ships[0];
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: ship.uid }, T0);
  S = calmVoyage(S, ship.uid, 'london', T0);
  S.lastSeen = T0;
  // 저장 → 8시간 뒤 다시 열기
  const saved = JSON.parse(JSON.stringify(S));
  const now = T0 + 8 * H;
  E.advance(W, saved, now);
  assert.equal(saved.ships[0].status, 'docked');
  const sum = E.summarize(W, saved, saved.lastSeen, now);
  assert.ok(sum.lines.some((l) => l.includes('1척이 항구에 도착')), sum.lines.join('|'));
  assert.ok(sum.lines.some((l) => l.includes('시세가 1번 바뀌었어요')), sum.lines.join('|'));
  assert.equal(sum.elapsed, 8 * H);
  // 진행 중 확인 : 2시간 경과 시 진행률 50%
  const mid = JSON.parse(JSON.stringify(S));
  E.advance(W, mid, T0 + 2 * H);
  assert.equal(Math.round(E.voyageProgress(W, mid.ships[0], T0 + 2 * H) * 100), 50);
});

test('완료 기준 3 : 창고가 가득 차면 배에서 화물을 못 내리고 출항도 못 한다', () => {
  let S = fresh();
  S.gold = 100000;
  S.warehouseCap = 10;
  const ship = S.ships[0];
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: ship.uid }, T0);
  S = calmVoyage(S, ship.uid, 'london', T0);
  E.advance(W, S, T0 + 5 * H);
  const r1 = E.unload(W, S, { shipUid: ship.uid, lotIndex: 0, qty: 20 }, T0 + 5 * H);
  assert.ok(r1.ok);
  assert.equal(E.warehouseUsed(S), 10);
  assert.equal(S.ships[0].cargo[0].qty, 10);
  const r2 = E.unload(W, S, { shipUid: ship.uid, lotIndex: 0, qty: 10 }, T0 + 5 * H);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /창고가 가득/);
  const d = E.depart(W, S, { shipUid: ship.uid, toId: 'lisbon' }, T0 + 5 * H);
  assert.equal(d.ok, false);
  assert.match(d.error, /도착한 화물/);
  // 창고 확장 후 내릴 수 있음
  assert.ok(E.expandWarehouse(W, S, null, T0 + 5 * H).ok);
  assert.ok(E.unload(W, S, { shipUid: ship.uid, lotIndex: 0, qty: 10 }, T0 + 5 * H).ok);
  assert.ok(E.depart(W, S, { shipUid: ship.uid, toId: 'lisbon' }, T0 + 5 * H).ok);
});

test('완료 기준 4 : 12시간 대기하면 가치 -5%, 최대 -50%', () => {
  let S = fresh();
  const ship = S.ships[0];
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: ship.uid }, T0);
  S = calmVoyage(S, ship.uid, 'london', T0);
  E.advance(W, S, T0 + 4 * H);
  const lot = S.ships[0].cargo[0];
  assert.equal(E.decayLoss(W, lot, T0 + 4 * H + 12 * H - 1), 0);
  assert.equal(E.decayLoss(W, lot, T0 + 4 * H + 12 * H), 0.05);
  assert.equal(E.decayLoss(W, lot, T0 + 4 * H + 24 * H), 0.1);
  assert.equal(E.decayLoss(W, lot, T0 + 4 * H + 1000 * H), 0.5);
  // 판매 금액에 반영 (12시간 뒤 같은 기준가로 비교)
  const t = T0 + 16 * H;
  const unit = E.sellPrice(W, S, 'london', 'wine', t, S.ships[0]);
  const r = E.sellFromShip(W, S, { shipUid: ship.uid, lotIndex: 0, qty: 20 }, t);
  assert.equal(r.revenue, Math.round(unit * 0.95 * 20));
  // 창고로 옮겨도 대기 시작 시각은 유지
  let S2 = fresh();
  E.buy(W, S2, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: 1 }, T0);
  S2 = calmVoyage(S2, 1, 'london', T0);
  E.advance(W, S2, T0 + 4 * H);
  E.unload(W, S2, { shipUid: 1, lotIndex: 0, qty: 20 }, T0 + 10 * H);
  assert.equal(E.decayLoss(W, S2.warehouse.london[0], T0 + 16 * H), 0.05);
});

test('완료 기준 5 : 해적 조우 → 항해 멈춤 → 몸값(화물 -20%) / 전투', () => {
  let S = fresh();
  S.gold = 5000;
  const ship = S.ships[0];
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: ship.uid }, T0);
  S = findVoyage(S, ship.uid, 'london', T0, (v) => v.pirateAt != null && v.stormAt == null);
  const pAt = T0 + S.ships[0].voyage.pirateAt;
  const hap = E.advance(W, S, T0 + 10 * H);
  assert.ok(hap.some((h) => h.kind === 'pirate'));
  assert.equal(S.ships[0].status, 'pirate');
  // 결정 전에는 진행 안 됨
  E.advance(W, S, T0 + 20 * H);
  assert.equal(S.ships[0].status, 'pirate');
  const ransomState = structuredClone(S);
  const r = E.resolvePirate(W, ransomState, { shipUid: ship.uid, choice: 'ransom' }, T0 + 20 * H);
  assert.ok(r.ok);
  assert.equal(ransomState.ships[0].cargo[0].qty, 16);
  // 남은 항해 시간만큼 뒤에 도착
  const remain = 4 * H - (pAt - T0);
  E.advance(W, ransomState, T0 + 20 * H + remain - 1000);
  assert.equal(ransomState.ships[0].status, 'sailing');
  E.advance(W, ransomState, T0 + 20 * H + remain);
  assert.equal(ransomState.ships[0].status, 'docked');

  // 전투 : 이기면 손실 없음, 지면 화물 -50% / 내구 -30
  let wins = 0, losses = 0;
  for (let i = 0; i < 60; i++) {
    const f = structuredClone(S);
    f.rng = (f.rng + i * 31337) >>> 0;
    const dur = f.ships[0].durability;
    const res = E.resolvePirate(W, f, { shipUid: ship.uid, choice: 'fight' }, T0 + 20 * H);
    if (res.won) { wins++; assert.equal(f.ships[0].cargo[0].qty, 20); assert.equal(f.ships[0].durability, dur); }
    else { losses++; assert.equal(f.ships[0].cargo[0].qty, 10); assert.equal(f.ships[0].durability, dur - 30); }
  }
  assert.ok(wins > 0 && losses > 0, `${wins}/${losses}`);
  // 승률 보정 : 캐서린 +30%
  const c = structuredClone(S);
  const base = E.battleWinChance(W, c.ships[0]);
  c.captains.push('catherine');
  c.ships[0].captainId = 'catherine';
  assert.ok(Math.abs(E.battleWinChance(W, c.ships[0]) - base - 0.3) < 1e-9);
});

test('완료 기준 5 : 폭풍 → 내구 -20, 항해 +1시간', () => {
  let S = fresh();
  const ship = S.ships[0];
  S = findVoyage(S, ship.uid, 'london', T0, (v) => v.stormAt != null && v.pirateAt == null);
  const dur0 = S.ships[0].durability; // 출항 마모 -10 반영 후
  const hap = E.advance(W, S, T0 + 4 * H);
  assert.ok(hap.some((h) => h.kind === 'storm'));
  assert.equal(S.ships[0].durability, dur0 - 20);
  assert.equal(S.ships[0].status, 'sailing');
  E.advance(W, S, T0 + 5 * H);
  assert.equal(S.ships[0].status, 'docked');
});

test('발생 확률 : 해적 약 15%, 폭풍 약 10%', () => {
  let p = 0, s = 0;
  const N = 4000;
  const S = fresh(42);
  for (let i = 0; i < N; i++) {
    const c = structuredClone(S);
    c.rng = (i * 2654435761) >>> 0;
    const r = E.depart(W, c, { shipUid: 1, toId: 'london' }, T0);
    if (r.voyage.pirateAt != null) p++;
    if (r.voyage.stormAt != null) s++;
  }
  assert.ok(Math.abs(p / N - 0.15) < 0.025, `pirate ${p / N}`);
  assert.ok(Math.abs(s / N - 0.1) < 0.025, `storm ${s / N}`);
});

test('내구도 : 항해마다 -10, 0이면 출항 불가, 수리비 1당 5금화', () => {
  const S = fresh();
  const ship = S.ships[0];
  ship.durability = 0;
  const d = E.depart(W, S, { shipUid: ship.uid, toId: 'seville' }, T0);
  assert.equal(d.ok, false);
  assert.match(d.error, /내구도가 0/);
  assert.equal(E.repairCost(W, ship), 500);
  assert.ok(E.repair(W, S, { shipUid: ship.uid }, T0).ok);
  assert.equal(S.gold, 500);
  assert.equal(ship.durability, 100);
  const c = calmVoyage(S, ship.uid, 'seville', T0);
  assert.equal(c.ships[0].durability, 90);
});

test('사기 : 항해마다 -15, 30 이하 속도 -30%, 0이면 반란(화물 -30%, 강제 귀항), 휴식 회복', () => {
  let S = fresh();
  const ship = S.ships[0];
  ship.morale = 40; // 출항 후 25 → 느려짐
  let c = calmVoyage(S, ship.uid, 'london', T0);
  assert.equal(c.ships[0].morale, 25);
  assert.equal(c.ships[0].voyage.baseMs, Math.round((4 / 0.7) * H));

  S = fresh();
  S.ships[0].morale = 15; // 출항 후 0 → 반란
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: 1 }, T0);
  c = calmVoyage(S, 1, 'london', T0);
  const hap = E.advance(W, c, T0 + 30 * H);
  assert.ok(hap.some((h) => h.kind === 'mutiny'));
  assert.equal(c.ships[0].port, 'lisbon');
  assert.equal(c.ships[0].status, 'docked');
  assert.equal(c.ships[0].cargo[0].qty, 14);

  // 항구 휴식 : 1시간당 +10 / 급여 10당 100금화
  const r = fresh();
  r.ships[0].morale = 50;
  E.advance(W, r, T0 + 3 * H);
  assert.equal(r.ships[0].morale, 80);
  assert.equal(E.restCost(W, r.ships[0]), 200);
  assert.ok(E.rest(W, r, { shipUid: 1 }, T0 + 3 * H).ok);
  assert.equal(r.ships[0].morale, 100);
  assert.equal(r.gold, 800);
});

test('시세 변동 : 6시간마다 0.8~1.2, 첫 6시간은 1.0', () => {
  const S = fresh(99);
  assert.equal(E.fluctuation(W, S, 'lisbon', 'wine', T0 + 5 * H), 1);
  const seen = new Set();
  for (let p = 1; p < 50; p++) {
    for (const port of W.ports) for (const g of W.goods) {
      const f = E.fluctuation(W, S, port.id, g.id, T0 + p * 6 * H + 1);
      assert.ok(f >= 0.8 && f <= 1.2, String(f));
      seen.add(f);
    }
  }
  assert.ok(seen.size > 20);
  // 같은 6시간 안에서는 같은 값
  assert.equal(E.fluctuation(W, S, 'london', 'wine', T0 + 6 * H), E.fluctuation(W, S, 'london', 'wine', T0 + 12 * H - 1));
});

test('명성 해금 : 항구·배', () => {
  const S = fresh();
  S.gold = 1e6;
  assert.equal(E.isPortUnlocked(W, S, 'venice'), false);
  assert.match(E.depart(W, S, { shipUid: 1, toId: 'venice' }, T0).error, /명성 100/);
  S.fame = 100;
  assert.equal(E.isPortUnlocked(W, S, 'venice'), true);
  // 함대 확장 3,000 → 카라벨(명성 50, 5,000)
  assert.equal(E.buyShip(W, S, { typeId: 'caravel', portId: 'lisbon' }, T0).ok, false);
  assert.equal(E.fleetExpandCost(W, S), 3000);
  assert.ok(E.expandFleet(W, S, null, T0).ok);
  assert.equal(E.fleetExpandCost(W, S), 10000);
  assert.ok(E.buyShip(W, S, { typeId: 'caravel', portId: 'lisbon' }, T0).ok);
  assert.equal(S.gold, 1e6 - 3000 - 5000);
  assert.equal(E.buyShip(W, S, { typeId: 'galleon', portId: 'lisbon' }, T0).ok, false);
});

test('희귀품 판매 명성 +50 (항해로 실어 온 비단·향신료·은)', () => {
  let S = fresh();
  S.gold = 10000;
  E.buy(W, S, { portId: 'lisbon', goodId: 'silver', qty: 5, shipUid: 1 }, T0);
  S = calmVoyage(S, 1, 'seville', T0);
  E.advance(W, S, T0 + 2 * H);
  const f = S.fame;
  const r = E.sellFromShip(W, S, { shipUid: 1, lotIndex: 0, qty: 5 }, T0 + 2 * H);
  assert.match(r.msg, /희귀품/);
  assert.equal(S.fame, f + 50);
});

test('돌발 이벤트 : 6시간마다 생성, 5종 모두 등장, 왕실 특주는 판매가 2배', () => {
  const types = new Set();
  let royalChecked = false;
  for (let seed = 1; seed < 40; seed++) {
    const S = fresh(seed);
    S.fame = 2000;
    E.advance(W, S, T0 + 200 * H);
    for (const e of S.events) types.add(e.type);
    const royal = S.events.find((e) => e.type === 'royal_order');
    if (royal && !royalChecked) {
      const t = royal.startAt + 1;
      const others = E.activeEvents(S, t).filter((e) => e !== royal && e.portId === royal.portId);
      if (!others.length) {
        const base = E.basePrice(W, S, royal.portId, royal.goodId, t);
        assert.equal(E.sellPrice(W, S, royal.portId, royal.goodId, t, null), Math.round(base * 2));
        royalChecked = true;
      }
    }
  }
  assert.deepEqual([...types].sort(), ['festival', 'harvest', 'plague', 'royal_order', 'war']);
  assert.ok(royalChecked);
});

test('역병 : 봉쇄 항구로 출항 불가, 시장 닫힘', () => {
  const S = fresh();
  S.events.push({ id: 'x', type: 'plague', portId: 'london', startAt: T0, endAt: T0 + 12 * H });
  assert.match(E.depart(W, S, { shipUid: 1, toId: 'london' }, T0 + H).error, /역병/);
  S.ships[0].port = 'london';
  assert.match(E.buy(W, S, { portId: 'london', goodId: 'wool', qty: 1, shipUid: 1 }, T0 + H).error, /역병/);
});

test('선장 효과 : 판매 +10%, 구매 -10%, 속도 +20%', () => {
  const S = fresh();
  const ship = S.ships[0];
  const sell0 = E.sellPrice(W, S, 'london', 'wine', T0, ship);
  const buy0 = E.buyPrice(W, S, 'lisbon', 'wine', T0, ship);
  ship.captainId = 'isabella';
  assert.equal(E.sellPrice(W, S, 'london', 'wine', T0, ship), Math.round(sell0 * 1.1));
  ship.captainId = 'ahmed';
  assert.equal(E.buyPrice(W, S, 'lisbon', 'wine', T0, ship), Math.round(buy0 * 0.9));
  ship.captainId = 'bartolomeu';
  assert.equal(E.plannedVoyageMs(W, ship, 'london'), Math.round((4 / 1.2) * H));
});

test('항해 상세 : 진행률 = 경과 / 전체 (0%·50%·100%), 4시간 중 1시간 경과면 남은 3시간', () => {
  const S = calmVoyage(fresh(), 1, 'london', T0);
  const ship = S.ships[0];
  assert.equal(ship.voyage.baseMs, 4 * H);
  assert.equal(E.voyageProgress(W, ship, T0), 0);
  assert.equal(E.voyageProgress(W, ship, T0 + 2 * H), 0.5);
  assert.equal(E.voyageRemaining(W, ship, T0 + H), 3 * H);
  assert.equal(E.fmtClock(E.voyageRemaining(W, ship, T0 + H)), E.fmtClock(3 * H));
  assert.equal(E.voyageProgress(W, ship, T0 + 4 * H), 1);
  // 앱을 껐다 켜면 기존 경과 시간 계산 그대로 : 100%를 넘기면 도착 처리
  E.advance(W, S, T0 + 5 * H);
  assert.equal(ship.status, 'docked');
  assert.equal(ship.port, 'london');
});

test('항해 상세 : 선장 항해술은 전체 항해 시간에 반영된다', () => {
  const S0 = fresh();
  S0.ships[0].captainId = 'bartolomeu';
  const S = calmVoyage(S0, 1, 'london', T0);
  const ship = S.ships[0];
  const total = Math.round((4 / 1.2) * H);
  assert.equal(ship.voyage.baseMs, total);
  assert.equal(E.voyageProgress(W, ship, T0 + total / 2), 0.5);
});

test('노선 그림 : route-{낮은 position}-{높은 position}.webp 28장, 그림은 그대로 두고 방향만 바뀐다', () => {
  assert.equal(E.routeImage(W, 'lisbon', 'london'), 'route-lisbon-london.webp');
  assert.equal(E.routeImage(W, 'london', 'lisbon'), 'route-lisbon-london.webp');
  const names = new Set();
  for (const a of W.ports) for (const b of W.ports) if (a.id !== b.id) names.add(E.routeImage(W, a.id, b.id));
  assert.equal(names.size, 28);
  for (const f of names) assert.ok(existsSync(new URL(`../assets/images/${f}`, import.meta.url)), f);
  // 리스본→런던 : 왼쪽→오른쪽, 런던→리스본 : 오른쪽→왼쪽
  assert.equal(E.routeX(W, 'lisbon', 'london', 0), 0);
  assert.equal(E.routeX(W, 'lisbon', 'london', 0.5), 0.5);
  assert.equal(E.routeX(W, 'lisbon', 'london', 1), 1);
  assert.equal(E.routeX(W, 'london', 'lisbon', 0), 1);
  assert.equal(E.routeX(W, 'london', 'lisbon', 0.5), 0.5);
  assert.equal(E.routeX(W, 'london', 'lisbon', 1), 0);
});

test('뱃머리 : 소형 범선·카라벨·대형 갤리온은 동쪽 항해 때, 갤리온은 서쪽 항해 때 뒤집는다', () => {
  const ship = { typeId: 'small_sail' };
  const flip = (typeId, a, b) => E.shipFlip(W, { ...ship, typeId }, a, b);
  for (const id of ['small_sail', 'caravel', 'large_galleon']) {
    assert.equal(flip(id, 'lisbon', 'london'), true, id + ' 동쪽');
    assert.equal(flip(id, 'london', 'lisbon'), false, id + ' 서쪽');
  }
  assert.equal(flip('galleon', 'lisbon', 'london'), false);
  assert.equal(flip('galleon', 'london', 'lisbon'), true);
});

test('노선 항로 : 28개 노선 모두 꺾은선이 있고 왼쪽 표지 → 오른쪽 표지 순서', async () => {
  const { ROUTE_PATHS } = await import('../js/routes.js');
  const keys = new Set();
  for (const a of W.ports) for (const b of W.ports) if (a.id !== b.id) keys.add(E.routeImage(W, a.id, b.id).replace(/^route-|\.webp$/g, ''));
  assert.deepEqual([...keys].sort(), Object.keys(ROUTE_PATHS).sort());
  for (const [k, pts] of Object.entries(ROUTE_PATHS)) {
    assert.ok(pts.length >= 2, k);
    assert.ok(pts[0][0] < pts.at(-1)[0], k + ' 왼쪽→오른쪽');
    for (const [x, y] of pts) assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, k);
  }
});

/* ---------- 아이템 상점 (v7 items · items_rule) ---------- */
const give = (S, id, n = 1) => { S.inventory[id] = (S.inventory[id] || 0) + n; };

test('상점 : 아이템 8종, 구매 시 금화 차감 + 보관함 1개, 금화 부족이면 구매 안 됨', () => {
  assert.equal(W.items.length, 8);
  assert.deepEqual(W.items.map((i) => [i.id, i.price_gold]), [['sail', 600], ['fullspeed', 1500], ['goldenflag', 500], ['repairkit', 200], ['rum', 150], ['escort', 400], ['stormchart', 300], ['tarp', 250]]);
  for (const i of W.items) assert.ok(existsSync(new URL(`../assets/images/${i.image}`, import.meta.url)), i.image);
  const S = fresh();
  const r = E.buyItem(W, S, { itemId: 'sail' }, T0);
  assert.ok(r.ok);
  assert.equal(S.gold, 400);
  assert.equal(E.itemCount(S, 'sail'), 1);
  const r2 = E.buyItem(W, S, { itemId: 'sail' }, T0);
  assert.equal(r2.ok, false);
  assert.equal(r2.error, '금화가 부족합니다');
  assert.equal(S.gold, 400);
  assert.equal(E.itemCount(S, 'sail'), 1);
});

test('상점 : payment가 gold가 아니면(유료 전환) 금화로 살 수 없다', () => {
  const W2 = E.makeWorld({ ...data, items: data.items.map((i) => (i.id === 'fullspeed' ? { ...i, payment: 'iap' } : i)) });
  const S = E.newGame(W2, T0, 1);
  S.gold = 99999;
  assert.equal(E.buyItem(W2, S, { itemId: 'fullspeed' }, T0).ok, false);
  assert.equal(S.gold, 99999);
});

test('순풍 돛 : 다음 출항 1회 항해 시간 절반 (리스본→런던 4시간 → 2시간), 중복 안 됨', () => {
  const S = fresh();
  give(S, 'sail', 2);
  assert.ok(E.useItem(W, S, { itemId: 'sail' }, T0).ok);
  assert.ok(E.useItem(W, S, { itemId: 'sail' }, T0).ok);
  assert.equal(E.itemCount(S, 'sail'), 0);
  assert.equal(E.nextVoyageMs(W, S, S.ships[0], 'london'), 2 * H);
  const d = E.depart(W, S, { shipUid: 1, toId: 'london' }, T0);
  assert.equal(d.voyage.baseMs, 2 * H);
  assert.equal(S.buffs.voyage_time_mult, undefined);
  // 오프라인 : 단축된 시간으로 도착 판정 (폭풍이 나왔으면 +1시간)
  const extra = d.voyage.stormAt != null ? H : 0;
  if (d.voyage.pirateAt == null) {
    E.advance(W, S, T0 + 2 * H + extra);
    assert.equal(S.ships[0].status, 'docked');
  }
});

test('전속력 명령 : 항해 중인 배가 즉시 도착, 항해 중인 배가 없으면 못 쓴다', () => {
  const S = fresh();
  give(S, 'fullspeed');
  const no = E.useItem(W, S, { itemId: 'fullspeed', shipUid: 1 }, T0);
  assert.equal(no.ok, false);
  assert.equal(no.error, '항해 중인 배가 없습니다');
  assert.equal(E.itemCount(S, 'fullspeed'), 1);
  const S2 = findVoyage(S, 1, 'london', T0, (v) => v.pirateAt != null && v.stormAt != null);
  assert.ok(E.useItem(W, S2, { itemId: 'fullspeed', shipUid: 1 }, T0 + H).ok);
  const ship = S2.ships[0];
  assert.equal(ship.status, 'docked');
  assert.equal(ship.port, 'london');
  assert.ok(ship.cargo.every((l) => l.arrived));
  assert.equal(S2.log.filter((l) => l.kind === 'pirate' || l.kind === 'storm').length, 0);
});

test('황금 깃발 : 다음 판매 1회 수익 1.3배 (이사벨라 1.1과 곱)', () => {
  const S = fresh();
  give(S, 'goldenflag');
  S.ships[0].captainId = 'isabella';
  S.warehouse.lisbon = [{ good: 'wine', qty: 20, cost: 24, since: T0, arrived: true, voyageId: 1 }];
  const unit = E.sellPrice(W, S, 'lisbon', 'wine', T0, null);
  E.useItem(W, S, { itemId: 'goldenflag' }, T0);
  const r = E.sellFromWarehouse(W, S, { portId: 'lisbon', lotIndex: 0, qty: 10 }, T0);
  assert.equal(r.revenue, Math.round(unit * 10 * 1.3));
  const r2 = E.sellFromWarehouse(W, S, { portId: 'lisbon', lotIndex: 0, qty: 10 }, T0);
  assert.equal(r2.revenue, Math.round(unit * 10));
  // 배 판매 + 이사벨라 교섭술 : 1.3 x 1.1
  const S3 = fresh();
  give(S3, 'goldenflag');
  const ship = S3.ships[0];
  ship.captainId = 'isabella';
  ship.port = 'london';
  ship.cargo = [{ good: 'wine', qty: 20, cost: 24, since: T0, arrived: true, voyageId: 1 }];
  const base = E.basePrice(W, S3, 'london', 'wine', T0);
  E.useItem(W, S3, { itemId: 'goldenflag' }, T0);
  const r3 = E.sellFromShip(W, S3, { shipUid: 1, lotIndex: 0, qty: 20 }, T0);
  assert.equal(r3.revenue, Math.round(Math.round(base * 1.1) * 20 * 1.3));
});

test('수리 도구함 +50 (최대 내구도까지), 럼주통 사기 +30 (최대 100까지)', () => {
  const S = fresh();
  give(S, 'repairkit', 3);
  give(S, 'rum', 3);
  const ship = S.ships[0];
  ship.durability = 20;
  E.useItem(W, S, { itemId: 'repairkit', shipUid: 1 }, T0);
  assert.equal(ship.durability, 70);
  E.useItem(W, S, { itemId: 'repairkit', shipUid: 1 }, T0);
  assert.equal(ship.durability, 100);
  assert.equal(E.useItem(W, S, { itemId: 'repairkit', shipUid: 1 }, T0).ok, false);
  assert.equal(E.itemCount(S, 'repairkit'), 1);
  ship.morale = 40; ship.restFrom = T0;
  E.useItem(W, S, { itemId: 'rum', shipUid: 1 }, T0);
  assert.equal(ship.morale, 70);
  E.useItem(W, S, { itemId: 'rum', shipUid: 1 }, T0);
  assert.equal(ship.morale, 100);
});

test('호위 함대 : 해적 없음 (전쟁 2배 항로 포함), 폭풍 예보도 : 폭풍 없음 — 출항 때 소진', () => {
  let pirates = 0, storms = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const S = E.newGame(W, T0, seed);
    give(S, 'escort'); give(S, 'stormchart');
    S.events.push({ id: 'w', type: 'war', portId: 'london', startAt: T0 - 1, endAt: T0 + 12 * H });
    E.useItem(W, S, { itemId: 'escort' }, T0);
    E.useItem(W, S, { itemId: 'stormchart' }, T0);
    const d = E.depart(W, S, { shipUid: 1, toId: 'london' }, T0);
    if (d.voyage.pirateAt != null) pirates++;
    if (d.voyage.stormAt != null) storms++;
    assert.deepEqual(S.buffs, {});
  }
  assert.equal(pirates, 0);
  assert.equal(storms, 0);
});

test('방수 천막 : 24시간 동안 하락 없음, 이미 떨어진 값은 그대로, 끝나면 다시 하락', () => {
  const S = fresh();
  give(S, 'tarp');
  const lot = { good: 'wine', qty: 10, cost: 24, since: T0, arrived: true, voyageId: 1 };
  S.warehouse.lisbon = [lot];
  assert.equal(E.decayLoss(W, lot, T0 + 13 * H, S), 0.05);
  E.useItem(W, S, { itemId: 'tarp' }, T0 + 13 * H);
  assert.equal(E.decayLoss(W, lot, T0 + 13 * H + 23 * H, S), 0.05);
  assert.equal(E.tarpUntil(S, T0 + 20 * H), T0 + 37 * H);
  // 천막 전 13시간 + 끝난 뒤 11시간 = 24시간 → 2단계
  assert.equal(E.decayLoss(W, lot, T0 + 37 * H + 11 * H, S), 0.1);
  assert.equal(E.decayLoss(W, lot, T0 + 37 * H + 10 * H, S), 0.05);
  assert.equal(E.nextDecayAt(W, lot, T0 + 20 * H, S), T0 + 37 * H + 11 * H);
  assert.ok(E.activeBuffs(W, S, T0 + 20 * H).some((b) => b.text.includes('남은 17시간')));
});

/* ---------- 출석 보상 · 일일 미션 (v8 attendance · daily_quests) ---------- */
const dayAt = (d, h = 12) => new Date(2026, 2, d, h).getTime(); // 2026-03-d 로컬 정오

test('출석 보상표 7일 = JSON (500금화·럼주통·1,000금화·순풍 돛·2,000금화·황금 깃발·전속력 명령)', () => {
  assert.deepEqual(data.attendance.rewards.map((r) => E.rewardText(W, r)), ['500금화', '럼주통', '1,000금화', '순풍 돛', '2,000금화', '황금 깃발', '전속력 명령']);
});

test('출석 : 하루 1회, 연속이면 일차 증가, 7일차 다음 날 1일차, 빠지면 1일차', () => {
  const S = fresh();
  const g0 = S.gold;
  assert.equal(E.attendanceState(W, S, dayAt(1)).day, 1);
  assert.ok(E.claimAttendance(W, S, null, dayAt(1)).ok);
  assert.equal(S.gold, g0 + 500);
  const again = E.claimAttendance(W, S, null, dayAt(1, 23));
  assert.equal(again.ok, false);
  assert.equal(S.gold, g0 + 500);
  assert.deepEqual(S.attendance, { last_claim_date: '2026-03-01', streak: 1 });
  for (let d = 2; d <= 7; d++) assert.equal(E.claimAttendance(W, S, null, dayAt(d, 8)).day, d);
  assert.equal(S.gold, g0 + 500 + 1000 + 2000);
  assert.deepEqual([E.itemCount(S, 'rum'), E.itemCount(S, 'sail'), E.itemCount(S, 'goldenflag'), E.itemCount(S, 'fullspeed')], [1, 1, 1, 1]);
  // 7일차 다음 날 → 1일차 500금화
  const g7 = S.gold;
  assert.equal(E.claimAttendance(W, S, null, dayAt(8)).day, 1);
  assert.equal(S.gold, g7 + 500);
  assert.equal(E.claimAttendance(W, S, null, dayAt(9)).day, 2);
  // 하루 건너뜀 (10일 안 받고 11일) → 1일차
  assert.equal(E.attendanceState(W, S, dayAt(11)).day, 1);
  assert.equal(E.claimAttendance(W, S, null, dayAt(11)).day, 1);
  // 자정 경계 : 23:59에 받고 00:01에 다음 일차
  const S2 = fresh();
  E.claimAttendance(W, S2, null, new Date(2026, 2, 20, 23, 59).getTime());
  assert.equal(E.attendanceState(W, S2, new Date(2026, 2, 21, 0, 1).getTime()).day, 2);
});

test('일일 미션 : 날짜마다 3개, 같은 날짜는 항상 같은 3개, 확률형은 하루 최대 1개', () => {
  const pool = data.daily_quests.pool.map((q) => q.id);
  assert.equal(pool.length, 10);
  const seen = new Set();
  let changed = 0;
  let prev = null;
  for (let d = 0; d < 400; d++) {
    const key = E.localDate(new Date(2026, 0, 1 + d, 12).getTime());
    const qs = E.questsForDate(W, key);
    assert.equal(qs.length, 3);
    assert.equal(new Set(qs.map((q) => q.id)).size, 3);
    assert.ok(qs.filter((q) => q.id === 'pirate_win' || q.id === 'storm_clear').length <= 1, key);
    assert.deepEqual(E.questsForDate(W, key).map((q) => q.id), qs.map((q) => q.id));
    qs.forEach((q) => seen.add(q.id));
    const ids = qs.map((q) => q.id).join();
    if (prev && ids !== prev) changed++;
    prev = ids;
  }
  assert.equal(seen.size, 10);
  assert.ok(changed > 300);
  // 저장 상태와 무관 (다른 시드의 게임도 같은 3개)
  const a = E.newGame(W, dayAt(5), 1), b = E.newGame(W, dayAt(5), 999);
  assert.deepEqual(E.dailyQuests(W, a, dayAt(5)).map((q) => q.id), E.dailyQuests(W, b, dayAt(5)).map((q) => q.id));
});

test('일일 미션 진행도 : 항해 완료·판매·구매·항구·동시 항해·출석이 실제 플레이와 일치, 받기 보상, 날짜 바뀌면 초기화', () => {
  const T = dayAt(10, 6);
  const S = E.newGame(W, T, 7);
  S.gold = 99999;
  const P = () => S.daily.progress;
  // 리스본에서 와인 20개 구매 → 런던 항해 3회 (해적·폭풍 없는 시드로)
  E.buy(W, S, { portId: 'lisbon', goodId: 'wine', qty: 20, shipUid: 1 }, T);
  assert.equal(P().goods_bought, 20);
  let t = T;
  let S2 = S;
  for (let i = 0; i < 3; i++) {
    const to = S2.ships[0].port === 'lisbon' ? 'london' : 'lisbon';
    S2.ships[0].cargo.forEach((l) => { l.arrived = false; });
    S2 = calmVoyage(S2, 1, to, t);
    t += S2.ships[0].voyage.baseMs + 60000;
    E.advance(W, S2, t);
    S2.ships[0].morale = 100;
  }
  assert.equal(S2.daily.progress.voyage_complete, 3);
  // 판매 : 개수 · 수익 · 항구
  const g = S2.gold;
  const r = E.sellFromShip(W, S2, { shipUid: 1, lotIndex: 0, qty: 20 }, t);
  assert.equal(S2.daily.progress.goods_sold, 20);
  assert.equal(S2.daily.progress.daily_sale_profit, r.revenue);
  assert.equal(S2.gold - g, r.revenue);
  assert.equal(S2.daily.progress.ports_sold_today, 1);
  // 출석
  E.claimAttendance(W, S2, null, t);
  assert.equal(S2.daily.progress.attendance_claim, 1);
  // 받기 : 오늘 미션 중 달성한 것
  for (const q of E.dailyQuests(W, S2, t)) {
    const before = { gold: S2.gold, inv: { ...S2.inventory } };
    const c = E.claimQuest(W, S2, { questId: q.id }, t);
    assert.equal(c.ok, q.done, q.id);
    if (q.done) {
      if (q.reward.type === 'gold') assert.equal(S2.gold, before.gold + q.reward.amount);
      else assert.equal(E.itemCount(S2, q.reward.item), (before.inv[q.reward.item] || 0) + q.reward.amount);
      assert.equal(E.claimQuest(W, S2, { questId: q.id }, t).ok, false);
    }
  }
  // 다음 날 : 진행도 초기화, 3개 교체
  const next = new Date(t); next.setDate(next.getDate() + 1); next.setHours(9);
  E.advance(W, S2, next.getTime());
  assert.equal(S2.daily.date, E.localDate(next.getTime()));
  assert.deepEqual(S2.daily.progress, {});
  assert.deepEqual(S2.daily.claimed, []);
});

test('일일 미션 : 배 2척 동시 항해, 해적 전투 승리·폭풍 항해는 도착 때 집계', () => {
  const T = dayAt(12, 6);
  let S = E.newGame(W, T, 3);
  S.gold = 99999; S.fame = 100;
  S.fleetSlots = 2;
  E.buyShip(W, S, { typeId: 'small_sail', portId: 'lisbon' }, T);
  S = calmVoyage(S, 1, 'seville', T);
  S = calmVoyage(S, 2, 'seville', T);
  assert.equal(S.daily.progress.ships_sailing, 2);
  // 폭풍 항해
  let S3 = findVoyage(E.newGame(W, T, 5), 1, 'london', T, (v) => v.stormAt != null && v.pirateAt == null);
  E.advance(W, S3, T + 2 * H);
  assert.equal(S3.daily.progress.storm_voyage_complete || 0, 0);
  E.advance(W, S3, T + 6 * H);
  assert.equal(S3.daily.progress.storm_voyage_complete, 1);
  // 해적 전투 승리 → 도착 때 1
  for (let seed = 1; seed < 200; seed++) {
    const S4 = findVoyage(E.newGame(W, T, seed), 1, 'london', T, (v) => v.pirateAt != null && v.stormAt == null);
    E.advance(W, S4, T + 4 * H);
    const r = E.resolvePirate(W, S4, { shipUid: 1, choice: 'fight' }, T + 4 * H);
    if (!r.won) continue;
    assert.equal(S4.daily.progress.pirate_win || 0, 0);
    E.advance(W, S4, T + 9 * H);
    assert.equal(S4.daily.progress.pirate_win, 1);
    return;
  }
  assert.fail('승리 시드 없음');
});
