export type Category = "plumbing" | "electrical" | "handyman";
export type TaskStatus = "open" | "assigned" | "completion_requested" | "completed" | "cancelled" | "disputed";
export interface User { id: string; name: string; role: "customer" | "pro"; avatarUrl: string | null }
export interface Profile { availabilityUpdatedAt?:string|null; serviceRadiusKm?:number; id: string; userId: string; name: string; category: Category; bio: string; priceFrom: number; lat: number; lng: number; area: string; available: boolean; rating: number; reviewCount: number; completedCount: number; avatarUrl: string | null; promoted: boolean; distanceKm?: number; anonymous?: boolean; hidden?: boolean; demonstration?: boolean }
export interface Task { revision:number; id: string; customerId: string; proId: string | null; title: string; description: string; category: Category; lat: number; lng: number; area: string; budget: number | null; status: TaskStatus; createdAt: string; reservationExpiresAt?: string | null; replacementTaskId?: string | null; replacesTaskId?: string | null; preferredTime?: string | null; visitId?: string | null; acceptedQuoteId?: string | null; invitedProId?: string | null }
export interface Bid { revision:number;withdrawnAt:string|null; id: string; proId: string; proName: string; price: number | null; message: string; createdAt: string }
export interface Message { kind?: string; quoteId?: string | null; id: string; senderId: string; senderName: string; body: string; createdAt: string }
export interface Review { id: string; authorName: string; rating: number; comment: string; createdAt: string; taskTitle: string }
export interface AuthProvider { id: "yandex" | "vk" | "google" | "x"; name: string; available: boolean; url: string }
export interface Neighborhood { nearbyPros: number; openTasks: number; radiusKm: number; category: Category }
export interface AdminAccount extends User { createdAt: string; providers: string[]; googleEmail: string | null; hasProfile: boolean; profileHidden: boolean }
