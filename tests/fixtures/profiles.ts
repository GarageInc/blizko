import type { Profile, Review } from "../../lib/server/contracts";
import type { Text } from "../../lib/client/i18n";
export const defaultCenter: [number, number] = [55.744, 37.59];
export function demoProfiles(t: Text): Profile[] {
    const names =
        t.brand === "близко"
            ? [
                  "Алексей Морозов",
                  "Дмитрий Соколов",
                  "Михаил Волков",
                  "Илья Кузнецов",
                  "Андрей Петров",
                  "Сергей Орлов",
              ]
            : [
                  "Alexey Morozov",
                  "Dmitry Sokolov",
                  "Mikhail Volkov",
                  "Ilya Kuznetsov",
                  "Andrey Petrov",
                  "Sergey Orlov",
              ];
    const categories = [
        "plumbing",
        "electrical",
        "handyman",
        "plumbing",
        "electrical",
        "handyman",
    ] as const;
    return names.map((name, i) => ({
        id: `demo-${i + 1}`,
        userId: `demo-user-${i + 1}`,
        name,
        category: categories[i],
        bio: t.sampleBio,
        priceFrom: [1200, 1500, 900, 1600, 1300, 1000][i],
        lat: [55.747, 55.739, 55.752, 55.731, 55.754, 55.742][i],
        lng: [37.582, 37.602, 37.611, 37.575, 37.568, 37.625][i],
        area: [
            t.sampleArea,
            t.sampleArea,
            t.sampleArea3,
            t.sampleArea,
            t.sampleArea2,
            t.sampleArea3,
        ][i],
        available: i !== 2 && i !== 4,
        rating: [4.9, 5, 4.8, 4.9, 4.7, 4.9][i],
        reviewCount: [48, 32, 67, 24, 19, 41][i],
        completedCount: [56, 38, 81, 30, 25, 46][i],
        avatarUrl: `/avatars/${i + 1}.svg`,
        promoted: false,
    }));
}
export function demoReviews(t: Text): Review[] {
    return [
        {
            id: "demo-review",
            authorName: t.sampleReviewName,
            rating: 5,
            comment: t.sampleReview,
            createdAt: "2026-11-08T12:00:00Z",
            taskTitle: t.exampleWork,
        },
    ];
}
