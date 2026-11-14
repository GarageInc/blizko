import type { CSSProperties } from "react";
const paths: Record<string, React.ReactNode> = {
    search: (
        <>
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
        </>
    ),
    pin: (
        <>
            <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="2.5" />
        </>
    ),
    arrow: (
        <>
            <path d="M4 12h16m-6-6 6 6-6 6" />
        </>
    ),
    chevron: <path d="m8 10 4 4 4-4" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    plus: <path d="M12 5v14M5 12h14" />,
    check: <path d="m5 12 4 4L19 6" />,
    shield: (
        <>
            <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
            <path d="m8 12 3 3 5-6" />
        </>
    ),
    star: (
        <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L2 9.6l6.2-.9L12 3Z" />
    ),
    plumbing: (
        <>
            <path d="M5 3v6a7 7 0 0 0 7 7h9M2 3h6M2 8h6m8 5v6m5-6v6" />
            <path d="M12 3c-1 3-3 4-3 6a3 3 0 0 0 6 0c0-2-2-3-3-6Z" />
        </>
    ),
    electrical: <path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z" />,
    handyman: (
        <>
            <path d="m4 20 9-9m-4-7 5 5m-9 5 5 5M16 3a5 5 0 0 0-5 7l3 3a5 5 0 0 0 7-5l-4 3-4-4 3-4Z" />
        </>
    ),
    grid: (
        <>
            <rect x="3" y="3" width="7" height="7" rx="2" />
            <rect x="14" y="3" width="7" height="7" rx="2" />
            <rect x="3" y="14" width="7" height="7" rx="2" />
            <rect x="14" y="14" width="7" height="7" rx="2" />
        </>
    ),
    clock: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
        </>
    ),
    locate: (
        <>
            <circle cx="12" cy="12" r="6" />
            <circle cx="12" cy="12" r="2" />
            <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
        </>
    ),
    globe: (
        <>
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18" />
        </>
    ),
    message: <path d="M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z" />,
    user: (
        <>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
        </>
    ),
    filter: (
        <>
            <path d="M4 7h16M4 17h16" />
            <circle cx="9" cy="7" r="2" fill="currentColor" />
            <circle cx="15" cy="17" r="2" fill="currentColor" />
        </>
    ),
    leaf: (
        <>
            <path d="M5 19C-1 6 9 2 21 3c0 14-7 19-16 16Zm0 0L16 8" />
        </>
    ),
    map: (
        <>
            <path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16" />
        </>
    ),
    list: (
        <>
            <path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1" />
        </>
    ),
    refresh: (
        <>
            <path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5" />
        </>
    ),
    flag: (
        <>
            <path d="M5 21V3c5-4 9 4 14 0v10c-5 4-9-4-14 0" />
        </>
    ),
    wallet: (
        <>
            <rect x="3" y="5" width="18" height="15" rx="3" />
            <path d="M3 8V5l13-3v3m0 6h5v5h-5v-5Z" />
        </>
    ),
    spark: (
        <>
            <path d="m12 3 2 7 7 2-7 2-2 7-2-7-7-2 7-2 2-7Z" />
        </>
    ),
    send: (
        <>
            <path d="m21 3-6 18-4-8-8-4 18-6Zm0 0L11 13" />
        </>
    ),
    bag: (
        <>
            <rect x="3" y="7" width="18" height="14" rx="3" />
            <path d="M8 7V5a4 4 0 0 1 8 0v2M3 12h18m-9 0v4" />
        </>
    ),
    info: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v6m0-10v.1" />
        </>
    ),
};
export default function Icon({
    name,
    size = 20,
    className = "",
    style,
}: {
    name: string;
    size?: number;
    className?: string;
    style?: CSSProperties;
}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
            style={style}
        >
            {paths[name] || paths.grid}
        </svg>
    );
}
