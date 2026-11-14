import { test } from "node:test";
import assert from "node:assert/strict";
import { groupProfilesByLocation } from "../lib/client/map-groups.ts";
import { demoProfiles } from "./fixtures/profiles.ts";
import { dictionaries } from "../lib/client/i18n.ts";
test("professionals sharing a rounded location remain individually selectable", () => {
    const [a, b, c] = demoProfiles(dictionaries.en);
    b.lat = a.lat;
    b.lng = a.lng;
    const groups = groupProfilesByLocation([a, b, c]);
    assert.deepEqual(
        groups.map((group) => group.map((p) => p.id)),
        [[a.id, b.id], [c.id]],
    );
    assert.equal(a.name, "Alexey Morozov");
    assert.equal(groups.flat().length, 3);
});
