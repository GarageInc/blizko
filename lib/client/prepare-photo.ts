export const MAX_PHOTO_INPUT_BYTES = 25 * 1024 * 1024;
export const MAX_PHOTO_OUTPUT_BYTES = 8 * 1024 * 1024;
export const MAX_PHOTO_PIXELS = 40_000_000;
export interface PhotoUpload {
    clientId: string;
    original: File;
    prepared?: File;
    state: "queued" | "preparing" | "uploading" | "error";
    error?: string;
}
export interface PhotoDraftStore {
    generation: number;
    entries: Map<string, PhotoUpload[]>;
}

/** A completion may update an existing item, never recreate a removed or signed-out draft. */
export function updatePhotoDraft(store: PhotoDraftStore, key: string, generation: number, clientId: string, update: Partial<PhotoUpload> | null): boolean {
    if (store.generation !== generation) return false;
    const items = store.entries.get(key);
    if (!items?.some(item => item.clientId === clientId)) return false;
    const next = update === null
        ? items.filter(item => item.clientId !== clientId)
        : items.map(item => item.clientId === clientId ? { ...item, ...update, clientId: item.clientId, original: item.original } : item);
    if (next.length) store.entries.set(key, next);
    else store.entries.delete(key);
    return true;
}

export class PhotoPreparationError extends Error {
    code: string;
    constructor(code: string) { super(code); this.code = code; }
}
function checkAbort(signal?: AbortSignal) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}
const formats = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
function validateFile(file: File) {
    if (!file.size) throw new PhotoPreparationError("PHOTO_EMPTY");
    if (file.size > MAX_PHOTO_INPUT_BYTES) throw new PhotoPreparationError("PHOTO_INPUT_TOO_LARGE");
    if (file.type ? !formats.has(file.type.toLowerCase()) : !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new PhotoPreparationError("PHOTO_FORMAT");
}
export function photoDimensions(width: number, height: number) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height > MAX_PHOTO_PIXELS) throw new PhotoPreparationError("PHOTO_TOO_MANY_PIXELS");
    const scale = Math.min(1, 1600 / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
interface DecodedPhoto { source: CanvasImageSource; width: number; height: number; close: () => void }
async function decode(file: File, signal?: AbortSignal): Promise<DecodedPhoto> {
    if (typeof createImageBitmap === "function") {
        try {
            const bitmap = await createImageBitmap(file);
            if (signal?.aborted) { bitmap.close(); checkAbort(signal); }
            return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
        } catch (error) {
            checkAbort(signal);
            // Some browsers decode camera formats in <img> but not createImageBitmap.
            if (error instanceof PhotoPreparationError) throw error;
        }
    }
    checkAbort(signal);
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file), image = new Image();
        let settled = false;
        const detach = () => { image.onload = null; image.onerror = null; signal?.removeEventListener("abort", abort); };
        const close = () => { URL.revokeObjectURL(url); image.src = ""; };
        const fail = (error: Error) => { if (settled) return; settled = true; detach(); close(); reject(error); };
        const abort = () => fail(new DOMException("Aborted", "AbortError"));
        image.onload = () => { if (settled) return; settled = true; detach(); resolve({ source: image, width: image.naturalWidth, height: image.naturalHeight, close }); };
        image.onerror = () => fail(new PhotoPreparationError(/hei[cf]/i.test(file.type + file.name) ? "PHOTO_HEIC_UNSUPPORTED" : "PHOTO_DECODE_FAILED"));
        signal?.addEventListener("abort", abort, { once: true });
        image.src = url;
    });
}

/** Re-encode pixels only: no source EXIF, GPS tags or original metadata are copied. */
export async function preparePhoto(file: File, signal?: AbortSignal): Promise<File> {
    validateFile(file); checkAbort(signal);
    const decoded = await decode(file, signal);
    let canvas: HTMLCanvasElement | undefined;
    try {
        checkAbort(signal);
        const dimensions = photoDimensions(decoded.width, decoded.height);
        canvas = document.createElement("canvas");
        canvas.width = dimensions.width; canvas.height = dimensions.height;
        const context = canvas.getContext("2d");
        if (!context) throw new PhotoPreparationError("PHOTO_PREPARE_FAILED");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
        for (const quality of [.86, .72, .56, .4]) {
            checkAbort(signal);
            const blob = await new Promise<Blob | null>(resolve => canvas!.toBlob(resolve, "image/jpeg", quality));
            checkAbort(signal);
            if (!blob || blob.type !== "image/jpeg") throw new PhotoPreparationError("PHOTO_PREPARE_FAILED");
            if (blob.size > 0 && blob.size <= MAX_PHOTO_OUTPUT_BYTES) return new File([blob], "task-photo.jpg", { type: "image/jpeg", lastModified: file.lastModified });
        }
        throw new PhotoPreparationError("PHOTO_OUTPUT_TOO_LARGE");
    } finally {
        decoded.close();
        if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
}
