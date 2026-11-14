import { test } from "node:test";
import assert from "node:assert/strict";
import { canApplyEntryLocation, createEntryLocator, requestApproximateLocation } from "../lib/client/geolocation.ts";
import { parseRoute } from "../lib/client/navigation.ts";

test("entry location preserves shared areas, manual selection and a newly opened task form", () => {
    const start = parseRoute("");
    assert.equal(canApplyEntryLocation(start, { ...start, category: "plumbing" }), true);
    assert.equal(canApplyEntryLocation(start, { ...start, district: 1 }), false);
    assert.equal(canApplyEntryLocation(start, { ...start, lat: 0, lng: 0 }), false);
    assert.equal(canApplyEntryLocation(start, { ...start, dialog: "create" }), false);
    const shared = { ...start, lat: 55.74, lng: 37.59 };
    assert.equal(canApplyEntryLocation(shared, shared), false);
});

function browserLocation() {
    let success: PositionCallback = () => {};
    let failure: PositionErrorCallback = () => {};
    let calls = 0;
    const geo = {
        getCurrentPosition(ok: PositionCallback, fail: PositionErrorCallback, options: PositionOptions) {
            calls++;
            success = ok;
            failure = fail;
            assert.equal(options.enableHighAccuracy, false);
            assert.equal(options.timeout, 10000);
        },
    };
    return { geo, calls: () => calls, resolve: (lat: number, lng: number) => success({ coords: { latitude: lat, longitude: lng } } as GeolocationPosition), reject: () => failure({ code: 1 } as GeolocationPositionError) };
}

test("guest entry requests location once across rerenders, sign-in and reload in the same tab", () => {
    const browser = browserLocation();
    let stored: string | null = null;
    const storage = () => ({ getItem: () => stored, setItem: (_key: string, value: string) => { stored = value; } });
    const locator = createEntryLocator();
    const request = () => requestApproximateLocation(browser.geo, () => {}, () => {});
    locator.request(storage, request);
    locator.request(storage, request);
    createEntryLocator().request(storage, request);
    assert.equal(browser.calls(), 1);
});

test("coordinates are rounded before they reach map, URL or API, including zero", () => {
    const browser = browserLocation();
    const points: number[][] = [];
    requestApproximateLocation(browser.geo, (point) => points.push(point), assert.fail);
    browser.resolve(55.744567, 37.591234);
    assert.deepEqual(points, [[55.74, 37.59]]);
    requestApproximateLocation(browser.geo, (point) => points.push(point), assert.fail);
    browser.resolve(0, 0);
    assert.deepEqual(points[1], [0, 0]);
});

test("an early manual attempt prevents a second automatic request after identity loads", () => {
    const locator = createEntryLocator();
    const browser = browserLocation();
    locator.request(() => undefined, () => {});
    requestApproximateLocation(browser.geo, () => {}, () => {});
    locator.request(() => undefined, () => {
        requestApproximateLocation(browser.geo, () => {}, () => {});
    });
    assert.equal(browser.calls(), 1);
});

test("denied entry does not loop; a manual request can retry", () => {
    const browser = browserLocation();
    const locator = createEntryLocator();
    let failures = 0;
    const request = () => requestApproximateLocation(browser.geo, () => assert.fail("unexpected location"), () => failures++);
    locator.request(() => undefined, request);
    browser.reject();
    locator.request(() => undefined, request);
    assert.equal(browser.calls(), 1);
    request();
    browser.reject();
    assert.equal(browser.calls(), 2);
    assert.equal(failures, 2);
});

test("blocked storage still requests once; unavailable or invalid location reports failure", () => {
    const locator = createEntryLocator();
    let calls = 0;
    const storage = () => { throw new Error("blocked"); };
    locator.request(storage, () => calls++);
    locator.request(storage, () => calls++);
    assert.equal(calls, 1);
    let failures = 0;
    requestApproximateLocation(undefined, () => assert.fail("unexpected location"), () => failures++);
    const browser = browserLocation();
    requestApproximateLocation(browser.geo, () => assert.fail("unexpected location"), () => failures++);
    browser.resolve(NaN, 37);
    assert.equal(failures, 2);
});
