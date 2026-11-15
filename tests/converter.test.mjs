import { test } from "node:test";
import assert from "node:assert/strict";
import { CONVERTER_ITEM, CONVERTER_PAIR, convert, converterAssets, converterView, converterWanted, invertSeries, pairAsset, pairLabel, switchedBase } from "../lib/converter.mjs";

const T0 = 1_700_000_000_000;
const usdmxn = (over = {}) => ({
  asset: "USDMXN=X", symbol: "USDMXN=X", name: "USD/MXN", price: 20, previousClose: 16, currency: "MXN",
  kind: "fx", asOf: T0, session: null, provider: "yahoo", dayRange: { low: 16, high: 25 }, ...over,
});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} ≉ ${expected}`);

test("the pair is USD/MXN, fetched as its forward Yahoo symbol", () => {
  assert.deepEqual(CONVERTER_PAIR, { from: "USD", to: "MXN" });
  assert.equal(pairAsset(CONVERTER_PAIR), "USDMXN=X");
});

test("converterAssets: the forward pair only while the converter is on", () => {
  assert.deepEqual(converterAssets({ converter: true }), ["USDMXN=X"]);
  assert.deepEqual(converterAssets({ converter: true, baseCurrency: "MXN" }), ["USDMXN=X"]);
  assert.deepEqual(converterAssets({ converter: false }), []);
  assert.deepEqual(converterAssets({}), []);
});

test("converterView is null while the converter is off", () => {
  assert.equal(converterView({ "USDMXN=X": usdmxn() }, {}, { converter: false }), null);
});

test("converterView forward: the quote as it is, with its inverse alongside", () => {
  const v = converterView({ "USDMXN=X": usdmxn() }, { "USDMXN=X": "live" }, { converter: true });
  assert.equal(v.asset, "USDMXN=X");
  assert.equal(v.from, "USD");
  assert.equal(v.to, "MXN");
  assert.equal(v.inverse, false);
  assert.equal(v.rate, 20);
  assert.equal(v.inverseRate, 0.05);
  assert.equal(v.previousClose, 16);
  assert.equal(v.changePct, 25);
  assert.deepEqual(v.dayRange, { low: 16, high: 25 });
  assert.equal(v.state, "live");
  assert.equal(v.asOf, T0);
});

test("converterView inverse: every figure turned round, the day range's ends swapped", () => {
  const v = converterView({ "USDMXN=X": usdmxn() }, { "USDMXN=X": "closed" }, { converter: true, baseCurrency: "MXN" });
  assert.equal(v.asset, "USDMXN=X");
  assert.equal(v.from, "MXN");
  assert.equal(v.to, "USD");
  assert.equal(v.inverse, true);
  assert.equal(v.rate, 0.05);
  assert.equal(v.inverseRate, 20);
  assert.equal(v.previousClose, 0.0625);
  // MXN fell against USD by as much as USD rose against MXN, as a ratio: 16/20 - 1.
  close(v.changePct, -20);
  assert.deepEqual(v.dayRange, { low: 0.04, high: 0.0625 });
  assert.equal(v.state, "closed");
});

test("converterView without a quote: no numbers, state missing", () => {
  const v = converterView({}, {}, { converter: true, baseCurrency: "MXN" });
  assert.equal(v.from, "MXN");
  assert.equal(v.rate, null);
  assert.equal(v.inverseRate, null);
  assert.equal(v.previousClose, null);
  assert.equal(v.changePct, null);
  assert.equal(v.dayRange, null);
  assert.equal(v.state, "missing");
  assert.equal(v.asOf, null);
});

test("converterView ignores an unusable price, previous close or day range", () => {
  assert.equal(converterView({ "USDMXN=X": usdmxn({ price: 0 }) }, {}, { converter: true, baseCurrency: "MXN" }).rate, null);
  const noPrev = converterView({ "USDMXN=X": usdmxn({ previousClose: 0 }) }, {}, { converter: true, baseCurrency: "MXN" });
  assert.equal(noPrev.rate, 0.05);
  assert.equal(noPrev.previousClose, null);
  assert.equal(noPrev.changePct, null);
  assert.equal(converterView({ "USDMXN=X": usdmxn({ dayRange: undefined }) }, {}, { converter: true }).dayRange, null);
  assert.equal(converterView({ "USDMXN=X": usdmxn({ dayRange: { low: 0, high: 25 } }) }, {}, { converter: true }).dayRange, null);
});

test("invertSeries inverts every point into the pair's base currency and drops unusable ones", () => {
  const series = { asset: "USDMXN=X", currency: "MXN", points: [[1, 20], [2, 0], [3, 25], [4, NaN]] };
  assert.deepEqual(invertSeries(series, "USD"), { asset: "USDMXN=X", currency: "USD", points: [[1, 0.05], [3, 0.04]] });
  assert.equal(series.points.length, 4, "the input is left alone");
});

test("convert multiplies by the shown rate; null without one", () => {
  const forward = converterView({ "USDMXN=X": usdmxn() }, {}, { converter: true });
  const inverse = converterView({ "USDMXN=X": usdmxn() }, {}, { converter: true, baseCurrency: "MXN" });
  assert.equal(convert(100, forward), 2000);
  assert.equal(convert(100, inverse), 5);
  assert.equal(convert(100, converterView({}, {}, { converter: true })), null);
  assert.equal(convert(100, null), null);
  assert.equal(convert(NaN, forward), null);
});

test("the bar's converter item wants the rate as much as the panel's row does", () => {
  assert.equal(CONVERTER_ITEM, "converter");
  assert.equal(converterWanted({ converter: false, bar: ["portfolio", "converter"] }), true);
  assert.equal(converterWanted({ converter: true, bar: [] }), true);
  assert.equal(converterWanted({ converter: false, bar: ["portfolio"] }), false);
  assert.deepEqual(converterAssets({ converter: false, bar: ["converter"] }), ["USDMXN=X"]);
  assert.notEqual(converterView({}, {}, { converter: false, bar: ["converter"] }), null);
});

test("pairLabel names the shown direction", () => {
  assert.equal(pairLabel(null), "USD → MXN");
  assert.equal(pairLabel(converterView({}, {}, { converter: true, baseCurrency: "MXN" })), "MXN → USD");
});

test("switchedBase flips between the pair's currencies and offers nothing for others", () => {
  assert.equal(switchedBase("USD"), "MXN");
  assert.equal(switchedBase("MXN"), "USD");
  assert.equal(switchedBase("EUR"), null);
});

test("the direction follows the base currency: MXN → USD only while the base is MXN", () => {
  const quotes = { "USDMXN=X": usdmxn() };
  assert.equal(pairLabel(converterView(quotes, {}, { converter: true, baseCurrency: "USD" })), "USD → MXN");
  assert.equal(pairLabel(converterView(quotes, {}, { converter: true, baseCurrency: "MXN" })), "MXN → USD");
  assert.equal(pairLabel(converterView(quotes, {}, { converter: true, baseCurrency: "EUR" })), "USD → MXN");
});
