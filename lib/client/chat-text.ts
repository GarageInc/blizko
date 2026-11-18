import type { Lang } from "./i18n";
import type { TaskStatus } from "../server/contracts";

export interface ChatPeer { id: string; name: string; avatarUrl: string | null }
export interface ChatAttachment { id: string; name: string; mime: string; size: number; url: string }
export interface ChatMessage { kind?:string;quoteId?:string|null; id: string; senderId: string; senderName: string; body: string; createdAt: string; attachments: ChatAttachment[] }
export interface ChatQuote { id: string; proId: string; labor: number; materials: number; travel: number; soloTravelFee: number | null; scope: string; appointmentAt: string; createdAt: string }
export interface ChatThread { taskId: string; proId: string; title: string; status: TaskStatus; peer: ChatPeer; lastMessage: { kind?:string;quoteId?:string|null; body: string; createdAt: string; senderId: string } | null; unread: number }
export interface ChatDetail {
    task: { id: string; title: string; status: TaskStatus; customerId: string; proId: string | null; visitId?: string | null };
    peer: ChatPeer;
    canWrite: boolean;
    canQuote: boolean;
    canAccept: boolean;
    messages: ChatMessage[];
    hasMore: boolean;
    quotes: ChatQuote[];
    acceptedQuoteId: string | null;
    visit?: { startsAt: string; endsAt: string; individualPrice: number; sharedPrice: number } | null;
}

