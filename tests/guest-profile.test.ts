import { test } from "node:test";
import assert from "node:assert/strict";
import { demoProfiles } from "./fixtures/profiles.ts";
import { dictionaries } from "../lib/client/i18n.ts";
import { visibleProfile } from "../lib/client/guest-profile.ts";
import { serviceMatches } from "../lib/client/ux-text.ts";
test("logging out immediately masks an already-loaded full profile in every locale", () => {
    const p = demoProfiles(dictionaries.en)[0];
    p.bio = "Call +79990000000";
    p.area = "Personal address";
    for (const lang of ["ru", "en", "de"] as const) {
        const result = visibleProfile(p, false, lang);
        assert.equal(result.anonymous, true);
        assert.equal(result.userId, "");
        assert.equal(result.avatarUrl, null);
        assert.equal(result.bio, "");
        assert.notEqual(result.name, p.name);
        assert.notEqual(result.area, p.area);
        assert.equal(result.rating, p.rating);
        assert.equal(result.priceFrom, p.priceFrom);
        assert.equal(result.lat, p.lat);
    }
});
test("signing in never unmasks a guest response until an authenticated response arrives", () => {
    const p = demoProfiles(dictionaries.en)[0];
    const anon = visibleProfile(p, false, "en");
    assert.equal(visibleProfile(anon, true, "en").anonymous, true);
    assert.deepEqual(visibleProfile(p, true, "en"), p);
});
test("plain task words find relevant service categories in Russian, English and German", () => {
    assert.ok(serviceMatches("plumbing", "заменить кран"));
    assert.ok(serviceMatches("electrical", "install a socket"));
    assert.ok(serviceMatches("handyman", "Regal montieren"));
    assert.equal(serviceMatches("plumbing", "электрик"), false);
});
