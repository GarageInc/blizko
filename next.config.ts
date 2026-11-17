import type { NextConfig } from "next";
import { resolve } from "node:path";
const nextConfig: NextConfig = {
    output: "standalone",
    poweredByHeader: false,
    webpack(config, { webpack }) {
        const nativeEnvironment = resolve(process.cwd(), "lib/runtime/node-env.ts");
        config.resolve.alias = { ...config.resolve.alias, "cloudflare:workers": nativeEnvironment };
        // webpack parses URI schemes before ordinary resolve aliases.
        config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^cloudflare:workers$/, nativeEnvironment));
        return config;
    },
    async headers() {
        return [
            { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
            { source: "/auth/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
            { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] },
            { source: "/masters/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
            ...["dialog","tab","q","lat","lng","radiusKm","pro","task","visit","sort","view","category","district","available","verified","authError"].map(key=>({ source: "/", has: [{ type: "query" as const, key }], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "no-store" }] })),
        ];
    },
};
export default nextConfig;
