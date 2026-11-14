import { test } from "node:test";
import assert from "node:assert/strict";
import {
    defaultRoute,
    parseRoute,
    routeUrl,
} from "../lib/client/navigation.ts";
test("discovery filters and selected profile survive shared URLs without losing campaign attribution", () => {
    const route = {
        ...defaultRoute,
        category: "plumbing" as const,
        q: "заменить кран",
        available: true,
        verified: true,
        sort: "rating" as const,
        view: "list" as const,
        dialog: "profile" as const,
        pro: "u_123abc",
    };
    const url = routeUrl("?utm_source=neighbours", route);
    assert.equal(
        new URLSearchParams(url.slice(2)).get("utm_source"),
        "neighbours",
    );
    assert.deepEqual(parseRoute(url.slice(2)), route);
});
test("task deep links restore the task view and reject invalid identifiers", () => {
    const route = parseRoute("?tab=mine&task=abc-123");
    assert.equal(route.tab, "mine");
    assert.equal(route.task, "abc-123");
    assert.equal(parseRoute("?pro=%3Cscript%3E").pro, null);
    assert.equal(parseRoute("?task=https://evil.test").task, null);
    assert.equal(
        parseRoute("?category=unknown&sort=unknown&dialog=bad").category,
        "all",
    );
});

test("a crafted URL cannot open two modal dialogs at once", () => {
    assert.equal(parseRoute("?pro=master&task=secret-task").task, null);
    assert.equal(parseRoute("?dialog=create&task=task").task, null);
    assert.equal(parseRoute("?dialog=profile").dialog, null);
});

test("shared discovery preserves only approximate valid coordinates, including zero", () => {
    const route = {
        ...defaultRoute,
        lat: 55.751234,
        lng: 37.611234,
        district: 2,
    };
    const url = routeUrl("", route);
    const restored = parseRoute(url.slice(2));
    assert.equal(restored.lat, 55.75);
    assert.equal(restored.lng, 37.61);
    assert.equal(restored.district, 2);
    assert.equal(parseRoute("?lat=0&lng=0").lat, 0);
    assert.equal(parseRoute("?lat=91&lng=10").lat, null);
    assert.equal(parseRoute("?lat=55").lng, null);
});
