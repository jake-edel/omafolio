// Currency converter: one exchange rate, shown either way round. Pure.
//
// Only the forward pair (`<FROM><TO>=X`, e.g. USDMXN=X) is fetched; the inverse is computed
// from it. Yahoo rounds its quotes, so for a rate well below 1 the opposite pair's own quote
// loses most of its digits (MXNUSD=X comes back as 0.054 where 1 / 18.523 is 0.053987), and
// fetching only one pair also means the two directions can never disagree.

/** @typedef {import("./types.mjs").AssetRef} AssetRef */
/** @typedef {import("./types.mjs").Quote} Quote */
/** @typedef {import("./types.mjs").Series} Series */
/** @typedef {import("./types.mjs").PriceState} PriceState */

/** @typedef {{from: string, to: string}} Pair */

/** The pair the converter shows. @type {Readonly<Pair>} */
export const CONVERTER_PAIR = Object.freeze({ from: "USD", to: "MXN" });
/** The `bar` setting's item for the converter's rate, like "portfolio" for the total. */
export const CONVERTER_ITEM = "converter";

/**
 * The Yahoo asset quoting one `pair.from` in `pair.to` ("USDMXN=X").
 * @param {Pair} pair
 * @returns {AssetRef}
 */
export function pairAsset(pair) {
  return pair.from + pair.to + "=X";
}

/**
 * Whether anything shows the rate: the panel's converter row (`converter`) or the bar's
 * "converter" item.
 * @param {{converter?: boolean, bar?: string[]}} settings
 */
export function converterWanted(settings) {
  return !!settings.converter || (Array.isArray(settings.bar) && settings.bar.indexOf(CONVERTER_ITEM) >= 0);
}

/**
 * Assets the converter needs fetched: the forward pair while anything shows the rate
 * (converterWanted), nothing otherwise.
 * @param {{converter?: boolean, bar?: string[]}} settings
 * @returns {AssetRef[]}
 */
export function converterAssets(settings) {
  return converterWanted(settings) ? [pairAsset(CONVERTER_PAIR)] : [];
}

/**
 * The base currency the panel's switch turns `base` into: the converter's other currency when
 * `base` is one of its pair (USD → MXN, MXN → USD), null otherwise (no switch is offered).
 * @param {string} base
 * @returns {string|null}
 */
export function switchedBase(base) {
  if (base === CONVERTER_PAIR.from) return CONVERTER_PAIR.to;
  if (base === CONVERTER_PAIR.to) return CONVERTER_PAIR.from;
  return null;
}

/**
 * "USD → MXN" for a view; the pair's own direction when there is none.
 * @param {ConverterView|null} view
 */
export function pairLabel(view) {
  return view ? view.from + " → " + view.to : CONVERTER_PAIR.from + " → " + CONVERTER_PAIR.to;
}

/**
 * @typedef {object} ConverterView
 * @property {AssetRef} asset The pair that is fetched (always the forward one).
 * @property {string} from Currency of one unit in the shown direction ("USD", or "MXN" inverted).
 * @property {string} to Currency the shown rate is in.
 * @property {boolean} inverse Whether the shown direction is the inverse of `asset`: it is
 *   while the base currency is the pair's second one, so the rate always reads from the
 *   currency the amounts are in ("MXN → USD" with base MXN).
 * @property {number|null} rate One `from` in `to`; null while there is no quote.
 * @property {number|null} inverseRate One `to` in `from`, the other way round; null likewise.
 * @property {number|null} previousClose The shown direction's previous close; null likewise.
 * @property {number|null} changePct Day move of the shown direction in percent; null when
 *   there is no quote or no usable previous close.
 * @property {{low: number, high: number}|null} dayRange In the shown direction; null when
 *   unknown.
 * @property {PriceState} state The forward pair's price state ("missing" without a quote).
 * @property {number|null} asOf Epoch ms of the rate; null without a quote.
 */

/**
 * The converter as the UI shows it, or null while nothing shows it (converterWanted). Its
 * direction follows the base currency: "USD → MXN" unless the base is MXN.
 * @param {Record<AssetRef, Quote>} quotes
 * @param {Record<AssetRef, PriceState>} states
 * @param {{converter?: boolean, baseCurrency?: string, bar?: string[]}} settings
 * @returns {ConverterView|null}
 */
export function converterView(quotes, states, settings) {
  if (!converterWanted(settings)) return null;
  const pair = CONVERTER_PAIR;
  const asset = pairAsset(pair);
  const inverse = settings.baseCurrency === pair.to;
  const quote = quotes[asset];
  const ok = !!quote && positive(quote.price);
  const forward = ok ? quote.price : null;
  const backward = ok ? 1 / quote.price : null;
  const rate = inverse ? backward : forward;
  const previous = ok && positive(quote.previousClose) ? (inverse ? 1 / quote.previousClose : quote.previousClose) : null;
  const range = ok && quote.dayRange && positive(quote.dayRange.low) && positive(quote.dayRange.high)
    ? (inverse ? { low: 1 / quote.dayRange.high, high: 1 / quote.dayRange.low } : { low: quote.dayRange.low, high: quote.dayRange.high })
    : null;
  return {
    asset,
    from: inverse ? pair.to : pair.from,
    to: inverse ? pair.from : pair.to,
    inverse,
    rate,
    inverseRate: inverse ? forward : backward,
    previousClose: previous,
    changePct: rate !== null && previous !== null ? (rate / previous - 1) * 100 : null,
    dayRange: range,
    state: states[asset] || "missing",
    asOf: ok ? quote.asOf : null,
  };
}

/**
 * `series` of a `<FROM><TO>=X` pair turned into the opposite direction: every price
 * inverted, in `from`. Points that cannot be inverted (zero, negative, non-finite) are
 * dropped.
 * @param {Series} series
 * @param {string} from The pair's base currency, which the inverted prices are in.
 * @returns {Series}
 */
export function invertSeries(series, from) {
  /** @type {Array<[number, number]>} */
  const points = [];
  for (const [t, p] of series.points) if (positive(p)) points.push([t, 1 / p]);
  return { asset: series.asset, currency: from, points };
}

/**
 * Converts `amount` of the shown `from` currency into `to` at the view's rate; null while
 * there is no rate.
 * @param {number} amount
 * @param {ConverterView|null} view
 * @returns {number|null}
 */
export function convert(amount, view) {
  if (!view || view.rate === null || !Number.isFinite(amount)) return null;
  return amount * view.rate;
}

/** @param {unknown} n */
function positive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}
