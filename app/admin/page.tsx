import AdminConsole from "../../components/AdminConsole";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Управление — Близко", robots: { index: false, follow: false }, alternates: { canonical: "/admin" } };
export default function AdminPage() {
    return <AdminConsole />;
}
