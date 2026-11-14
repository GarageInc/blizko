import type { Category } from "../server/contracts";
import type { Lang } from "./i18n";

const ru = {
    popular: "Например",
    describe: "Опишите задачу",
    describeHelp: "Что нужно сделать? Укажите детали и удобное время.",
    budgetHelp: "Не знаете цену? Оставьте поле пустым — мастер предложит стоимость.",
    priceHelp: "Цена указана от. До выбора мастера уточните стоимость выезда, материалов и всей работы.",
    emptyHelp: "Пока нет подходящих мастеров в радиусе 30 км. Измените район или оставьте задачу, чтобы её могли найти исполнители.",
    activeFilters: "Выбрано",
    neighborhood: "Ваш район работы",
    peers: "Другие мастера вашей специализации",
    demand: "Открытые задания вашей специализации",
    neighborhoodHelp: "В радиусе 30 км от точки работы в профиле. Учтены видимые анкеты и задания, доступные вам. Число заданий не гарантирует заказы.",
    noDemand: "Заданий пока нет. Проверьте район работы и заполните профиль, чтобы клиентам было проще вас выбрать.",
    jobs: "Посмотреть задания рядом",
    localJobs: "До 30 км от моего района работы",
    districtError: "Статистика района сейчас недоступна.",
};
const en: typeof ru = {
    popular: "For example",
    describe: "Describe your task",
    describeHelp: "What needs doing? Include the details and a suitable time.",
    budgetHelp: "Unsure about the price? Leave this blank and let professionals suggest a price.",
    priceHelp: "This is a starting price. Confirm travel, materials and the full cost before choosing a professional.",
    emptyHelp: "No matching professionals within 30 km yet. Change the area or post a task for professionals to discover.",
    activeFilters: "Selected",
    neighborhood: "Your work area",
    peers: "Other professionals in your trade",
    demand: "Open tasks in your trade",
    neighborhoodHelp: "Within 30 km of your saved work location. Counts visible profiles and tasks available to you. Task counts do not guarantee bookings.",
    noDemand: "No tasks yet. Check your work area and complete your profile to help customers choose you.",
    jobs: "See nearby tasks",
    localJobs: "Within 30 km of my work area",
    districtError: "Area statistics are currently unavailable.",
};
const de: typeof ru = {
    popular: "Zum Beispiel",
    describe: "Aufgabe beschreiben",
    describeHelp: "Was ist zu tun? Details und einen passenden Zeitpunkt angeben.",
    budgetHelp: "Preis unklar? Feld leer lassen und Profis einen Preis vorschlagen lassen.",
    priceHelp: "Das ist ein Startpreis. Anfahrt, Material und Gesamtkosten vor der Auswahl klären.",
    emptyHelp: "Noch keine passenden Profis im Umkreis von 30 km. Gebiet ändern oder einen Auftrag veröffentlichen.",
    activeFilters: "Ausgewählt",
    neighborhood: "Ihr Arbeitsgebiet",
    peers: "Andere Profis Ihres Fachgebiets",
    demand: "Offene Aufträge Ihres Fachgebiets",
    neighborhoodHelp: "Im Umkreis von 30 km um Ihren gespeicherten Arbeitsort. Gezählt werden sichtbare Profile und für Sie zugängliche Aufträge. Die Anzahl garantiert keine Buchungen.",
    noDemand: "Noch keine Aufträge. Arbeitsgebiet prüfen und Profil vervollständigen, damit Kunden Sie leichter auswählen können.",
    jobs: "Aufträge in der Nähe ansehen",
    localJobs: "Bis 30 km von meinem Arbeitsgebiet",
    districtError: "Gebietsstatistik derzeit nicht verfügbar.",
};
export const discoveryWords = { ru, en, de };
export const taskSuggestions: Record<Lang, { category: Category; title: string; }[]> = {
    ru: [
        { category: "plumbing", title: "Заменить кран" },
        { category: "electrical", title: "Починить розетку" },
        { category: "handyman", title: "Повесить полку" },
    ],
    en: [
        { category: "plumbing", title: "Replace a tap" },
        { category: "electrical", title: "Fix a socket" },
        { category: "handyman", title: "Put up a shelf" },
    ],
    de: [
        { category: "plumbing", title: "Armatur austauschen" },
        { category: "electrical", title: "Steckdose reparieren" },
        { category: "handyman", title: "Regal montieren" },
    ],
};
