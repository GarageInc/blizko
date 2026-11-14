import { test } from "node:test";
import assert from "node:assert/strict";
import { dictionaries, detectLanguage, errorText } from "../lib/client/i18n.ts";
import { distanceKm } from "../lib/client/geography.ts";

test("all supported languages contain every user-facing message", () => {
    const keys = Object.keys(dictionaries.ru).sort();
    for (const lang of ["en", "de"] as const) {
        assert.deepEqual(Object.keys(dictionaries[lang]).sort(), keys);
        assert.ok(Object.values(dictionaries[lang]).every((v) => v.length > 0));
    }
});
test("browser languages use first supported locale, saved preference takes priority", () => {
    const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    const beforeNavigator = Object.getOwnPropertyDescriptor(
        globalThis,
        "navigator",
    );
    const beforeStorage = Object.getOwnPropertyDescriptor(
        globalThis,
        "localStorage",
    );
    let saved: string | null = null;
    try {
        Object.defineProperty(globalThis, "window", {
            value: {},
            configurable: true,
        });
        Object.defineProperty(globalThis, "navigator", {
            value: { languages: ["fr-FR", "de-DE", "ru"] },
            configurable: true,
        });
        Object.defineProperty(globalThis, "localStorage", {
            value: { getItem: () => saved },
            configurable: true,
        });
        assert.equal(detectLanguage(), "de");
        saved = "ru";
        assert.equal(detectLanguage(), "ru");
        saved = "invalid";
        assert.equal(detectLanguage(), "de");
        Object.defineProperty(globalThis, "navigator", {
            value: { languages: ["fr-FR"] },
            configurable: true,
        });
        assert.equal(detectLanguage(), "en");
    } finally {
        for (const [key, value] of [
            ["window", beforeWindow],
            ["navigator", beforeNavigator],
            ["localStorage", beforeStorage],
        ] as const) {
            if (value) Object.defineProperty(globalThis, key, value);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});
test("nearby distance is in km and handles the antimeridian", () => {
    assert.equal(distanceKm([55.74, 37.59], [55.74, 37.59]), 0);
    assert.ok(Math.abs(distanceKm([0, 0], [0, 1]) - 111.195) < 0.01);
    assert.ok(distanceKm([0, 179.99], [0, -179.99]) < 2.3);
});
test("quota and authorization failures are understandable in each locale", () => {
    for (const t of Object.values(dictionaries)) {
        assert.equal(errorText("BID_LIMIT_REACHED", t), t.limit);
        assert.equal(errorText("PROFILE_REQUIRED", t), t.profileSetup);
        assert.equal(errorText("AUTH_REQUIRED", t), t.unauthorized);
        assert.equal(errorText("INVALID_STATE", t), t.conflict);
    }
});
