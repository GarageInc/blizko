import type { Metadata } from "next";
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

export default function RootLayout({
    children,
}: Readonly<{ children: React.ReactNode }>) {
    return (
        <html lang="ru">
            <body>
                {children}
                <PwaSetup />
            </body>
        </html>
    );
}
