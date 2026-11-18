import * as Picker from "expo-image-picker";
import * as Documents from "expo-document-picker";
import * as Images from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as Crypto from "expo-crypto";
import { api, headers, origin } from "./api";
export async function chooseFile(photo = false) {
  if (photo) {
    const result = await Picker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (asset.width * asset.height > 40000000)
      throw new Error("IMAGE_TOO_LARGE");
    const converted = await Images.manipulateAsync(
      asset.uri,
      asset.width > 1600 ? [{ resize: { width: 1600 } }] : [],
      { compress: 0.8, format: Images.SaveFormat.JPEG },
    );
    return {
      uri: converted.uri,
      name: "photo.jpg",
      mime: "image/jpeg",
      id: Crypto.randomUUID(),
    };
  }
  const result = await Documents.getDocumentAsync({
    type: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    copyToCacheDirectory: true,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.name,
    mime: asset.mimeType || "application/octet-stream",
    id: Crypto.randomUUID(),
  };
}
export async function upload(
  path: string,
  file: NonNullable<Awaited<ReturnType<typeof chooseFile>>>,
) {
  const bytes = await new File(file.uri).bytes();
  if (bytes.length > 8 * 1024 * 1024) throw new Error("FILE_TOO_LARGE");
  const result = await api(path, {
    method: "POST",
    headers: {
      "Content-Type": file.mime,
      "X-File-Name": encodeURIComponent(file.name),
      "X-Client-Id": file.id,
    },
    body: bytes as unknown as BodyInit,
  });
  const cached = new File(file.uri);
  if (cached.exists && file.uri.startsWith(Paths.cache.uri)) cached.delete();
  return result;
}
export async function sharePrivate(path: string, extension = "json") {
  if (!path.startsWith("/api/")) throw new Error("INVALID_PATH");
  await api("/me");
  const response = await fetch(origin + path, {
    headers: headers(),
    credentials: "omit",
  });
  if (!response.ok) throw new Error("DOWNLOAD_FAILED");
  const file = new File(Paths.cache, `${Crypto.randomUUID()}.${extension}`);
  try {
    file.write(new Uint8Array(await response.arrayBuffer()));
    await Sharing.shareAsync(file.uri);
  } finally {
    if (file.exists) file.delete();
  }
}
