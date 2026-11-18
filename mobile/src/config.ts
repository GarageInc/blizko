export const origin = (
  process.env.EXPO_PUBLIC_API_URL ||
  "https://blizko-garageinc.givinghotel8.chatgpt.site"
).replace(/\/$/, "");
if (!/^https:\/\/[^/?#]+$/.test(origin))
  throw new Error("HTTPS_API_ORIGIN_REQUIRED");
