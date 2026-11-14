import type { Category } from "./server/contracts";

// Shared by guest SQL search and the client: service words never inspect personal text.
const serviceAliases: Record<Category, string[]> = {
    plumbing: ["plumbing", "plumber", "tap", "faucet", "sink", "drain", "сантех", "кран", "труб", "смесител", "засор", "унитаз", "водопровод", "sanitär", "sanitaer", "installateur", "wasser", "armatur", "rohr"],
    electrical: ["electrical", "electrician", "electric", "socket", "light", "электр", "розет", "провод", "свет", "люстр", "elektriker", "elektrik", "elektro", "strom", "steckdose", "lampe"],
    handyman: ["handyman", "repair", "furniture", "shelf", "ремонт", "мастер на час", "полк", "мебел", "сборк", "handwerker", "reparatur", "möbel", "moebel", "montage", "regal"],
};
export function matchingServiceCategories(query: string): Category[] {
    const normalized = query.toLocaleLowerCase().trim();
    if (!normalized) return [];
    return (Object.keys(serviceAliases) as Category[]).filter((category) =>
        serviceAliases[category].some((alias) => alias.includes(normalized) || normalized.includes(alias)),
    );
}