const ru = {
    inbox: "Сообщения", inboxHint: "Все договорённости — рядом с заданием", emptyInbox: "Здесь появятся ваши диалоги", emptyInboxHint: "Обсудите работу с мастером в задании. Переписку видят только её участники.",
    private: "Приватный чат", noMessages: "Начните с деталей", noMessagesHint: "Опишите задачу, приложите фото или уточните удобное время.",
    loading: "Загружаем переписку…", retry: "Повторить", reload: "Обновить", offline: "Нет подключения. Черновик останется здесь, пока открыто приложение.",
    loadError: "Не удалось обновить переписку.", sendError: "Отправка не подтверждена. Повторите — сообщение не продублируется.", uploadError: "Файл не загрузился", actionError: "Не удалось сохранить изменения. Повторите попытку.",
    placeholder: "Сообщение…", send: "Отправить", sending: "Отправляем…", attach: "Добавить фото или чек", remove: "Убрать файл", uploading: "Загружаем…", uploaded: "Готово", file: "Вложение", openFile: "Открыть файл", attachmentOnly: "Фото или документ",
    fileHelp: "JPEG, PNG, WebP, PDF · до 8 МиБ · до 4 файлов", invalidFile: "Выберите JPEG, PNG, WebP или PDF до 8 МиБ.", tooMany: "К сообщению можно прикрепить до 4 файлов.",
    readOnly: "Этот чат доступен только для чтения.", older: "Ранние сообщения", newMessages: "К новым сообщениям", you: "Вы", unread: "непрочитанных", today: "Сегодня",
    quote: "Смета", newQuote: "Предложить смету", closeQuote: "Закрыть смету", scope: "Что входит в работу", scopeHint: "Объём работ и договорённости", labor: "Работа", materials: "Материалы", travel: "Выезд", soloTravel: "Выезд отдельно", appointment: "Дата и время визита", total: "Итого", rubles: "₽", propose: "Отправить смету", accept: "Подтвердить", accepted: "Согласовано", pending: "На согласовании", quoteHelp: "Клиент подтверждает стоимость и время. Оплата через сервис не списывается.", quoteInvalid: "Укажите состав работ, дату и целые суммы от 0 до 10 000 000 ₽.", confirmNote: "Подтверждая смету, вы соглашаетесь с объёмом работ, стоимостью и временем визита.",
    visitWindow: "Окно попутного визита", closed: "Закрыто", task: "Задание", privateHint: "Фото, чеки и сообщения доступны только участникам этого чата.",
};
const en: typeof ru = {
    inbox: "Messages", inboxHint: "Every agreement, connected to its task", emptyInbox: "Your conversations will appear here", emptyInboxHint: "Discuss the work with a professional in a task. Only participants can see the conversation.",
    private: "Private chat", noMessages: "Start with the details", noMessagesHint: "Describe the job, attach a photo or agree on a convenient time.",
    loading: "Loading conversation…", retry: "Retry", reload: "Refresh", offline: "You're offline. Your draft stays here while the app is open.",
    loadError: "Couldn't refresh the conversation.", sendError: "Sending wasn't confirmed. Retry safely without duplicating the message.", uploadError: "Upload failed", actionError: "Couldn't save the changes. Please try again.",
    placeholder: "Message…", send: "Send", sending: "Sending…", attach: "Add a photo or receipt", remove: "Remove file", uploading: "Uploading…", uploaded: "Ready", file: "Attachment", openFile: "Open file", attachmentOnly: "Photo or document",
    fileHelp: "JPEG, PNG, WebP, PDF · up to 8 MiB · 4 files", invalidFile: "Choose a JPEG, PNG, WebP or PDF file up to 8 MiB.", tooMany: "You can attach up to 4 files per message.",
    readOnly: "This conversation is read-only.", older: "Earlier messages", newMessages: "Go to new messages", you: "You", unread: "unread", today: "Today",
    quote: "Estimate", newQuote: "Propose an estimate", closeQuote: "Close estimate", scope: "Scope of work", scopeHint: "Work included and agreed details", labor: "Labour", materials: "Materials", travel: "Travel", soloTravel: "Separate visit", appointment: "Visit date and time", total: "Total", rubles: "₽", propose: "Send estimate", accept: "Confirm", accepted: "Agreed", pending: "Awaiting agreement", quoteHelp: "The customer confirms the price and time. No payment is collected through the service.", quoteInvalid: "Enter the scope, date and whole amounts from 0 to 10,000,000 ₽.", confirmNote: "Confirming means agreeing to the scope, price and visit time.",
    visitWindow: "Shared visit window", closed: "Closed", task: "Task", privateHint: "Photos, receipts and messages are only available to this chat's participants.",
};
const de: typeof ru = {
    inbox: "Nachrichten", inboxHint: "Alle Absprachen direkt beim Auftrag", emptyInbox: "Hier erscheinen Ihre Gespräche", emptyInboxHint: "Besprechen Sie die Arbeit mit einem Profi im Auftrag. Nur die Beteiligten sehen den Chat.",
    private: "Privater Chat", noMessages: "Beginnen Sie mit den Details", noMessagesHint: "Beschreiben Sie die Arbeit, fügen Sie ein Foto hinzu oder vereinbaren Sie einen Termin.",
    loading: "Gespräch wird geladen…", retry: "Erneut versuchen", reload: "Aktualisieren", offline: "Keine Verbindung. Ihr Entwurf bleibt erhalten, solange die App geöffnet ist.",
    loadError: "Das Gespräch konnte nicht aktualisiert werden.", sendError: "Versand nicht bestätigt. Erneut versuchen erzeugt keine doppelte Nachricht.", uploadError: "Upload fehlgeschlagen", actionError: "Änderungen konnten nicht gespeichert werden. Bitte erneut versuchen.",
    placeholder: "Nachricht…", send: "Senden", sending: "Wird gesendet…", attach: "Foto oder Beleg hinzufügen", remove: "Datei entfernen", uploading: "Wird hochgeladen…", uploaded: "Bereit", file: "Anhang", openFile: "Datei öffnen", attachmentOnly: "Foto oder Dokument",
    fileHelp: "JPEG, PNG, WebP, PDF · bis 8 MiB · 4 Dateien", invalidFile: "Wählen Sie JPEG, PNG, WebP oder PDF mit höchstens 8 MiB.", tooMany: "Pro Nachricht sind bis zu 4 Dateien möglich.",
    readOnly: "Dieses Gespräch ist schreibgeschützt.", older: "Ältere Nachrichten", newMessages: "Zu neuen Nachrichten", you: "Sie", unread: "ungelesen", today: "Heute",
    quote: "Kostenvoranschlag", newQuote: "Kosten vorschlagen", closeQuote: "Kostenvoranschlag schließen", scope: "Leistungsumfang", scopeHint: "Enthaltene Arbeiten und Absprachen", labor: "Arbeit", materials: "Material", travel: "Anfahrt", soloTravel: "Separate Anfahrt", appointment: "Datum und Uhrzeit des Besuchs", total: "Gesamt", rubles: "₽", propose: "Kostenvoranschlag senden", accept: "Bestätigen", accepted: "Vereinbart", pending: "Zur Bestätigung", quoteHelp: "Der Kunde bestätigt Preis und Termin. Über den Dienst wird kein Geld abgebucht.", quoteInvalid: "Geben Sie Umfang, Datum und ganze Beträge zwischen 0 und 10.000.000 ₽ an.", confirmNote: "Mit der Bestätigung stimmen Sie Umfang, Preis und Besuchstermin zu.",
    visitWindow: "Zeitfenster des gemeinsamen Besuchs", closed: "Geschlossen", task: "Auftrag", privateHint: "Fotos, Belege und Nachrichten sind nur für die Beteiligten dieses Chats zugänglich.",
};
export const chatWords: Record<Lang, typeof ru> = { ru, en, de };

