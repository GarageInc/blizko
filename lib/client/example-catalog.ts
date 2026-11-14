import type { Profile, Review } from "../server/contracts";
import type { Lang } from "./i18n";
import { exampleWords } from "./example-text.ts";

export interface ExampleWork { id: string; lat: number; lng: number; taskTitle: string; demonstration: true; completedAt?: never }
export interface ExampleEntry { profile: Profile; reviews: Review[]; works: ExampleWork[] }
export function shouldShowExampleCatalog(state: { loaded: boolean; failed: boolean; realCount: number; enabled: boolean }) {
    return state.loaded && !state.failed && state.realCount === 0 && state.enabled;
}
export function createExampleCatalog(center: [number, number], lang: Lang, seed: number): ExampleEntry[] {
    let value = seed >>> 0;
    const random = () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
    const integer = (max: number) => Math.floor(random() * max);
    const round = (n: number) => Math.round(n * 100) / 100;
    const point = (lat: number, lng: number) => ({ lat: round(Math.max(-90, Math.min(90, lat))), lng: round(((lng + 540) % 360) - 180) });
    const words = exampleWords[lang];
    return Array.from({ length: 6 }, (_, i) => {
        const category = (["plumbing", "electrical", "handyman"] as const)[i % 3];
        const id = `example-${(seed >>> 0).toString(16)}-${(4096 + ((seed >>> 0) % 800) + i).toString(16)}`;
        const position = point(center[0] + (random() - 0.5) * 0.08, center[1] + (random() - 0.5) * 0.08);
        const reviews: Review[] = Array.from({ length: 3 }, (_, j) => ({
            id: `${id}-review-${j}`, authorName: `${words.customer} ${100 + integer(900)}`,
            rating: 3 + integer(3), comment: words.comments[integer(words.comments.length)],
            createdAt: "", taskTitle: category,
        }));
        const works: ExampleWork[] = Array.from({ length: 3 }, (_, j) => ({
            id: `${id}-work-${j}`, ...point(position.lat + (random() - 0.5) * 0.04, position.lng + (random() - 0.5) * 0.04),
            taskTitle: category, demonstration: true,
        }));
        return { profile: {
            id, userId: "", name: "", category, bio: "", avatarUrl: null, anonymous: true,
            demonstration: true, area: words.area, ...position, available: integer(2) === 1,
            priceFrom: 500 + integer(40) * 100, promoted: false,
            reviewCount: reviews.length, completedCount: works.length,
            rating: Math.round(reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length * 10) / 10,
        }, reviews, works };
    });
}
