"use client";
import Image from "next/image";
import { useCallback, useLayoutEffect, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../lib/client/api";
import { preparePhoto, PhotoPreparationError, updatePhotoDraft, type PhotoDraftStore, type PhotoUpload } from "../lib/client/prepare-photo";
import type { User } from "../lib/server/contracts";
import type { Lang } from "../lib/client/i18n";
import "./pilot-support.css";
export type { PhotoDraftStore, PhotoUpload } from "../lib/client/prepare-photo";
interface Photo { id: string; name: string; mime: string; size: number; url: string }
interface Props { taskId: string; user: User | null; lang: Lang; canUpload: boolean; store: PhotoDraftStore; onChanged?: () => void; onDraftChange?: () => void }
const words = {
    ru: { title: "Фотографии задачи", add: "Добавить фотографии", hint: "До 6 фото, исходник до 25 МиБ и 40 Мп. Подготовим JPEG до 1600 пикселей без метаданных камеры. Фото увидят подходящие исполнители до отклика. Не снимайте документы, точный адрес и личные данные.", empty: "Фотографий пока нет.", retry: "Повторить", preparing: "Подготавливаем…", uploading: "Загружаем…", queued: "В очереди", remove: "Удалить фото", removeDraft: "Убрать из очереди", confirm: "Удалить эту фотографию?", error: "Не удалось загрузить фото. Повторите отправку — используется тот же файл и номер операции.", loadError: "Не удалось обновить фотографии.", login: "Фотографии доступны после входа.", inputLarge: "Исходник больше 25 МиБ. Выберите фото меньшего размера.", pixels: "Фото больше 40 Мп. Уменьшите разрешение и выберите его заново.", format: "Выберите JPEG, PNG, WebP, HEIC или HEIF.", heic: "Этот браузер не открыл HEIC/HEIF. Экспортируйте фото как JPEG или выберите формат «Наиболее совместимый» в настройках камеры.", decode: "Не удалось открыть фото. Сохраните его как JPEG и выберите заново.", prepareError: "Не удалось подготовить JPEG до 8 МиБ. Выберите другое фото.", interrupted: "Отправка прервана. Файл сохранён в очереди — можно повторить.", limit: "Можно добавить до 6 фотографий. Удалите лишнее из очереди или задания.", locked: "Добавлять фотографии можно, пока задание открыто. Неотправленные файлы остались в очереди.", expired: "Загрузка истекла. Уберите файл из очереди и выберите его снова.", rejected: "Сервер отклонил фото. Проверьте состояние задания и выбранный файл.", queue: "Очередь фотографий" },
    en: { title: "Task photos", add: "Add photos", hint: "Up to 6 photos; originals up to 25 MiB and 40 MP. We prepare a JPEG up to 1600 pixels without camera metadata. Professionals can view photos before replying. Avoid documents, exact addresses and personal details.", empty: "No photos yet.", retry: "Retry", preparing: "Preparing…", uploading: "Uploading…", queued: "Queued", remove: "Delete photo", removeDraft: "Remove from queue", confirm: "Delete this photo?", error: "Upload was not confirmed. Retry uses the same file and operation ID.", loadError: "Could not refresh photos.", login: "Sign in to view photos.", inputLarge: "The original exceeds 25 MiB. Choose a smaller photo.", pixels: "The photo exceeds 40 MP. Reduce its resolution and choose it again.", format: "Choose JPEG, PNG, WebP, HEIC or HEIF.", heic: "This browser could not open HEIC/HEIF. Export the photo as JPEG or choose Most Compatible in camera settings.", decode: "Could not open the photo. Save it as JPEG and choose it again.", prepareError: "Could not prepare a JPEG below 8 MiB. Choose another photo.", interrupted: "Upload interrupted. The file remains in the queue and can be retried.", limit: "You can add up to 6 photos. Remove an extra photo from the queue or task.", locked: "Photos can be added while the task is open. Unsent files remain in the queue.", expired: "The upload expired. Remove it from the queue and choose the file again.", rejected: "The server rejected the photo. Check the task status and selected file.", queue: "Photo queue" },
    de: { title: "Fotos zum Auftrag", add: "Fotos hinzufügen", hint: "Bis zu 6 Fotos; Originale bis 25 MiB und 40 MP. Wir erstellen JPEGs bis 1600 Pixel ohne Kamerametadaten. Fachkräfte sehen Fotos vor der Antwort. Keine Dokumente, genauen Adressen oder persönlichen Daten aufnehmen.", empty: "Noch keine Fotos.", retry: "Erneut versuchen", preparing: "Wird vorbereitet…", uploading: "Wird hochgeladen…", queued: "In der Warteschlange", remove: "Foto löschen", removeDraft: "Aus Warteschlange entfernen", confirm: "Dieses Foto löschen?", error: "Upload nicht bestätigt. Ein erneuter Versuch verwendet dieselbe Datei und Vorgangsnummer.", loadError: "Fotos konnten nicht aktualisiert werden.", login: "Zum Anzeigen der Fotos anmelden.", inputLarge: "Das Original ist größer als 25 MiB. Wählen Sie ein kleineres Foto.", pixels: "Das Foto hat mehr als 40 MP. Verringern Sie die Auflösung und wählen Sie es erneut.", format: "Wählen Sie JPEG, PNG, WebP, HEIC oder HEIF.", heic: "Dieser Browser konnte HEIC/HEIF nicht öffnen. Exportieren Sie das Foto als JPEG oder wählen Sie Höchste Kompatibilität in den Kameraeinstellungen.", decode: "Das Foto konnte nicht geöffnet werden. Speichern Sie es als JPEG und wählen Sie es erneut.", prepareError: "JPEG unter 8 MiB konnte nicht erstellt werden. Wählen Sie ein anderes Foto.", interrupted: "Upload unterbrochen. Die Datei bleibt für einen erneuten Versuch in der Warteschlange.", limit: "Bis zu 6 Fotos sind möglich. Entfernen Sie ein Foto aus der Warteschlange oder dem Auftrag.", locked: "Fotos können bei offenen Aufträgen hinzugefügt werden. Nicht gesendete Dateien bleiben in der Warteschlange.", expired: "Der Upload ist abgelaufen. Entfernen Sie ihn und wählen Sie die Datei erneut.", rejected: "Der Server hat das Foto abgelehnt. Prüfen Sie den Auftragsstatus und die Datei.", queue: "Foto-Warteschlange" },
};
export default function TaskPhotos(props: Props) {
    return <PhotoSession key={`${props.user?.id || "guest"}:${props.taskId}:${props.store.generation}`} {...props} />;
}
function PhotoSession({ taskId, user, lang, canUpload, store, onChanged, onDraftChange }: Props) {
    const w = words[lang], key = `${user?.id || "guest"}:${taskId}`;
    const [generation] = useState(store.generation);
    const [photos, setPhotos] = useState<Photo[]>([]), [error, setError] = useState("");
    const [, rerender] = useState(0);
    const uploads = store.entries.get(key) || [];
    const busy = uploads.some(item => item.state !== "error");
    const alive = useRef(false), running = useRef(false);
    const controllers = useRef(new Map<string, AbortController>());
    const input = useRef<HTMLInputElement>(null);
    const changed = useRef(onChanged), draftChanged = useRef(onDraftChange), uploadAllowed = useRef(canUpload);
    useLayoutEffect(() => { changed.current = onChanged; draftChanged.current = onDraftChange; uploadAllowed.current = canUpload; }, [onChanged, onDraftChange, canUpload]);
    const refresh = useRef<() => void>(() => {});
    const current = useCallback(() => alive.current && store.generation === generation, [store, generation]);
    const notifyDraft = useCallback(() => { if (current()) { rerender(value => value + 1); draftChanged.current?.(); } }, [current]);
    function update(clientId: string, patch: Partial<PhotoUpload> | null) {
        if (!current() || !updatePhotoDraft(store, key, generation, clientId, patch)) return false;
        notifyDraft(); return true;
    }
    useEffect(() => {
        alive.current = true;
        const activeControllers = controllers.current;
        let active = false;
        const controller = new AbortController();
        for (const item of store.entries.get(key) || []) {
            if (item.state !== "error") updatePhotoDraft(store, key, generation, item.clientId, { state: "error", error: "PHOTO_INTERRUPTED" });
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Recover interrupted external upload queue on mount, then notify subscribers of the reconciled state.
        notifyDraft();
        const load = async () => {
            if (!user || !current() || active || document.visibilityState !== "visible" || !navigator.onLine) return;
            active = true;
            try {
                const response = await api<{ photos: Photo[] }>(`/tasks/${encodeURIComponent(taskId)}/photos`, { signal: controller.signal });
                if (current() && !controller.signal.aborted) { setPhotos(response.photos); setError(""); }
            } catch { if (current() && !controller.signal.aborted) setError("PHOTO_LOAD_FAILED"); }
            finally { active = false; }
        };
        refresh.current = () => void load();
        void load();
        const timer = setInterval(() => void load(), 30_000);
        const visible = () => { if (document.visibilityState === "visible") void load(); };
        document.addEventListener("visibilitychange", visible); window.addEventListener("online", visible);
        return () => {
            alive.current = false; controller.abort(); clearInterval(timer);
            document.removeEventListener("visibilitychange", visible); window.removeEventListener("online", visible);
            for (const request of activeControllers.values()) request.abort();
            let touched = false;
            for (const item of store.entries.get(key) || []) {
                if (item.state !== "error") touched = updatePhotoDraft(store, key, generation, item.clientId, { state: "error", error: "PHOTO_INTERRUPTED" }) || touched;
            }
            if (touched) draftChanged.current?.();
        };
    }, [taskId, user, store, generation, key, current, notifyDraft]);
    useEffect(() => {
        if (canUpload) return;
        for (const controller of controllers.current.values()) controller.abort();
    }, [canUpload]);
    useEffect(() => {
        if (!uploads.length) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
        window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
    }, [uploads.length]);
    function errorText(code?: string) {
        if (code === "PHOTO_INPUT_TOO_LARGE") return w.inputLarge;
        if (code === "PHOTO_TOO_MANY_PIXELS") return w.pixels;
        if (code === "PHOTO_FORMAT") return w.format;
        if (code === "PHOTO_HEIC_UNSUPPORTED") return w.heic;
        if (code === "PHOTO_DECODE_FAILED" || code === "PHOTO_EMPTY") return w.decode;
        if (code === "PHOTO_OUTPUT_TOO_LARGE" || code === "PHOTO_PREPARE_FAILED") return w.prepareError;
        if (code === "PHOTO_INTERRUPTED") return w.interrupted;
        if (code === "PHOTO_LIMIT") return w.limit;
        if (code === "PHOTO_LOAD_FAILED") return w.loadError;
        if (code === "UPLOAD_EXPIRED") return w.expired;
        if (["INVALID_STATE", "AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND", "IDEMPOTENCY_CONFLICT", "PHOTO_LIMIT_REACHED"].includes(code || "")) return w.rejected;
        return w.error;
    }
    async function process(ids: string[]) {
        if (running.current || !current() || !uploadAllowed.current) return;
        running.current = true;
        try {
            for (const clientId of ids) {
                if (!current() || !uploadAllowed.current) break;
                let item = store.entries.get(key)?.find(entry => entry.clientId === clientId);
                if (!item) continue;
                const controller = new AbortController(); controllers.current.set(clientId, controller);
                try {
                    if (!item.prepared) {
                        update(clientId, { state: "preparing", error: undefined });
                        const prepared = await preparePhoto(item.original, controller.signal);
                        if (!update(clientId, { prepared, state: "queued" })) continue;
                    }
                    item = store.entries.get(key)?.find(entry => entry.clientId === clientId);
                    if (!current() || !item?.prepared || controller.signal.aborted) continue;
                    if (!navigator.onLine) throw new ApiError("NETWORK_ERROR");
                    update(clientId, { state: "uploading", error: undefined });
                    const file = item.prepared;
                    const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/photos`, {
                        method: "POST", signal: controller.signal, credentials: "same-origin",
                        headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name), "X-Client-Id": clientId }, body: file,
                    });
                    if (!response.ok) {
                        const failure = await response.json().catch(() => null) as { error?: { code?: string } } | null;
                        throw new ApiError(failure?.error?.code || "UPLOAD_FAILED", response.status);
                    }
                    const data = await response.json() as { photo: Photo };
                    if (!current() || controller.signal.aborted) continue;
                    setPhotos(previous => [...previous.filter(photo => photo.id !== data.photo.id), data.photo]);
                    update(clientId, null); changed.current?.();
                } catch (failure) {
                    const code = controller.signal.aborted ? "PHOTO_INTERRUPTED" : failure instanceof PhotoPreparationError || failure instanceof ApiError ? failure.code : "NETWORK_ERROR";
                    update(clientId, { state: "error", error: code });
                } finally { controllers.current.delete(clientId); }
            }
        } finally {
            running.current = false;
            if (current()) {
                for (const item of store.entries.get(key) || []) if (item.state !== "error") update(item.clientId, { state: "error", error: "PHOTO_INTERRUPTED" });
            }
        }
    }
    function choose(files: FileList | null) {
        if (!files || !user || !current() || running.current || !canUpload) return;
        const existing = store.entries.get(key) || [];
        if (photos.length + existing.length + files.length > 6) { setError("PHOTO_LIMIT"); return; }
        const items: PhotoUpload[] = Array.from(files, original => ({ original, clientId: crypto.randomUUID(), state: "queued" }));
        // Persist originals and UUIDs synchronously, before the first decode or upload can yield.
        store.entries.set(key, [...existing, ...items]); notifyDraft(); setError(""); void process(items.map(item => item.clientId));
    }
    async function remove(photo: Photo) {
        if (!window.confirm(w.confirm)) return;
        const controller = new AbortController(); controllers.current.set(`delete:${photo.id}`, controller);
        try {
            await api(`/task-photos/${encodeURIComponent(photo.id)}`, { method: "DELETE", body: "{}", signal: controller.signal });
            if (current()) { setPhotos(previous => previous.filter(item => item.id !== photo.id)); changed.current?.(); }
        } catch { if (current() && !controller.signal.aborted) setError("PHOTO_LOAD_FAILED"); }
        finally { controllers.current.delete(`delete:${photo.id}`); }
    }
    return <section className="task-photos"><h3>{w.title}</h3>{!user ? <p>{w.login}</p> : <>
        <p className="small muted">{canUpload ? w.hint : !photos.length ? w.empty : ""}</p>
        <div className="task-photo-grid">{photos.map(photo => <figure key={photo.id}><a href={`/api/task-photos/${encodeURIComponent(photo.id)}`} target="_blank" rel="noopener noreferrer"><Image unoptimized src={`/api/task-photos/${encodeURIComponent(photo.id)}`} alt={photo.name} width={240} height={180} loading="lazy" /></a>{canUpload && <button type="button" onClick={() => void remove(photo)}>{w.remove}</button>}</figure>)}</div>
        {canUpload && <><input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={event => { choose(event.target.files); event.target.value = ""; }} /><button type="button" className="outline-button" disabled={busy || photos.length + uploads.length >= 6} onClick={() => input.current?.click()}>{busy ? w.uploading : w.add}</button></>}
        {uploads.length > 0 && <ul className="bz-upload-list" aria-label={w.queue}>{uploads.map(item => <li key={item.clientId}><div style={{ minWidth: 0, overflowWrap: "anywhere" }}><strong>{item.original.name}</strong><p role={item.state === "error" ? "alert" : "status"}>{item.state === "error" ? errorText(item.error) : item.state === "preparing" ? w.preparing : item.state === "uploading" ? w.uploading : w.queued}</p></div><div>{item.state === "error" && canUpload && <button type="button" className="text-button" disabled={busy} onClick={() => void process([item.clientId])}>{w.retry}</button>}<button type="button" className="text-button" onClick={() => { controllers.current.get(item.clientId)?.abort(); update(item.clientId, null); refresh.current(); }}>{w.removeDraft}</button></div></li>)}</ul>}
        {uploads.length > 0 && !canUpload && <p className="small muted">{w.locked}</p>}
        {error && <p role="alert" className="pilot-error">{errorText(error)}</p>}
    </>}</section>;
}
