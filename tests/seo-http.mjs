// Read-only HTTP SEO checks: no browser or search engine submission required.
import assert from 'node:assert/strict';
const origin=process.argv[2]||'http://127.0.0.1:5193';
const canonical='https://blizko-garageinc.givinghotel8.chatgpt.site';
for(const category of ['plumbing','electrical','handyman']){
    const response=await fetch(`${origin}/services/${category}`);assert.equal(response.status,200);
    const html=await response.text();
    assert.match(html,/<h1[^>]*>[^<]+<\/h1>/);
    assert.ok(html.includes(`rel="canonical" href="${canonical}/services/${category}"`));
    assert.ok(html.includes('application/ld+json'));assert.ok(html.includes('BreadcrumbList'));
    assert.ok(!html.includes('AggregateRating'));
}
assert.equal((await fetch(`${origin}/services/unknown`)).status,404);
const robots=await fetch(`${origin}/robots.txt`);assert.equal(robots.status,200);assert.ok((await robots.text()).includes(`${canonical}/sitemap.xml`));
const sitemap=await fetch(`${origin}/sitemap.xml`);assert.equal(sitemap.status,200);const xml=await sitemap.text();assert.equal((xml.match(/<loc>/g)||[]).length,4);
for(const path of ['/admin','/?tab=chats','/?lat=55&lng=37','/api/me']){
    const response=await fetch(`${origin}${path}`);assert.match(response.headers.get('X-Robots-Tag')||'',/noindex/);
}
const home=await (await fetch(origin)).text();for(const category of ['plumbing','electrical','handyman'])assert.ok(home.includes(`href="/services/${category}"`));
console.log(JSON.stringify({status:'passed',checks:'SSR service pages,canonical,structured data,404,robots,4 sitemap URLs,private noindex,internal links'}));
