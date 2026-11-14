// Optional integration smoke against an already-running local development Worker.
// This creates one local QA task/profile/review. It never runs against a remote origin.
import assert from "node:assert/strict";
const origin = process.argv[2] ?? "http://localhost:5173";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) throw new Error("Loopback development server required");
async function api(path, { method = "GET", body, cookie } = {}) {
    const response = await fetch(`${origin}/api/${path}`, { method, headers: { Origin: origin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    return { response, data };
}
const capability = await api("auth/providers");
assert.equal(capability.data.demoAvailable, true, "Development-only demo endpoint must be enabled");
const customerLogin = await api("auth/demo", { method: "POST", body: { role: "customer" } });
const proLogin = await api("auth/demo", { method: "POST", body: { role: "pro" } });
assert.equal(customerLogin.response.status, 200); assert.equal(proLogin.response.status, 200);
const customer = customerLogin.response.headers.get("set-cookie").split(";")[0];
const pro = proLogin.response.headers.get("set-cookie").split(";")[0];
const proId = proLogin.data.user.id;
const existing = await api(`profiles/${proId}`, { cookie: customer });
if (existing.response.status === 404) {
    const profile = await api("profile", { method: "PATCH", cookie: pro, body: { name: "Local runtime QA", category: "plumbing", bio: "Local development integration test profile, not a real service provider.", priceFrom: 100, lat: 55.751234, lng: 37.611234, area: "Local QA", available: false } });
    assert.equal(profile.response.status, 200);
}
assert.equal((await api(`profiles/${proId}`)).response.status, 401);
const ownProfile = await api("profile", { cookie: pro });
assert.equal(ownProfile.data.profile.id, proId);
assert.equal((await api("profile/neighborhood")).response.status, 401);
const neighborhood = await api("profile/neighborhood", { cookie: pro });
assert.equal(neighborhood.response.status, 200);
assert.equal(neighborhood.data.neighborhood.radiusKm, 30);
assert.equal(neighborhood.data.neighborhood.category, ownProfile.data.profile.category);
assert.ok(Number.isInteger(neighborhood.data.neighborhood.nearbyPros));
assert.ok(neighborhood.data.neighborhood.nearbyPros >= 0);
const teaser = await api(`profiles?profileId=${encodeURIComponent(proId)}&lat=${ownProfile.data.profile.lat}&lng=${ownProfile.data.profile.lng}&radiusKm=30&sort=distance`);
assert.equal(teaser.response.status, 200, JSON.stringify(teaser.data));
assert.equal(teaser.data.profiles[0].anonymous, true);
assert.deepEqual([teaser.data.profiles[0].name, teaser.data.profiles[0].bio, teaser.data.profiles[0].area, teaser.data.profiles[0].userId, teaser.data.profiles[0].avatarUrl], ["", "", "", "", null]);
const created = await api("tasks", { method: "POST", cookie: customer, body: { title: `[Local QA] Worker lifecycle ${Date.now()}`, description: "Disposable local runtime integration test. Not a real customer request.", category: "plumbing", lat: 55.751234, lng: 37.611234, area: "Local QA", budget: 100, invitedProId: proId } });
assert.equal(created.response.status, 201, JSON.stringify(created.data));
const taskId = created.data.task.id;
assert.equal(created.data.task.invitedProId, proId);
const localTasks = await api("tasks?nearby=true&category=plumbing", { cookie: pro });
assert.equal(localTasks.response.status, 200);
assert.equal(localTasks.data.tasks.some(task => task.id === taskId), true);
assert.equal((await api(`tasks/${taskId}`)).response.status, 404);
assert.equal((await api("tasks")).data.tasks.some(task => task.id === taskId), false);
assert.equal((await api("tasks?mine=true", { cookie: pro })).data.tasks.some(task => task.id === taskId), true);
const post = (action, cookie, body = {}) => api(`tasks/${taskId}/${action}`, { method: "POST", cookie, body });
const bid = await post("bids", pro, { message: "Local QA offer for this test", price: 100 });
assert.equal(bid.response.status, 201, JSON.stringify(bid.data));
assert.equal((await post("select", customer, { bidId: bid.data.id })).response.status, 200);
assert.equal((await post("complete", customer)).response.status, 403);
assert.equal((await post("messages", pro, { body: "Local private runtime QA message" })).response.status, 201);
assert.equal((await api(`tasks/${taskId}`)).response.status, 404);
assert.equal((await api(`tasks/${taskId}`, { cookie: customer })).data.messages.length, 1);
assert.equal((await post("checkin", pro, { consent: true, lat: 55.751234, lng: 37.611234 })).response.status, 201);
assert.equal((await post("complete", pro)).response.status, 200);
assert.equal((await post("confirm", customer, { shareApproximateLocation: true })).response.status, 200);
assert.equal((await post("review", customer, { rating: 5, comment: "Local integration test review, not a real service review." })).response.status, 201);
assert.equal((await post("review", customer, { rating: 5, comment: "Duplicate local test" })).response.status, 409);
const works = (await api(`profiles/${proId}`, { cookie: customer })).data.works;
assert.equal(works.find(work => work.id === taskId)?.lat, 55.75);
assert.equal((await api(`tasks/${taskId}/checkin`, { method: "DELETE", cookie: pro })).response.status, 200);
assert.equal((await api(`profiles/${proId}`, { cookie: customer })).data.works.some(work => work.id === taskId), false);
const logout = await api("auth/logout", { method: "POST", cookie: pro, body: {} });
assert.equal(logout.response.status, 200);
assert.equal((await api("me", { cookie: pro })).data.user, null);
console.log(JSON.stringify({ status: "passed", runtime: "HTTP Worker/D1", taskId, checks: "sessions,anonymous discovery,profile auth gate,own profile,invitation visibility,task,bid,assignment,ownership,messaging,consent,completion,review uniqueness,consent withdrawal,logout" }));
