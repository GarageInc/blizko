import { test } from "node:test";
import assert from "node:assert/strict";
import { profileLocation } from "../lib/client/profile-location.ts";
test("editing a pro after browsing another area preserves the saved location", () => {
    assert.deepEqual(
        profileLocation({ lat: 55.74, lng: 37.59 }, null, [52.52, 13.4]),
        { lat: 55.74, lng: 37.59 },
    );
});
test("only an explicit location change relocates an existing profile, including valid zero", () => {
    assert.deepEqual(
        profileLocation({ lat: 55.74, lng: 37.59 }, [0, 0], [52.52, 13.4]),
        { lat: 0, lng: 0 },
    );
    assert.deepEqual(profileLocation(undefined, null, [52.52, 13.4]), {
        lat: 52.52,
        lng: 13.4,
    });
});
