// Everything that can be tested without a browser: URLs, parsing, units,
// weather code lookup, caching. Uses the Open-Meteo API, which needs no key.

const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

export function geocodeUrl(query) {
  const params = new URLSearchParams({ name: query.trim(), count: '6', language: 'en', format: 'json' });
  return `${GEOCODE}?${params}`;
}

export function forecastUrl({ latitude, longitude }) {
  // Always fetched in Celsius and km/h. Unit switching is done on the client,
  // so flipping the toggle is instant and costs no request.
  const params = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '7',
  });
  return `${FORECAST}?${params}`;
}

// The API can change or return an error body with status 200 semantics
// elsewhere in the stack. Each parser checks the shape it needs and throws a
// readable error, so a surprise becomes a message on screen instead of
// "cannot read properties of undefined" somewhere in the rendering code.

export function parsePlaces(json) {
  const results = Array.isArray(json?.results) ? json.results : [];
  return results
    .filter((r) => typeof r?.name === 'string' && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r) => ({
      name: r.name,
      // "Springfield" matches dozens of places. Region and country tell them apart.
      detail: [r.admin1, r.country].filter(Boolean).join(', '),
      latitude: r.latitude,
      longitude: r.longitude,
    }));
}

export function parseForecast(json) {
  const current = json?.current;
  const daily = json?.daily;
  if (!current || !daily || !Array.isArray(daily.time)) throw new Error('The weather service sent an unexpected response.');

  const need = (value, what) => {
    if (!Number.isFinite(value)) throw new Error(`The weather service response is missing ${what}.`);
    return value;
  };

  const days = daily.time.map((date, i) => ({
    date,
    code: need(daily.weather_code?.[i], 'a daily weather code'),
    high: need(daily.temperature_2m_max?.[i], 'a daily high'),
    low: need(daily.temperature_2m_min?.[i], 'a daily low'),
    // Probability is genuinely absent for some regions, so it is optional.
    rainChance: Number.isFinite(daily.precipitation_probability_max?.[i]) ? daily.precipitation_probability_max[i] : null,
  }));
  if (days.length === 0) throw new Error('The weather service returned no forecast days.');

  return {
    current: {
      temperature: need(current.temperature_2m, 'the current temperature'),
      feelsLike: need(current.apparent_temperature, 'the apparent temperature'),
      humidity: need(current.relative_humidity_2m, 'humidity'),
      wind: need(current.wind_speed_10m, 'wind speed'),
      code: need(current.weather_code, 'the current weather code'),
      isDay: current.is_day !== 0,
    },
    days,
  };
}

// WMO weather interpretation codes, grouped. `kind` picks the icon.
const CODES = [
  [[0], 'Clear sky', 'clear'],
  [[1], 'Mostly clear', 'clear'],
  [[2], 'Partly cloudy', 'partly'],
  [[3], 'Overcast', 'cloud'],
  [[45, 48], 'Fog', 'fog'],
  [[51, 53, 55], 'Drizzle', 'rain'],
  [[56, 57], 'Freezing drizzle', 'rain'],
  [[61], 'Light rain', 'rain'],
  [[63], 'Rain', 'rain'],
  [[65], 'Heavy rain', 'rain'],
  [[66, 67], 'Freezing rain', 'rain'],
  [[71], 'Light snow', 'snow'],
  [[73], 'Snow', 'snow'],
  [[75], 'Heavy snow', 'snow'],
  [[77], 'Snow grains', 'snow'],
  [[80, 81], 'Rain showers', 'rain'],
  [[82], 'Violent rain showers', 'rain'],
  [[85, 86], 'Snow showers', 'snow'],
  [[95], 'Thunderstorm', 'storm'],
  [[96, 99], 'Thunderstorm with hail', 'storm'],
];
const BY_CODE = new Map(CODES.flatMap(([codes, label, kind]) => codes.map((code) => [code, { label, kind }])));

export function describe(code) {
  // An unknown code should not break the page. Show something honest instead.
  return BY_CODE.get(code) ?? { label: 'Unknown conditions', kind: 'cloud' };
}

export const toFahrenheit = (celsius) => (celsius * 9) / 5 + 32;
export const toMph = (kmh) => kmh * 0.621371;

export function temperature(celsius, unit) {
  const value = Math.round(unit === 'F' ? toFahrenheit(celsius) : celsius);
  // Math.round(-0.4) is -0, which would print as "-0°".
  return `${value === 0 ? 0 : value}°`;
}

export function wind(kmh, unit) {
  return unit === 'F' ? `${Math.round(toMph(kmh))} mph` : `${Math.round(kmh)} km/h`;
}

// "2026-12-21" -> "Mon". Parsed by hand: new Date('2026-12-21') is midnight
// UTC, which is still the 20th in any timezone west of Greenwich.
export function weekday(isoDate, locale = 'en-US') {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(locale, { weekday: 'short' });
}

// Where one day's low-to-high bar sits within the week's overall range, as
// percentages. Drawing every bar on the same scale is what makes them comparable.
export function rangeBar(day, days) {
  const min = Math.min(...days.map((d) => d.low));
  const max = Math.max(...days.map((d) => d.high));
  const span = max - min || 1;
  return { left: ((day.low - min) / span) * 100, width: Math.max(4, ((day.high - day.low) / span) * 100) };
}

// A small cache so that going back to a city, or toggling between two, does
// not refetch. Entries expire because weather goes stale.
export class TtlCache {
  #entries = new Map();

  constructor(ttlMs = 10 * 60 * 1000, now = Date.now) {
    this.ttlMs = ttlMs;
    this.now = now;
  }

  get(key) {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at > this.ttlMs) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value) {
    this.#entries.set(key, { value, at: this.now() });
  }
}

// Fetch JSON with a timeout and a caller-supplied AbortSignal, and turn every
// kind of failure into an Error with a message a person can read.
export async function getJson(url, { signal, timeoutMs = 8000, fetchFn = fetch } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response;
  try {
    response = await fetchFn(url, { signal: combined });
  } catch (error) {
    if (signal?.aborted) throw error; // cancelled on purpose: let the caller ignore it
    if (timeout.aborted) throw new Error('The weather service took too long to respond.');
    throw new Error('Could not reach the weather service. Check your connection.');
  }
  if (!response.ok) throw new Error(`The weather service returned an error (${response.status}).`);
  try {
    return await response.json();
  } catch {
    throw new Error('The weather service sent a response that could not be read.');
  }
}
