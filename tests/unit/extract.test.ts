import { describe, expect, it } from 'vitest';
import { displayName, foreignScript, gateRanges, latinPart, inside, levelLabel, newest, notAWayOut, placeCategory, rings, shortName, surveyDay, terminalLabel, terminalShapes } from '../../scripts/extract/build';

describe('extract helpers', () => {
  it('names terminals the way _meta.json does', () => {
    expect(terminalLabel('Changi Airport Terminal 3')).toBe('T3');
    expect(terminalLabel('Changi Airport Terminal 3 Building')).toBe('T3');
    expect(terminalLabel('Terminal 2E')).toBe('T2');
    expect(terminalLabel('Heathrow Terminal 5B')).toBe('T5');
    expect(terminalLabel('Hilton Garden Inn London Heathrow Terminals 2 and 3')).toBeNull();
    expect(terminalLabel('羽田空港第2ターミナル')).toBe('T2');
    expect(terminalLabel('第１旅客ターミナル')).toBe('T1');
    expect(terminalLabel('T3航站楼')).toBe('T3');
    expect(terminalLabel('2号航站楼')).toBe('T2');
    expect(terminalLabel('第一航廈')).toBe('T1');
    expect(terminalLabel('제2여객터미널')).toBe('T2');
    expect(terminalLabel('国際線旅客ターミナル')).toBe('International');
    expect(terminalLabel('Terminal A')).toBe('Terminal A');
    expect(terminalLabel('International Terminal')).toBe('International');
    expect(terminalLabel('T4 Taxi queue line')).toBe('T4');
    expect(terminalLabel('West Satellite Fire Station')).toBeNull();
    expect(terminalLabel(null)).toBeNull();
  });

  it('reads OSM levels and nothing else', () => {
    expect(levelLabel('0')).toBe('L0');
    expect(levelLabel('-1')).toBe('L-1');
    expect(levelLabel('1;2')).toBe('L1');
    expect(levelLabel('Departures')).toBeNull();
    expect(levelLabel(undefined)).toBeNull();
  });

  it('folds gate refs into ranges and splits at gaps', () => {
    expect(gateRanges(['A1', 'A2', 'A21', 'A50', 'Gate B4', 'B10', '12', '14', 'C99X', 'nonsense'])).toEqual(['12-14', 'A1-A21', 'A50-A50', 'B4-B10', 'C99-C99']);
  });

  it('maps Overture place categories, leaving drinks-only places out', () => {
    const p = (primary: string, hierarchy: string[] = []) => ({ id: 'x', name: 'x', basic_category: null, primary_category: primary, hierarchy, confidence: 0.9, website: null, brand: null, sources: [], lat: 0, lon: 0 });
    expect(placeCategory(p('airport_lounge'))).toBe('lounge');
    expect(placeCategory(p('coffee_shop', ['food_and_drink', 'beverage', 'coffee_shop']))).toBe('restaurant');
    expect(placeCategory(p('cocktail_bar', ['food_and_drink', 'bar', 'cocktail_bar']))).toBeNull();
    expect(placeCategory(p('luggage_store', ['shopping', 'luggage_store']))).toBeNull();
    expect(placeCategory(p('currency_exchange'))).toBe('currency_exchange');
  });

  it('finds points inside polygons, holes and all', () => {
    const r = rings('POLYGON ((0 0, 10 0, 10 10, 0 10, 0 0), (4 4, 6 4, 6 6, 4 6, 4 4))');
    expect(inside({ lon: 1, lat: 1 }, r)).toBe(true);
    expect(inside({ lon: 5, lat: 5 }, r)).toBe(false);
    expect(inside({ lon: 11, lat: 5 }, r)).toBe(false);
    expect(inside({ lon: 21, lat: 1 }, rings('MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((20 0, 22 0, 22 2, 20 2, 20 0)))'))).toBe(true);
  });

  it('keeps terminals and concourses, not car parks or roofs named after them', () => {
    const b = (name: string, m2: number, cls: string | null = null) => ({ name, subtype: null, class: cls, m2, wkt: 'POLYGON ((0 0, 1 0, 1 1, 0 0))' });
    const got = terminalShapes([
      b('Terminal 3', 106705), b('Concourse B', 24777), b('Heathrow Terminal 5 short stay car park', 27499, 'parking'),
      b('Terminal 4 Pickup Point', 2753, 'roof'), b('T4 Taxi queue line', 7832), b('Changi Airport Terminal 1 Building', 73),
    ]);
    expect(got.map((t) => [t.name, t.label])).toEqual([['Concourse B', null], ['Terminal 3', 'T3']]);
  });

  it('keeps ways into town and leaves out people movers', () => {
    const out = (name: string | null, t: Record<string, string> = {}) => notAWayOut('metro', name, t);
    // Ways into town
    expect(out('Heathrow Terminal 5', { network: 'London Underground', operator: 'Heathrow Airport Holdings' })).toBeNull();
    expect(out('인천공항1터미널', { network: '공항철도주식회사' })).toBeNull();
    expect(out('羽田空港第3ターミナル', { network: '東京モノレール', station: 'monorail' })).toBeNull();
    expect(out('Schiphol Airport', {})).toBeNull();
    expect(out('Terminal 4', { network: 'AirTrain JFK' })).toBeNull();
    expect(out('Delhi Aerocity', { network: 'Delhi Metro' })).toBeNull();
    expect(out('首都机场3号航站楼', { station: 'subway' })).toBeNull();
    // People movers and staff shuttles
    expect(out('Gates A1-A23', { network: 'Heathrow Airport', station: 'monorail' })).toBe('gate stop');
    expect(out('제1터미널', { network: '인천공항시설관리' })).toBe('run by the airport');
    expect(out('Terminal 1 — Flugsteige B, C', { network: 'Fraport' })).toBe('run by the airport');
    expect(out('Terminal 1', { network: 'ATS', operator: "O'Hare ATS" })).toBe('people mover');
    expect(out('Terminal 2 Gare', { station: 'subway' })).toBe('run by the airport');
    expect(out('S1', { station: 'light_rail' })).toBe('run by the airport');
    expect(out('A8-A21', {})).toBe('gate stop');
    expect(out('T4S', { network: 'Aena' })).toBe('gate stop');
    expect(out('卫星厅', { network: '深圳宝安国际机场旅客捷运系统' })).toBe('people mover');
    expect(out('T1航站楼前', { network: '昆明长水国际机场捷运' })).toBe('people mover');
    expect(out('機場第一航廈', { network: '桃園機場捷運' })).toBeNull();
    expect(notAWayOut('bus', 'B Concourse Shuttle - Employees only', {})).toBe('people mover');
    expect(notAWayOut('bus', 'Heathrow Central bus station', {})).toBeNull();
    expect(notAWayOut('toilet', 'Gates A1-A23', {})).toBeNull();
  });

  it('names places in English and keeps the sign text', () => {
    expect(foreignScript('江北机场')).toBe(true);
    expect(foreignScript('Аэропорт')).toBe(true);
    expect(foreignScript('Aeropuerto T4')).toBe(false);
    expect(foreignScript('Fukuokakūkō (Airport)')).toBe(false);
    // An English name from the map wins, and the local name stays as the sign text.
    expect(displayName('江北机场T2航站楼', ['Jiangbei Airport T2'], ['Station'])).toEqual({ value: 'Jiangbei Airport T2', local: '江北机场T2航站楼' });
    // A local name in Latin letters is readable as it is.
    expect(displayName('Aeropuerto T4', [null], ['Station'])).toEqual({ value: 'Aeropuerto T4' });
    // No English anywhere: say what it is, keep what the sign says.
    expect(displayName('双凤桥交通换乘枢纽', [null, undefined], ['Bus station'])).toEqual({ value: 'Bus station', local: '双凤桥交通换乘枢纽' });
    expect(displayName('星巴克', [null], [null, 'Starbucks', 'Coffee shop'])).toEqual({ value: 'Starbucks', local: '星巴克' });
    // A non-Latin "English" candidate is skipped, not shown.
    expect(displayName('Аэропорт', ['Аэропорт'], ['Bus station'])).toEqual({ value: 'Bus station', local: 'Аэропорт' });
    expect(displayName(null, [null], ['Toilets'])).toEqual({ value: 'Toilets' });
    // A mixed name keeps the part already written in Latin letters.
    expect(latinPart('Hui Lau Shan (许留山)')).toBe('Hui Lau Shan');
    expect(latinPart('KFC 肯德基')).toBe('KFC');
    expect(latinPart('T2MAX 浦东机场休息室 Pudong Airport Lounge')).toBe('T2MAX Pudong Airport Lounge');
    expect(latinPart('Аэропорт Шереметьево. Терминалы B, C')).toBeNull();
    expect(latinPart('深圳机场')).toBeNull();
    expect(latinPart('Rabbit Food แรบบิทฟู้ด')).toBe('Rabbit Food');
    expect(latinPart('인천공항 귀빈실 (Vip Lounge)')).toBe('Vip Lounge');
    expect(latinPart('Silver Kris Lounge/Singapore Airlines @สนามบินสุวรรณภูมิ')).toBe('Silver Kris Lounge/Singapore Airlines');
    expect(latinPart('Café Amazon อาคารผู้โดยสาร')).toBe('Café Amazon');
    expect(latinPart('PRESS BUTTER SAND 羽田空港第2ターミナル店')).toBe('PRESS BUTTER SAND');
    expect(latinPart('羽田空港国内線第２ターミナル Ana Suite Lounge')).toBe('Ana Suite Lounge');
    expect(latinPart('Starbucks - 浦东机场T1国际禁区店')).toBe('Starbucks - T1');
    expect(latinPart('Pepper Lunch ペッパーランチ')).toBe('Pepper Lunch');
    // Too little Latin to be the name.
    expect(latinPart('Jalファーストクラスラウンジ')).toBeNull();
    expect(latinPart('セブン銀行ATM 東京国際空港(羽田) 第2旅客ターミナル')).toBeNull();
    expect(displayName('Lanzhou Beef Noodle (兰州拉面)', [null], ['Chinese restaurant'])).toEqual({ value: 'Lanzhou Beef Noodle', local: 'Lanzhou Beef Noodle (兰州拉面)' });
  });

  it('dates a fact by the newest edit or survey on the map', () => {
    const today = '2026-12-02';
    expect(surveyDay('2025-06-14', today)).toBe('2025-06-14');
    expect(surveyDay(' 2024-03 ', today)).toBe('2024-03-01');
    expect(surveyDay('2027-01-01', today)).toBeNull();
    expect(surveyDay('2025-13-01', today)).toBeNull();
    expect(surveyDay('June 2025', today)).toBeNull();
    expect(surveyDay('1999-01-01', today)).toBeNull();
    expect(surveyDay(undefined, today)).toBeNull();
    expect(newest('2023-04-01', null, '2025-06-14', '2024-01-01')).toBe('2025-06-14');
    expect(newest(null, null)).toBeNull();
  });

  it('shortens airport names', () => {
    expect(shortName('Singapore Changi Airport')).toBe('Singapore Changi');
    expect(shortName('Indira Gandhi International Airport')).toBe('Indira Gandhi');
    expect(shortName('Istanbul Airport')).toBe('Istanbul');
  });
});
