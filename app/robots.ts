import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
    return {
        rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/signin-with-chatgpt", "/signout-with-chatgpt"] },
        sitemap: "https://blizko-garageinc.givinghotel8.chatgpt.site/sitemap.xml",
    };
}
