# Weather

**[Live demo](https://surya0901.github.io/weather/)**

Search for a city and get current conditions and a seven day forecast. Plain JavaScript on the free [Open-Meteo](https://open-meteo.com/) API, which needs no key or account.

![Day and night views of the forecast](docs/day-night.png)

*Screenshots use sample data. The page turns dark when it is night at the place you searched for.*

```
npm start        # python3 -m http.server 8080
npm test
```

The [Codédex weather tutorial](https://www.codedex.io/projects/view-weather-with-html-css-js) fetches once and prints the result. A page that talks to a network has more to deal with than that, and most of this code is about those cases.

## What happens when things go wrong, or just out of order

**Replies arriving out of order.** Type "new york" and a naive page sends eight requests. If the one for "new y" comes back last, its results replace the right ones. Two guards in [`src/app.js`](src/app.js): the search waits 250 ms for typing to pause, and starting a request cancels the previous one with an `AbortController`. In the browser test, six keystrokes produce one request.

**A slow or dead server.** `getJson` in [`src/weather.js`](src/weather.js) adds an eight second timeout and combines it with the caller's cancel signal using `AbortSignal.any`. A request the user cancelled is silently dropped. A timeout, a network failure, a 500 and unreadable JSON each become a different plain sentence on screen.

**A response that is not what was expected.** `parseForecast` checks every field it is about to use and throws "the weather service response is missing wind speed" if one is absent. Without that, a changed API shows up as `cannot read properties of undefined` deep inside the rendering code. Seven malformed bodies are tested.

**Unknown weather codes.** The API reports conditions as numeric WMO codes. A code not in the table renders as "Unknown conditions" with a neutral icon.

## Smaller decisions

- **Units convert on the client.** Data is always fetched in Celsius and km/h, so the °C/°F toggle is instant and makes no request.
- **A ten minute cache** keyed by rounded coordinates means going back to a city does not refetch. The clock is injected so the expiry test does not have to wait.
- **Dates are parsed by hand.** `new Date('2026-12-21')` is midnight UTC, which is still the 20th anywhere in the Americas, so every weekday label would be a day early. `weekday()` builds the date from its parts in local time.
- **The temperature bars share one scale.** Each day's low to high is drawn against the coldest and warmest values of the whole week, so a warm day visibly sits further right.
- **No negative zero.** `Math.round(-0.4)` is `-0`, which prints as "-0°".
- **Place names from the API are inserted as text**, never as HTML, and results are labelled with region and country because many cities share a name.
- **Icons are inline SVG** drawn in the text colour. No icon font, no image requests.

## Testing

`npm test` covers the URL builders, both parsers, unit conversion, the cache and every failure branch of `getJson` using a fake `fetch`. The page itself was exercised in a real browser with the two API endpoints stubbed: search, keyboard selection, unit toggle, reload, and a 503 from the forecast endpoint.

## Limits

No geolocation button and no hourly view. The API layer was written against Open-Meteo's documented response format and tested with stubbed responses of that shape. If the live service differs, the validating parser will say which field is the problem.
