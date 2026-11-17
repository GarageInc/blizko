import { test } from "node:test";
import assert from "node:assert/strict";
import { groupProfilesByLocation,clusterProfiles } from "../lib/client/map-groups.ts";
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

test('large loaded catalog uses bounded clusters without losing selectable professionals',()=>{
 const base=demoProfiles(dictionaries.en)[0];
 const profiles=Array.from({length:5000},(_,i)=>({...base,id:`p-${i}`,lat:-80+(i%100)*1.5,lng:-170+Math.floor(i/100)*6}));
 const groups=clusterProfiles(profiles);assert.ok(groups.length<=200);assert.equal(groups.flat().length,5000);assert.equal(new Set(groups.flat().map(p=>p.id)).size,5000);
 assert.throws(()=>clusterProfiles(profiles,0));
});
