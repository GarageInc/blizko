import {env} from "cloudflare:workers";
import {appOrigin} from "../lib/server/public-catalog";
export const dynamic="force-dynamic";
import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
    return {
        rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/signin-with-chatgpt", "/signout-with-chatgpt"] },
        sitemap: `${appOrigin(env)}/sitemap.xml`,
    };
}
