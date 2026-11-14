import type { Profile } from "../server/contracts";
export function groupProfilesByLocation(profiles: Profile[]): Profile[][] {
    const groups = new Map<string, Profile[]>();
    for (const profile of profiles) {
        const key = `${profile.lat},${profile.lng}`;
        const group = groups.get(key);
        if (group) group.push(profile);
        else groups.set(key, [profile]);
    }
    return [...groups.values()];
}
