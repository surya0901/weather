import {
  TtlCache, describe, forecastUrl, geocodeUrl, getJson, parseForecast, parsePlaces,
  rangeBar, temperature, weekday, wind,
} from './weather.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const input = $('q');
const results = $('results');
const cache = new TtlCache();

const saved = load();
let unit = saved.unit === 'F' ? 'F' : 'C';
let place = saved.place ?? null;
let forecast = null;
let suggestions = [];
let highlighted = -1;

function load() {
  try {
    return JSON.parse(localStorage.getItem('weather:v1')) ?? {};
  } catch {
    return {};
  }
}

function persist() {
  try {
    localStorage.setItem('weather:v1', JSON.stringify({ unit, place }));
  } catch {
    // Not being able to remember the last city is not worth an error message.
  }
}

// ---------- search ----------

// Typing "new york" fires a request per keystroke unless it is debounced,
// and the replies can come back out of order ("new y" after "new york").
// Two guards: wait for a pause in typing, and cancel the previous request
// whenever a new one starts, so a late reply can never overwrite a newer one.
let searchTimer = null;
let searchAbort = null;

input.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchAbort?.abort();
  const query = input.value.trim();
  if (query.length < 2) return showSuggestions([]);
  searchTimer = setTimeout(() => search(query), 250);
});

async function search(query) {
  searchAbort = new AbortController();
  try {
    const key = `geo:${query.toLowerCase()}`;
    const places = cache.get(key) ?? parsePlaces(await getJson(geocodeUrl(query), { signal: searchAbort.signal }));
    cache.set(key, places);
    showSuggestions(places);
    if (places.length === 0) say(`No place found for "${query}".`);
  } catch (error) {
    if (error.name !== 'AbortError') say(error.message);
  }
}

function showSuggestions(places) {
  suggestions = places;
  highlighted = -1;
  results.hidden = places.length === 0;
  results.replaceChildren(
    ...places.map((p, i) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.append(p.name, ' ');
      const detail = document.createElement('small');
      detail.textContent = p.detail; // API text goes in as text, never as HTML
      button.append(detail);
      button.addEventListener('click', () => choose(i));
      li.append(button);
      return li;
    }),
  );
}

input.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') return showSuggestions([]);
  if (!suggestions.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  highlighted = (highlighted + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
  [...results.querySelectorAll('button')].forEach((b, i) => b.setAttribute('aria-selected', String(i === highlighted)));
});

$('search').addEventListener('submit', (event) => {
  event.preventDefault();
  if (suggestions.length) choose(Math.max(0, highlighted));
});

document.addEventListener('click', (event) => {
  if (!$('search').contains(event.target)) showSuggestions([]);
});

function choose(index) {
  place = suggestions[index];
  input.value = '';
  showSuggestions([]);
  persist();
  loadForecast();
}

// ---------- forecast ----------

let forecastAbort = null;

async function loadForecast() {
  if (!place) return;
  forecastAbort?.abort();
  forecastAbort = new AbortController();
  const key = `wx:${place.latitude.toFixed(2)},${place.longitude.toFixed(2)}`;
  const cached = cache.get(key);
  if (!cached) say(`Loading ${place.name}…`);

  try {
    forecast = cached ?? parseForecast(await getJson(forecastUrl(place), { signal: forecastAbort.signal }));
    cache.set(key, forecast);
    say('');
    render();
  } catch (error) {
    if (error.name === 'AbortError') return;
    forecast = null;
    render();
    say(error.message);
  }
}

function say(text) {
  $('message').textContent = text;
  $('message').hidden = !text;
}

function render() {
  const has = Boolean(forecast);
  $('now').hidden = !has;
  $('week').hidden = !has;
  if (!has) return;

  const { current, days } = forecast;
  const now = describe(current.code);
  document.body.dataset.sky = current.isDay ? 'day' : 'night';
  document.title = `${temperature(current.temperature, unit)} ${place.name}`;

  $('place').textContent = [place.name, place.detail].filter(Boolean).join(', ');
  $('temp').textContent = temperature(current.temperature, unit);
  $('icon').innerHTML = icon(now.kind, current.isDay); // our own static SVG, not API data
  $('summary').textContent = now.label;
  $('feels').textContent = temperature(current.feelsLike, unit);
  $('wind').textContent = wind(current.wind, unit);
  $('humidity').textContent = `${Math.round(current.humidity)}%`;

  $('week').replaceChildren(
    ...days.map((day, i) => {
      const li = document.createElement('li');
      const what = describe(day.code);
      const bar = rangeBar(day, days);
      const cells = [
        ['span', 'day', i === 0 ? 'Today' : weekday(day.date)],
        ['span', 'glyph', null],
        ['span', 'low', temperature(day.low, unit)],
        ['span', 'track', null],
        ['span', 'high', temperature(day.high, unit)],
        ['span', 'rain', day.rainChance === null ? '' : `${Math.round(day.rainChance)}%`],
      ].map(([tag, cls, text]) => {
        const node = document.createElement(tag);
        node.className = cls;
        if (text !== null) node.textContent = text;
        return node;
      });
      cells[1].innerHTML = icon(what.kind, true);
      const fill = document.createElement('i');
      fill.style.left = `${bar.left}%`;
      fill.style.width = `${Math.min(bar.width, 100 - bar.left)}%`;
      cells[3].append(fill);
      li.setAttribute('aria-label', `${i === 0 ? 'Today' : weekday(day.date)}: ${what.label}, low ${temperature(day.low, unit)}, high ${temperature(day.high, unit)}`);
      li.append(...cells);
      return li;
    }),
  );
}

// ---------- units ----------

document.querySelectorAll('[data-unit]').forEach((button) => {
  button.addEventListener('click', () => {
    unit = button.dataset.unit;
    syncUnits();
    persist();
    render(); // no refetch: the data is kept in Celsius and converted for display
  });
});

function syncUnits() {
  document.querySelectorAll('[data-unit]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === unit)));
}

syncUnits();
if (place) loadForecast();
