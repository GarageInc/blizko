import type { Metadata, Viewport } from "next";
import { appOrigin } from "../lib/server/public-catalog";
import {env} from "cloudflare:workers";
import "./globals.css";
import PwaSetup from "../components/PwaSetup";

const baseMetadata: Metadata = {

    title: "Близко — поиск мастеров и задания на ремонт",
    alternates: { canonical: "/" },
    openGraph: { type: "website", locale: "ru_RU", siteName: "Близко", url: "/", title: "Близко — поиск мастеров и задания на ремонт", description: "Сантехника, электрика и мелкий ремонт: поиск исполнителей, обсуждение задачи и согласование сметы." },
    twitter: { card: "summary", title: "Близко — поиск мастеров и задания на ремонт", description: "Опишите задачу, сравните отклики и согласуйте смету с мастером." },
    description:
        "Сантехника, электрика и мелкий ремонт: найдите исполнителя по области поиска, опишите задачу и согласуйте смету в Близко.",
    icons: { icon: "/favicon.svg", apple: "/icons/apple-touch-icon.png" },
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, statusBarStyle: "default", title: "Близко" },
};
export function generateMetadata():Metadata {
    return {...baseMetadata,metadataBase:new URL(appOrigin(env)),verification:{...(env.GOOGLE_SITE_VERIFICATION?{google:env.GOOGLE_SITE_VERIFICATION}:{}),...(env.YANDEX_SITE_VERIFICATION?{yandex:env.YANDEX_SITE_VERIFICATION}:{})}};
}
export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    interactiveWidget: "resizes-content",
    themeColor: "#ffffff",
    colorScheme: "light",
};

export default function RootLayout({
    children,
}: Readonly<{ children: React.ReactNode }>) {
    return (
        <html lang="ru">
            <head>
                <link rel="preload" href="/fonts/golos-text-variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous" />
            </head>
            <body>
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "Близко", url: appOrigin(env)+"/", inLanguage: "ru" }) }} />
                {children}
                <PwaSetup />
            </body>
        </html>
    );
}

export const dynamic = "force-dynamic";
