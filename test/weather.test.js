import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TtlCache, describe, forecastUrl, geocodeUrl, getJson, parseForecast, parsePlaces,
  rangeBar, temperature, toFahrenheit, weekday, wind,
} from '../src/weather.js';

const sample = () => ({
  current: { temperature_2m: 3.4, apparent_temperature: -0.2, relative_humidity_2m: 71, weather_code: 61, wind_speed_10m: 14.2, is_day: 0 },
  daily: {
    time: ['2026-12-19', '2026-12-20', '2026-12-21'],
    weather_code: [61, 3, 71],
    temperature_2m_max: [5.1, 2.0, -1.5],
    temperature_2m_min: [-0.4, -3.2, -6.0],
    precipitation_probability_max: [80, 10, null],
  },
});

test('urls are encoded and carry the fields the parser needs', () => {
  const geo = new URL(geocodeUrl('  São Paulo & co '));
  assert.equal(geo.searchParams.get('name'), 'São Paulo & co');
  const url = new URL(forecastUrl({ latitude: 40.123456, longitude: -74.5 }));
  assert.equal(url.searchParams.get('latitude'), '40.1235');
  assert.equal(url.searchParams.get('longitude'), '-74.5000');
  assert.equal(url.searchParams.get('timezone'), 'auto');
  for (const field of ['temperature_2m', 'weather_code', 'is_day']) assert.ok(url.searchParams.get('current').includes(field));
});

test('forecast parsing', () => {
  const forecast = parseForecast(sample());
  assert.deepEqual(forecast.current, { temperature: 3.4, feelsLike: -0.2, humidity: 71, wind: 14.2, code: 61, isDay: false });
  assert.equal(forecast.days.length, 3);
  assert.deepEqual(forecast.days[0], { date: '2026-12-19', code: 61, high: 5.1, low: -0.4, rainChance: 80 });
  assert.equal(forecast.days[2].rainChance, null, 'a missing rain chance is allowed');
});

test('malformed responses raise readable errors instead of crashing later', () => {
  const broken = [
    null, {}, { error: true, reason: 'bad latitude' }, { current: {}, daily: { time: [] } },
    (() => { const s = sample(); delete s.current.temperature_2m; return s; })(),
    (() => { const s = sample(); s.daily.temperature_2m_max = [5.1]; return s; })(),
    (() => { const s = sample(); s.current.wind_speed_10m = 'fast'; return s; })(),
  ];
  for (const body of broken) assert.throws(() => parseForecast(body), /weather service/);
});

test('place parsing keeps only usable results and builds a label', () => {
  const places = parsePlaces({ results: [
    { name: 'Springfield', admin1: 'Illinois', country: 'United States', latitude: 39.8, longitude: -89.6 },
    { name: 'Springfield', country: 'Australia', latitude: -27.7, longitude: 152.9 },
    { name: 'Broken', latitude: 'x', longitude: 1 },
  ] });
  assert.deepEqual(places.map((p) => p.detail), ['Illinois, United States', 'Australia']);
  assert.deepEqual(parsePlaces({}), []);
  assert.deepEqual(parsePlaces(null), []);
});

test('weather codes, including unknown ones', () => {
  assert.deepEqual(describe(0), { label: 'Clear sky', kind: 'clear' });
  assert.equal(describe(63).kind, 'rain');
  assert.equal(describe(99).kind, 'storm');
  assert.equal(describe(1234).label, 'Unknown conditions');
});

test('unit conversion and formatting', () => {
  assert.equal(toFahrenheit(100), 212);
  assert.equal(toFahrenheit(-40), -40);
  assert.equal(temperature(21.6, 'C'), '22°');
  assert.equal(temperature(21.6, 'F'), '71°');
  assert.equal(temperature(-0.4, 'C'), '0°', 'no negative zero');
  assert.equal(wind(10, 'C'), '10 km/h');
  assert.equal(wind(10, 'F'), '6 mph');
});

test('weekday does not slip a day in western timezones', () => {
  assert.equal(weekday('2026-12-21'), 'Mon');
  assert.equal(weekday('2026-12-19'), 'Sat');
});

test('range bars share one scale across the week', () => {
  const { days } = parseForecast(sample()); // lows down to -6, highs up to 5.1
  const first = rangeBar(days[0], days);
  const last = rangeBar(days[2], days);
  assert.equal(last.left, 0, 'the coldest day starts at the left edge');
  assert.ok(Math.abs(first.left + first.width - 100) < 1e-9, 'the warmest day ends at the right edge');
  const flat = [{ low: 5, high: 5 }];
  assert.deepEqual(rangeBar(flat[0], flat), { left: 0, width: 4 }, 'no division by zero on a flat range');
});

test('cache returns fresh entries and drops stale ones', () => {
  let t = 0;
  const cache = new TtlCache(1000, () => t);
  cache.set('nyc', 1);
  t = 1000;
  assert.equal(cache.get('nyc'), 1);
  t = 1001;
  assert.equal(cache.get('nyc'), undefined);
  assert.equal(cache.get('never set'), undefined);
});

const respond = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });

test('getJson returns the body on success', async () => {
  assert.deepEqual(await getJson('https://x', { fetchFn: respond({ a: 1 }) }), { a: 1 });
});

test('getJson turns each failure into a message a person can read', async () => {
  await assert.rejects(getJson('https://x', { fetchFn: respond({}, false, 503) }), /error \(503\)/);
  await assert.rejects(getJson('https://x', { fetchFn: async () => { throw new TypeError('fetch failed'); } }), /Check your connection/);
  await assert.rejects(getJson('https://x', { fetchFn: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }) }), /could not be read/);
  const never = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  // AbortSignal.timeout does not keep Node's event loop alive by itself, so
  // hold it open with an ordinary timer while the timeout is pending.
  const keepAlive = setTimeout(() => {}, 5000);
  try {
    await assert.rejects(getJson('https://x', { fetchFn: never, timeoutMs: 20 }), /took too long/);
  } finally {
    clearTimeout(keepAlive);
  }
});

test('a request cancelled by the caller rejects with the abort, not a user-facing error', async () => {
  const controller = new AbortController();
  const never = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  const pending = getJson('https://x', { fetchFn: never, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error.name === 'AbortError');
});
