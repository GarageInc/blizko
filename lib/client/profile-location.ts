import type { Profile } from "../server/contracts";
// Browsing another area must never relocate an existing professional profile.
export function profileLocation(
    profile: Pick<Profile, "lat" | "lng"> | undefined,
    explicitLocation: [number, number] | null,
    searchCenter: [number, number],
) {
    if (explicitLocation)
        return { lat: explicitLocation[0], lng: explicitLocation[1] };
    if (profile) return { lat: profile.lat, lng: profile.lng };
    return { lat: searchCenter[0], lng: searchCenter[1] };
}
