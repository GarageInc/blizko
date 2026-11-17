export default {
  expo: {
    name: "Близко",
    slug: "blizko-native",
    scheme: "blizko",
    version: "0.1.0",
    orientation: "default",
    userInterfaceStyle: "light",
    icon: "./assets/icon.png",
    ios: {
      bundleIdentifier: "app.blizko.mobile",
      supportsTablet: true,
      infoPlist: { ITSAppUsesNonExemptEncryption: false },
    },
    android: {
      package: "app.blizko.mobile",
      config: {
        googleMaps: { apiKey: process.env.EXPO_PUBLIC_ANDROID_MAPS_KEY || "" },
      },
    },
    plugins: [
      "expo-secure-store",
      "expo-web-browser",
      [
        "expo-location",
        {
          locationWhenInUsePermission:
            "Use your approximate location to find nearby professionals.",
        },
      ],
      [
        "expo-image-picker",
        {
          photosPermission: "Choose a photo to attach to your task.",
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
    ],
    extra: { apiOrigin: process.env.EXPO_PUBLIC_API_URL },
  },
};