export interface ChatDraftUpload { key: string; file: File; state: "uploading" | "ready" | "error"; attachment?: ChatAttachment; error?: string }
export interface ChatOutgoing { clientId: string; body: string; attachmentIds: string[] }
export interface ChatDraft { body: string; uploads: ChatDraftUpload[]; pendingSend: ChatOutgoing | null; quote?: Record<string,string>; pendingQuote?: {endpoint:string;payload:Record<string,unknown>} | null }
export function chatErrorText(code: string, lang: Lang, fallback: string): string {
    const errors: Record<Lang, Record<string, string>> = {
        ru: {
            MESSAGE_NOT_SENT: "Сообщение не отправлено. Проверьте вложения или повторите позже.",
            UPLOAD_LIMIT_REACHED: "Лимит загрузок исчерпан. Попробуйте позже.",
            UNSUPPORTED_FILE: "Формат файла не поддерживается. Выберите JPEG, PNG, WebP или PDF.",
            FILE_TOO_LARGE: "Файл больше 8 МиБ. Выберите файл поменьше.",
            INVALID_QUOTE: "Дата должна попадать в окно попутного визита, а выезд — стоить не дороже отдельного.",
            INVALID_INPUT: "Проверьте заполненные поля. Для сметы: описание от 5 символов и будущая дата в пределах 90 дней.",
            INVALID_STATE: "Условия задания изменились. Обновите чат.",
            STORAGE_UNAVAILABLE: "Загрузка файлов временно недоступна. Текст можно отправить отдельно.",
        },
        en: {
            MESSAGE_NOT_SENT: "The message wasn't sent. Check the attachments or try again later.",
            UPLOAD_LIMIT_REACHED: "The upload limit has been reached. Try again later.",
            UNSUPPORTED_FILE: "Unsupported file. Choose JPEG, PNG, WebP or PDF.",
            FILE_TOO_LARGE: "The file exceeds 8 MiB. Choose a smaller file.",
            INVALID_QUOTE: "Choose a time within the shared visit window and a travel price no higher than a separate visit.",
            INVALID_INPUT: "Check the fields. Estimates need at least 5 characters of scope and a future date within 90 days.",
            INVALID_STATE: "The task has changed. Refresh the conversation.",
            STORAGE_UNAVAILABLE: "File uploads are temporarily unavailable. You can send text separately.",
        },
        de: {
            MESSAGE_NOT_SENT: "Die Nachricht wurde nicht gesendet. Prüfen Sie die Anhänge oder versuchen Sie es später erneut.",
            UPLOAD_LIMIT_REACHED: "Das Upload-Limit ist erreicht. Versuchen Sie es später erneut.",
            UNSUPPORTED_FILE: "Dateiformat nicht unterstützt. Wählen Sie JPEG, PNG, WebP oder PDF.",
            FILE_TOO_LARGE: "Die Datei ist größer als 8 MiB. Wählen Sie eine kleinere Datei.",
            INVALID_QUOTE: "Der Termin muss im gemeinsamen Besuchsfenster liegen und die Anfahrt darf nicht mehr als separat kosten.",
            INVALID_INPUT: "Prüfen Sie die Felder. Mindestens 5 Zeichen Leistungsumfang und ein zukünftiger Termin innerhalb von 90 Tagen sind erforderlich.",
            INVALID_STATE: "Der Auftrag hat sich geändert. Aktualisieren Sie das Gespräch.",
            STORAGE_UNAVAILABLE: "Datei-Uploads sind vorübergehend nicht verfügbar. Text können Sie separat senden.",
        },
    };
    return errors[lang][code] || fallback;
}

export function chatEventText(kind:string|undefined,lang:Lang):string {const words:Record<Lang,Record<string,string>>={ru:{bid_updated:"Мастер изменил отклик",bid_withdrawn:"Мастер отозвал отклик",task_assigned:"Мастер выбран",completion_requested:"Мастер просит подтвердить выполнение",task_completed:"Заказ завершён",task_disputed:"Открыт спор по заказу",quote:"Новая смета",quote_accepted:"Смета подтверждена",task_cancelled:"Заказ отменён",task_replaced:"Создан новый заказ для поиска другого мастера"},en:{bid_updated:"Professional updated the bid",bid_withdrawn:"Professional withdrew the bid",task_assigned:"Professional selected",completion_requested:"Professional requested completion confirmation",task_completed:"Task completed",task_disputed:"A dispute was opened",quote:"New quote",quote_accepted:"Quote accepted",task_cancelled:"Task cancelled",task_replaced:"A new task was created to find another professional"},de:{bid_updated:"Angebot geändert",bid_withdrawn:"Angebot zurückgezogen",task_assigned:"Fachkraft ausgewählt",completion_requested:"Bestätigung der Ausführung angefragt",task_completed:"Auftrag abgeschlossen",task_disputed:"Streitfall eröffnet",quote:"Neuer Kostenvoranschlag",quote_accepted:"Kostenvoranschlag bestätigt",task_cancelled:"Auftrag storniert",task_replaced:"Ein neuer Auftrag zur Fachkraftsuche wurde erstellt"}};return kind?words[lang][kind]||"":"";}
