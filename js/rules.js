// 게임 데이터(JSON)의 문장형 규칙을 숫자로 바꾼다.
// 모든 수치는 data/game-data.json에서 읽는다. 문장이 바뀌어 해석하지 못하면 바로 오류를 낸다.

function pick(text, re, name) {
  const m = String(text ?? '').match(re);
  if (!m) throw new Error(`게임 데이터 규칙을 읽지 못했어요: ${name}`);
  return m.slice(1).map((v) => Number(String(v).replace(/,/g, '')));
}
const one = (text, re, name) => pick(text, re, name)[0];
const percent = (text, name) => one(text, /(\d+(?:\.\d+)?)\s*%/, name) / 100;
const fameUnlock = (text) => {
  const m = String(text ?? '').match(/명성\s*([\d,]+)/);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
};

/** 선장 효과 문장 → 숫자 */
function captainEffect(effect) {
  const e = String(effect ?? '');
  const n = (re) => { const m = e.match(re); return m ? Number(m[1]) : 0; };
  return {
    sellBonus: n(/판매가\s*\+(\d+)%/) / 100,
    speedBonus: n(/항해 속도\s*\+(\d+)%/) / 100,
    buyDiscount: n(/구매가\s*-(\d+)%/) / 100,
    battleBonus: n(/승률\s*\+(\d+)%/) / 100,
    discoveryFameMult: n(/명성\s*(\d+)배/) || 1,
    stormDamageMult: /폭풍 피해 절반/.test(e) ? 0.5 : 1,
  };
}

export function parseRules(d) {
  const b = d.balance;
  const [fluctMin, fluctMax] = pick(b.market.fluctuation_range, /(\d+(?:\.\d+)?)\s*~\s*(\d+(?:\.\d+)?)/, '시세 변동 범위');
  const [restUnit, restCost] = pick(b.morale.recover_cost, /사기\s*(\d+)\s*회복당\s*([\d,]+)\s*금화/, '사기 회복 비용');
  const [restHourGain] = pick(b.morale.recover_cost, /1시간 휴식당 사기\s*(\d+)/, '사기 시간 회복');
  const ev = Object.fromEntries(d.events.map((e) => [e.id, e]));

  return {
    portMult: {
      cheap: one(d.price_rule, /특산\(cheap\)\s*(\d+(?:\.\d+)?)/, '특산 배율'),
      normal: one(d.price_rule, /보통\s*(\d+(?:\.\d+)?)/, '보통 배율'),
      expensive: one(d.price_rule, /수요\(expensive\)\s*(\d+(?:\.\d+)?)/, '수요 배율'),
      rare: one(d.price_rule, /귀함[^)]*\)\s*(\d+(?:\.\d+)?)/, '귀함 배율'),
    },
    fluctuation: { hours: b.market.fluctuation_interval_hours, min: fluctMin, max: fluctMax },
    voyage: {
      hoursPerStep: one(d.voyage_time_rule, /x\s*(\d+(?:\.\d+)?)\s*시간/, '항해 시간 배수'),
      minHours: one(d.voyage_time_rule, /최소\s*(\d+(?:\.\d+)?)\s*시간/, '최소 항해 시간'),
    },
    fleet: {
      start: b.fleet.start_ships,
      max: b.fleet.max_ships,
      slotCosts: [...String(b.fleet.unlock_rule).matchAll(/([\d,]+)\s*금화/g)].map((m) => Number(m[1].replace(/,/g, ''))),
    },
    warehouse: {
      start: b.warehouse.start_capacity,
      max: b.warehouse.max_capacity,
      expandStep: 100,
      expandCost: b.warehouse.expand_cost_per_100,
    },
    decay: {
      hours: b.waiting_cargo_decay.interval_hours,
      step: percent(b.waiting_cargo_decay.loss_per_interval, '대기 화물 하락률'),
      max: percent(b.waiting_cargo_decay.max_loss, '대기 화물 최대 하락'),
    },
    wear: { perVoyage: b.ship_wear.durability_loss_per_voyage, repairCost: b.ship_wear.repair_cost_per_point },
    morale: {
      max: b.morale.start ?? 100,
      perVoyage: b.morale.loss_per_voyage,
      lowThreshold: b.morale.low_threshold,
      lowSpeedLoss: one(b.morale.low_effect, /속도\s*-(\d+(?:\.\d+)?)%/, '사기 저하 속도') / 100,
      mutinyCargoLoss: one(b.morale.zero_effect, /화물\s*(\d+(?:\.\d+)?)%/, '반란 화물 손실') / 100,
      restUnit, restCost, restHourGain,
    },
    pirate: {
      chance: b.pirate.chance_per_voyage,
      warMult: b.pirate.war_event_multiplier,
      ransomLoss: one(b.pirate.options, /화물 가치의\s*(\d+)%/, '몸값') / 100,
      baseWin: one(b.pirate.options, /기본 승률\s*(\d+)%/, '기본 승률') / 100,
      loseCargo: one(b.pirate.options, /패배 시 화물\s*(\d+)%/, '패배 화물 손실') / 100,
      loseDurability: one(b.pirate.options, /내구\s*-(\d+)/, '패배 내구 손실'),
      // 내구 보정 : 내구 100%면 +10%, 0%면 -10% (데이터에 수치가 없어 정한 값)
      durabilityWeight: 0.2,
    },
    storm: {
      chance: b.storm.chance_per_voyage,
      durability: one(b.storm.effect, /내구\s*-(\d+)/, '폭풍 내구'),
      extraHours: one(b.storm.effect, /\+(\d+)\s*시간/, '폭풍 지연'),
    },
    fame: {
      voyage: b.fame_rewards.voyage_complete,
      newPort: b.fame_rewards.new_port_discovered,
      rareSold: b.fame_rewards.rare_good_sold,
    },
    events: {
      harvest: { hours: ev.harvest.duration_hours, mult: 1 - percent(ev.harvest.effect, '풍년') },
      war: { hours: ev.war.duration_hours },
      royal_order: { hours: ev.royal_order.duration_hours, mult: one(ev.royal_order.effect, /(\d+)배/, '왕실 특주') },
      plague: { hours: ev.plague.duration_hours },
      festival: { hours: ev.festival.duration_hours, mult: 1 + percent(ev.festival.effect, '축제') },
      // 6시간마다 새 이벤트가 생길 확률 (데이터에 수치가 없어 정한 값)
      chancePerPeriod: 0.4,
    },
    // 희귀품 : 기본가 150 이상 (비단·향신료·은). 데이터에 기준이 없어 정한 값
    rarePrice: 150,
    portUnlock: Object.fromEntries(d.ports.map((p) => [p.id, fameUnlock(p.unlock)])),
    shipUnlock: Object.fromEntries(d.ships.map((s) => [s.id, fameUnlock(s.unlock)])),
    captain: Object.fromEntries(d.captains.map((c) => [c.id, captainEffect(c.effect)])),
  };
}
