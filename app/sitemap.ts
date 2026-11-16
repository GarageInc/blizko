import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap {
    const origin = "https://blizko-garageinc.givinghotel8.chatgpt.site";
    return ["/", "/services/plumbing", "/services/electrical", "/services/handyman"].map(path => ({ url: `${origin}${path}` }));
}
