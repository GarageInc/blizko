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

// Bound marker count for loaded pages while keeping every profile selectable.
export function clusterProfiles(profiles:Profile[],maximum=200):Profile[][]{
    if(!Number.isInteger(maximum)||maximum<1)throw new RangeError('Invalid cluster limit');
    let groups=groupProfilesByLocation(profiles);let cell=0.01;
    while(groups.length>maximum){
        const buckets=new Map<string,Profile[]>();
        for(const profile of profiles){const key=`${Math.floor((profile.lat+90)/cell)},${Math.floor((profile.lng+180)/cell)}`;const bucket=buckets.get(key);if(bucket)bucket.push(profile);else buckets.set(key,[profile]);}
        groups=[...buckets.values()];cell*=2;
    }
    return groups;
}
