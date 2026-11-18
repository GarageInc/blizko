import React, { useState, useRef } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  Pressable,
  View,
  Alert,
} from "react-native";
export type Lang = "ru" | "en" | "de";
export const words = {
  ru: {
    retention:
      "Вход будет закрыт. Общая история и необходимые доказательства могут сохраняться; внешние резервные копии не считаются удалёнными. Прежний аккаунт нельзя восстановить.",
    available: "Принимаю заказы",
    consent: "Соглашаюсь на обработку данных по приведённому тексту.",
    privacy: "Политика данных",
    legalUnavailable:
      "Оператор пока не подключил обработку данных. Сохранение недоступно.",
    authUnavailable: "Вход пока не подключён. Поиск доступен без регистрации.",
    pros: "Мастера",
    tasks: "Задания",
    mine: "Мои",
    chats: "Сообщения",
    account: "Аккаунт",
    create: "Создать задание",
    search: "Найти",
    map: "Карта",
    list: "Список",
    more: "Показать ещё",
    back: "Назад",
    refresh: "Обновить",
    save: "Сохранить",
    saved: "Избранное",
    login: "Войти",
    logout: "Выйти",
    send: "Отправить",
    empty: "Пока ничего нет",
    retry: "Повторить",
    title: "Заголовок",
    description: "Описание",
    area: "Город / район",
    time: "Когда удобно",
    budget: "Бюджет",
    photos: "Фото задачи",
    attach: "Фото / чек",
    bid: "Откликнуться",
    select: "Выбрать",
    complete: "Работа выполнена",
    confirm: "Подтвердить",
    cancel: "Отменить заказ",
    dispute: "Открыть спор",
    repeat: "Повторить заказ",
    reason: "Причина / комментарий",
    price: "Цена",
    message: "Сообщение",
    delete: "Удалить аккаунт",
    export: "Экспорт данных",
    profile: "Профиль мастера",
    name: "Имя",
    lat: "Широта",
    lng: "Долгота",
    locate: "Моё местоположение",
    here: "Искать здесь",
    all: "Все",
    plumbing: "Сантехника",
    electrical: "Электрика",
    handyman: "Мелкий ремонт",
    review: "Оставить отзыв",
    rating: "Оценка 1–5",
    notice: "Нужно войти",
    error: "Не удалось выполнить. Повторите.",
    uncertain: "Повтор будет отправлен с прежними данными.",
    close: "Закрыть",
    quote: "Смета",
    scope: "Состав работ",
    labor: "Работа",
    materials: "Материалы",
    travel: "Выезд",
    appointment: "Дата ISO (с часовым поясом)",
    accept: "Принять смету",
  },
  en: {
    retention:
      "Sign-in will be closed. Shared history and necessary evidence may remain; external backups are not claimed erased. The old account cannot be restored.",
    available: "Accepting work",
    consent: "I consent to processing my data under the text above.",
    privacy: "Privacy policy",
    legalUnavailable:
      "Data processing is not configured. Saving is unavailable.",
    authUnavailable:
      "Sign-in is not configured yet. You can browse without an account.",
    pros: "Professionals",
    tasks: "Tasks",
    mine: "My tasks",
    chats: "Messages",
    account: "Account",
    create: "Create task",
    search: "Search",
    map: "Map",
    list: "List",
    more: "Load more",
    back: "Back",
    refresh: "Refresh",
    save: "Save",
    saved: "Saved",
    login: "Sign in",
    logout: "Sign out",
    send: "Send",
    empty: "Nothing here yet",
    retry: "Retry",
    title: "Title",
    description: "Description",
    area: "City / area",
    time: "Preferred time",
    budget: "Budget",
    photos: "Task photos",
    attach: "Photo / receipt",
    bid: "Reply",
    select: "Select",
    complete: "Work completed",
    confirm: "Confirm",
    cancel: "Cancel task",
    dispute: "Open dispute",
    repeat: "Repeat order",
    reason: "Reason / comment",
    price: "Price",
    message: "Message",
    delete: "Delete account",
    export: "Export data",
    profile: "Professional profile",
    name: "Name",
    lat: "Latitude",
    lng: "Longitude",
    locate: "My location",
    here: "Search here",
    all: "All",
    plumbing: "Plumbing",
    electrical: "Electrical",
    handyman: "Handyman",
    review: "Leave review",
    rating: "Rating 1–5",
    notice: "Sign in required",
    error: "Could not complete. Please retry.",
    uncertain: "Retry sends the original unchanged data.",
    close: "Close",
    quote: "Quote",
    scope: "Scope of work",
    labor: "Labor",
    materials: "Materials",
    travel: "Travel",
    appointment: "ISO date (with timezone)",
    accept: "Accept quote",
  },
  de: {
    retention:
      "Der Zugang wird gesperrt. Gemeinsame Historie und nötige Nachweise können verbleiben; externe Backups gelten nicht als gelöscht. Das alte Konto ist nicht wiederherstellbar.",
    available: "Aufträge annehmen",
    consent: "Ich stimme der Datenverarbeitung gemäß dem obigen Text zu.",
    privacy: "Datenschutz",
    legalUnavailable:
      "Datenverarbeitung ist nicht eingerichtet. Speichern ist nicht verfügbar.",
    authUnavailable:
      "Die Anmeldung ist noch nicht eingerichtet. Die Suche ist ohne Konto verfügbar.",
    pros: "Fachkräfte",
    tasks: "Aufträge",
    mine: "Meine",
    chats: "Nachrichten",
    account: "Konto",
    create: "Auftrag erstellen",
    search: "Suchen",
    map: "Karte",
    list: "Liste",
    more: "Mehr laden",
    back: "Zurück",
    refresh: "Aktualisieren",
    save: "Speichern",
    saved: "Merkliste",
    login: "Anmelden",
    logout: "Abmelden",
    send: "Senden",
    empty: "Noch keine Einträge",
    retry: "Erneut",
    title: "Titel",
    description: "Beschreibung",
    area: "Stadt / Gebiet",
    time: "Wunschtermin",
    budget: "Budget",
    photos: "Auftragsfotos",
    attach: "Foto / Beleg",
    bid: "Antworten",
    select: "Auswählen",
    complete: "Arbeit erledigt",
    confirm: "Bestätigen",
    cancel: "Auftrag stornieren",
    dispute: "Streitfall öffnen",
    repeat: "Erneut bestellen",
    reason: "Grund / Kommentar",
    price: "Preis",
    message: "Nachricht",
    delete: "Konto löschen",
    export: "Daten exportieren",
    profile: "Fachprofil",
    name: "Name",
    lat: "Breitengrad",
    lng: "Längengrad",
    locate: "Mein Standort",
    here: "Hier suchen",
    all: "Alle",
    plumbing: "Sanitär",
    electrical: "Elektrik",
    handyman: "Kleinreparaturen",
    review: "Bewertung abgeben",
    rating: "Bewertung 1–5",
    notice: "Anmeldung erforderlich",
    error: "Aktion fehlgeschlagen. Erneut versuchen.",
    uncertain: "Wiederholung sendet die unveränderten Daten.",
    close: "Schließen",
    quote: "Angebot",
    scope: "Leistungsumfang",
    labor: "Arbeit",
    materials: "Material",
    travel: "Anfahrt",
    appointment: "ISO-Datum (mit Zeitzone)",
    accept: "Angebot annehmen",
  },
};
export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#fff" },
  pad: { padding: 18, gap: 14 },
  row: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  title: { fontSize: 27, fontWeight: "700", color: "#202020" },
  h: { fontSize: 19, fontWeight: "600", color: "#202020" },
  text: { fontSize: 16, lineHeight: 24, color: "#303030" },
  muted: { fontSize: 13, lineHeight: 19, color: "#666" },
  card: {
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e5e5",
    gap: 8,
  },
  button: {
    minHeight: 46,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: "#f1f2f3",
  },
  primary: { backgroundColor: "#ffdc35" },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    color: "#202020",
  },
  error: { color: "#a51d28", fontSize: 14, lineHeight: 21 },
  nav: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#eee",
    paddingVertical: 6,
  },
  navItem: {
    flex: 1,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    padding: 2,
  },
  navText: { fontSize: 11, textAlign: "center" },
  bubble: { backgroundColor: "#f1f2f3", borderRadius: 14, padding: 12, gap: 7 },
  own: { backgroundColor: "#fff5c2" },
});
export function Button({
  title,
  onPress,
  disabled = false,
  primary = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.button, primary && s.primary, { opacity: disabled ? 0.45 : 1 }]}
    >
      <Text style={{ fontSize: 15, fontWeight: "500", textAlign: "center" }}>
        {title}
      </Text>
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  numeric = false,
  locked = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  multiline?: boolean;
  numeric?: boolean;
  locked?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.muted}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[s.input, multiline && { minHeight: 84 }]}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={numeric ? "numbers-and-punctuation" : "default"}
        editable={!locked}
      />
    </View>
  );
}
export function useAction(lang: Lang) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    running = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(`${words[lang].error} ${e instanceof Error ? e.message : ""}`);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
export function confirm(title: string, fn: () => void, message?: string) {
  Alert.alert(title, message, [
    { text: "×", style: "cancel" },
    { text: "OK", style: "destructive", onPress: fn },
  ]);
}
