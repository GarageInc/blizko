import type { Lang } from "./i18n";
const ru = {
    loginUnavailable:
        "Вход временно недоступен. Картой и фильтрами можно пользоваться без регистрации.",
    confirmedShort: "Есть работы",
    guestTitle: "Мастера без регистрации",
    guestNote:
        "Сравнивайте цены и отзывы. Имена и фотографии откроются после входа.",
    anonymous: "Мастер",
    guestArea: "Примерный район работы",
    unlock: "Войти и посмотреть мастера",
    invite: "Предложить задание",
    invited: "Личное приглашение",
    inviteNote:
        "Задание увидит только выбранный мастер. Он предложит цену — вы решите, подходит ли она.",
    publicInstead: "Найти любого подходящего мастера",
    share: "Поделиться",
    copied: "Ссылка скопирована",
    copyFailed: "Скопируйте адрес страницы из браузера",
    searchHelp: "Что нужно сделать и кто поможет рядом",
    skip: "Перейти к содержанию",
    draft: "Начатое задание сохранено, пока открыта эта вкладка",
    newTask: "Новое задание",
    next: "Что дальше",
    waiting:
        "Мастера увидят задание и предложат помощь. Выберите подходящий отклик ниже.",
    waitingInvite:
        "Вы отправили приглашение мастеру. Его предложение появится здесь.",
    offerHelp:
        "Напишите, как поможете, и предложите цену. Заказчик выберет исполнителя.",
    agree: "Обсудите время, итоговую цену и адрес в переписке ниже.",
    finish: "После выполнения нажмите «Работа выполнена». Заказчик подтвердит результат.",
    confirm:
        "Проверьте результат. Если всё готово, подтвердите выполнение и оставьте отзыв.",
    waitConfirm:
        "Заказчику отправлен запрос. Дождитесь подтверждения результата.",
    done: "Задание завершено. Спасибо, что помогаете соседям выбирать.",
    reviewNext:
        "Работа завершена. Поделитесь впечатлением — это поможет другим заказчикам.",
    stopped:
        "Задание остановлено. Оператор сможет вернуть его в работу или отменить.",
    cancelled: "Задание отменено. При необходимости создайте новое.",
    startProfile: "Сначала расскажите о своих услугах",
    startProfileNote:
        "Заполните профиль один раз: чем занимаетесь, в каком районе и сколько стоит работа.",
    createProfile: "Заполнить профиль",
    allTasks: "Все услуги",
    activeTasks: "Текущие",
    pastTasks: "Завершённые",
    allStatuses: "Все задания",
    emptyActive: "Сейчас нет текущих заданий",
    emptyPast: "Пока нет завершённых заданий",
    refreshHint:
        "Отклики и сообщения обновляются автоматически, пока открыт экран.",
    localReset: "Следующие бесплатные отклики",
    saveProfile: "Сохранить профиль",
    back: "Назад",
    changeArea: "Изменить район",
    titleExample: "Например, заменить кухонный смеситель",
    descriptionExample: "Что нужно сделать, что уже есть и когда вам удобно?",
    detailsHidden:
        "Имена, фотографии, тексты отзывов и личные сведения доступны после входа.",
    discard: "Закрыть без сохранения?",
    discardNote: "Введённые данные будут потеряны.",
    keepEditing: "Продолжить заполнение",
    discardYes: "Закрыть",
    returnMap: "Вернуться к карте",
    availabilityNote: "Доступность указал сам мастер",
    noRating: "Пока без отзывов",
};
type Ux = typeof ru;
const en: Ux = {
    loginUnavailable:
        "Sign-in is temporarily unavailable. Explore the map and filters without an account.",
    confirmedShort: "Confirmed work",
    guestTitle: "Explore without signing in",
    guestNote: "Compare prices and ratings. Sign in to see names and photos.",
    anonymous: "Professional",
    guestArea: "Approximate work area",
    unlock: "Sign in to view this pro",
    invite: "Offer this pro a task",
    invited: "Personal invitation",
    inviteNote:
        "Only this professional will see the task. They offer a price; you choose whether to accept.",
    publicInstead: "Find any suitable professional",
    share: "Share",
    copied: "Link copied",
    copyFailed: "Copy the page address from your browser",
    searchHelp: "What needs doing, and who can help nearby",
    skip: "Skip to content",
    draft: "Your task draft stays while this tab is open",
    newTask: "New task",
    next: "What happens next",
    waiting: "Local pros can offer to help. Choose a suitable offer below.",
    waitingInvite:
        "Your invitation has been sent. The professional's offer will appear here.",
    offerHelp:
        "Explain how you can help and suggest a price. The customer chooses who to hire.",
    agree: "Agree on timing, the final price and the address in the conversation below.",
    finish: "When finished, tap ‘Work is finished’. The customer confirms the result.",
    confirm:
        "Check the result. If everything is ready, confirm completion and leave a review.",
    waitConfirm:
        "The customer has been asked to confirm. Please wait for their response.",
    done: "Task completed. Thank you for helping neighbours choose.",
    reviewNext:
        "The work is complete. Share your experience to help other customers.",
    stopped: "This task is paused. An operator can resume or cancel it.",
    cancelled:
        "This task was cancelled. Create a new task if you still need help.",
    startProfile: "Tell customers what you do first",
    startProfileNote:
        "Set up your profile once: your services, work area and starting price.",
    createProfile: "Set up profile",
    allTasks: "All services",
    activeTasks: "Current",
    pastTasks: "Finished",
    allStatuses: "All tasks",
    emptyActive: "No current tasks",
    emptyPast: "No finished tasks yet",
    refreshHint:
        "Offers and messages refresh automatically while this screen is open.",
    localReset: "Next free offers",
    saveProfile: "Save profile",
    back: "Back",
    changeArea: "Change area",
    titleExample: "For example, replace a kitchen tap",
    descriptionExample:
        "What needs doing, what do you already have, and when suits you?",
    detailsHidden:
        "Names, photos, review text and personal details are available after sign-in.",
    discard: "Close without saving?",
    discardNote: "Your unsaved changes will be lost.",
    keepEditing: "Keep editing",
    discardYes: "Close",
    returnMap: "Back to map",
    availabilityNote: "Availability is reported by the professional",
    noRating: "No reviews yet",
};
const de: Ux = {
    loginUnavailable:
        "Anmeldung vorübergehend nicht verfügbar. Karte und Filter können Sie ohne Konto nutzen.",
    confirmedShort: "Bestätigte Arbeit",
    guestTitle: "Ohne Anmeldung entdecken",
    guestNote:
        "Preise und Bewertungen vergleichen. Namen und Fotos nach der Anmeldung.",
    anonymous: "Profi",
    guestArea: "Ungefähres Arbeitsgebiet",
    unlock: "Anmelden und Profil ansehen",
    invite: "Diesem Profi Auftrag anbieten",
    invited: "Persönliche Einladung",
    inviteNote:
        "Nur dieser Profi sieht den Auftrag. Er schlägt einen Preis vor, Sie entscheiden.",
    publicInstead: "Einen passenden Profi finden",
    share: "Teilen",
    copied: "Link kopiert",
    copyFailed: "Bitte die Seitenadresse aus dem Browser kopieren",
    searchHelp: "Was ist zu tun und wer hilft in der Nähe?",
    skip: "Zum Inhalt",
    draft: "Ihr Entwurf bleibt erhalten, solange dieser Tab geöffnet ist",
    newTask: "Neuer Auftrag",
    next: "Wie geht es weiter?",
    waiting:
        "Profis können Hilfe anbieten. Wählen Sie unten ein passendes Angebot.",
    waitingInvite: "Die Einladung wurde gesendet. Das Angebot erscheint hier.",
    offerHelp:
        "Beschreiben Sie Ihre Hilfe und schlagen Sie einen Preis vor. Der Kunde wählt den Profi.",
    agree: "Zeit, Endpreis und Adresse im Gespräch unten vereinbaren.",
    finish: "Nach der Arbeit auf „Arbeit ist fertig“ tippen. Der Kunde bestätigt das Ergebnis.",
    confirm:
        "Ergebnis prüfen. Wenn alles fertig ist, Abschluss bestätigen und bewerten.",
    waitConfirm:
        "Die Bestätigung wurde angefragt. Bitte auf den Kunden warten.",
    done: "Auftrag abgeschlossen. Danke, dass Sie Nachbarn bei der Auswahl helfen.",
    reviewNext:
        "Die Arbeit ist fertig. Teilen Sie Ihre Erfahrung mit anderen Kunden.",
    stopped:
        "Dieser Auftrag pausiert. Die Moderation kann ihn fortsetzen oder stornieren.",
    cancelled:
        "Dieser Auftrag wurde storniert. Bei Bedarf einen neuen erstellen.",
    startProfile: "Beschreiben Sie zuerst Ihre Leistungen",
    startProfileNote:
        "Profil einmal ausfüllen: Leistungen, Arbeitsgebiet und Startpreis.",
    createProfile: "Profil ausfüllen",
    allTasks: "Alle Leistungen",
    activeTasks: "Aktuell",
    pastTasks: "Abgeschlossen",
    allStatuses: "Alle Aufträge",
    emptyActive: "Keine aktuellen Aufträge",
    emptyPast: "Noch keine abgeschlossenen Aufträge",
    refreshHint:
        "Angebote und Nachrichten werden auf diesem Bildschirm automatisch aktualisiert.",
    localReset: "Nächste kostenlose Angebote",
    saveProfile: "Profil speichern",
    back: "Zurück",
    changeArea: "Gebiet ändern",
    titleExample: "Zum Beispiel: Küchenarmatur austauschen",
    descriptionExample: "Was ist zu tun, was ist vorhanden und wann passt es?",
    detailsHidden:
        "Namen, Fotos, Bewertungstexte und persönliche Angaben nach der Anmeldung.",
    discard: "Ohne Speichern schließen?",
    discardNote: "Ihre ungespeicherten Eingaben gehen verloren.",
    keepEditing: "Weiter bearbeiten",
    discardYes: "Schließen",
    returnMap: "Zurück zur Karte",
    availabilityNote: "Verfügbarkeit vom Profi selbst angegeben",
    noRating: "Noch keine Bewertungen",
};
export const uxWords = { ru, en, de };
export function serviceMatches(category: string, query: string) {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const words: Record<string, string> = {
        plumbing:
            "plumbing plumber tap faucet sink drain сантех сантехника кран трубы смеситель засор унитаз sanitär wasser armatur rohr",
        electrical:
            "electrical electrician socket light электрика электрик розетка свет люстра провод elektro strom steckdose lampe",
        handyman:
            "handyman repair furniture shelf мелкий ремонт мастер полка мебель сборка reparatur möbel montage regal",
    };
    return (words[category] || category)
        .split(" ")
        .some((word) => word.includes(q) || q.includes(word));
}
