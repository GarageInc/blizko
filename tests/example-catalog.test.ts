import assert from "node:assert/strict";
import { test } from "node:test";
import { createExampleCatalog, shouldShowExampleCatalog } from "../lib/client/example-catalog.ts";
import { visibleProfile } from "../lib/client/guest-profile.ts";

test("examples only fill a successfully loaded empty catalog and respect opt-out", () => {
    const state = { loaded: true, failed: false, realCount: 0, enabled: true };
    assert.equal(shouldShowExampleCatalog(state), true);
    for (const change of [{ loaded: false }, { failed: true }, { realCount: 1 }, { enabled: false }]) {
        assert.equal(shouldShowExampleCatalog({ ...state, ...change }), false);
    }
});

test("generated examples are anonymous, consistent, deterministic per seed and visibly distinguishable", () => {
    const catalog = createExampleCatalog([55.74, 37.59], "ru", 123);
    assert.deepEqual(catalog, createExampleCatalog([55.74, 37.59], "ru", 123));
    assert.notDeepEqual(catalog, createExampleCatalog([55.74, 37.59], "ru", 456));
    assert.equal(catalog.length, 6);
    assert.equal(new Set(catalog.map((item) => item.profile.id)).size, 6);
    for (const { profile, reviews, works } of catalog) {
        assert.equal(profile.demonstration, true);
        assert.equal(profile.anonymous, true);
        assert.equal(profile.userId, "");
        assert.equal(profile.avatarUrl, null);
        assert.equal(profile.promoted, false);
        assert.equal(profile.reviewCount, reviews.length);
        assert.equal(profile.completedCount, works.length);
        assert.equal(profile.rating, Math.round(reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length * 10) / 10);
        assert.ok(reviews.every((review) => !review.createdAt && /\d/.test(review.authorName)));
        assert.ok(works.every((work) => work.demonstration && !work.completedAt));
        assert.equal(visibleProfile(profile, true, "ru").anonymous, true);
        assert.equal(visibleProfile(profile, true, "ru").avatarUrl, null);
    }
});

test("all locales keep sample users anonymous and generated locations approximate and valid", () => {
    for (const lang of ["ru", "en", "de"] as const) {
        for (const center of [[90, 180], [-90, -180], [0, 0]] as [number, number][]) {
            for (const { profile, works } of createExampleCatalog(center, lang, 900)) {
                for (const point of [profile, ...works]) {
                    assert.ok(Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180);
                    assert.ok(Math.abs(point.lat * 100 - Math.round(point.lat * 100)) < 1e-8);
                    assert.ok(Math.abs(point.lng * 100 - Math.round(point.lng * 100)) < 1e-8);
                }
            }
        }
    }
});
