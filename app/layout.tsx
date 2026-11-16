import type { Metadata, Viewport } from "next";
import "./globals.css";
import PwaSetup from "../components/PwaSetup";

export const metadata: Metadata = {
    title: "Близко — хороший мастер совсем рядом",
    description:
        "Найдите мастера по отзывам и подтверждённым работам на карте. Без комиссии и посредников.",
    icons: { icon: "/favicon.svg", apple: "/icons/apple-touch-icon.png" },
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, statusBarStyle: "default", title: "Близко" },
};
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
                {children}
                <PwaSetup />
            </body>
        </html>
    );
}
