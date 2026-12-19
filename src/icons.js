// Six small line icons, drawn by hand as SVG paths so there is no icon font
// or image request. `stroke="currentColor"` makes them follow the text colour.

const wrap = (inner) =>
  `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

const cloud = (y = 0) => `<path d="M14 ${32 + y}h20a8 8 0 0 0 .6-16 11 11 0 0 0-21.2 2.6A7 7 0 0 0 14 ${32 + y}z"/>`;
const sun = `<circle cx="24" cy="24" r="8"/><path d="M24 6v4M24 38v4M6 24h4M38 24h4M11.3 11.3l2.8 2.8M33.9 33.9l2.8 2.8M11.3 36.7l2.8-2.8M33.9 14.1l2.8-2.8"/>`;
const moon = `<path d="M34 28.5A14 14 0 0 1 19.5 14 12 12 0 1 0 34 28.5z"/>`;

const ICONS = {
  clear: (day) => wrap(day ? sun : moon),
  partly: (day) => wrap(`${day ? '<circle cx="17" cy="17" r="6"/><path d="M17 5v3M5 17h3M8.5 8.5l2 2"/>' : '<path d="M22 13a8 8 0 0 1-9 9 8 8 0 1 0 9-9z"/>'}<path d="M20 38h15a6 6 0 0 0 .5-12 8.5 8.5 0 0 0-16.3 2A5.5 5.5 0 0 0 20 38z"/>`),
  cloud: () => wrap(cloud(2)),
  fog: () => wrap(`${cloud(-6)}<path d="M12 33h24M16 39h16"/>`),
  rain: () => wrap(`${cloud(-6)}<path d="M17 32l-2 6M25 32l-2 6M33 32l-2 6"/>`),
  snow: () => wrap(`${cloud(-6)}<path d="M16 34v.1M24 37v.1M32 34v.1M20 40v.1M28 40v.1" stroke-width="3.5"/>`),
  storm: () => wrap(`${cloud(-6)}<path d="M25 30l-5 7h6l-3 6"/>`),
};

export function icon(kind, isDay = true) {
  return (ICONS[kind] ?? ICONS.cloud)(isDay);
}
