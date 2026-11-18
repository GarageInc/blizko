import React, { useEffect, useRef, useState } from "react";
import { Text, View, Image, Switch, Linking } from "react-native";
import MapView, { Marker, Region } from "react-native-maps";
import * as Location from "expo-location";
import {
  api,
  mutate,
  pending,
  headers,
  origin,
  type User,
  type Profile,
  type Task,
  type Bid,
  type Review,
} from "./api";
import { s, words, Button, Field, useAction, confirm, type Lang } from "./ui";
import {nativeAnalytics} from './analytics';
import {analyticsCategory} from '../../lib/client/analytics-preferences';
import {bucket} from '../../lib/analytics/contract';
import { useData } from "./data";
import { chooseFile, upload, sharePrivate } from "./media";
import type { ChatDetail, ChatThread } from "../../lib/client/chat-text";
type Props = {
  lang: Lang;
  user: User | null;
  open: (kind: string, id?: string, extra?: any) => void;
};
const categories = ["plumbing", "electrical", "handyman"] as const;
export const drafts = new Map<string, any>();
function Category({
  value,
  change,
  lang,
  all = false,
}: {
  value: string;
  change: (v: string) => void;
  lang: Lang;
  all?: boolean;
}) {
  return (
    <View style={s.row}>
      {[...(all ? ["all"] : []), ...categories].map((c) => (
        <Button
          key={c}
          title={words[lang][c as keyof typeof words.ru]}
          primary={value === c}
          onPress={() => change(c)}
        />
      ))}
    </View>
  );
}
export function Discovery({ lang, user, open }: Props) {
  const w = words[lang],
    action = useAction(lang);
  const [center, setCenter] = useState({ latitude: 55.75, longitude: 37.62 }),
    [moved, setMoved] = useState<Region | null>(null),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState("all"),
    [saved, setSaved] = useState(false),
    [map, setMap] = useState(true),
    [cursor, setCursor] = useState(""),
    [rows, setRows] = useState<Profile[]>([]);
  const key = `/profiles?lat=${center.latitude}&lng=${center.longitude}&radiusKm=30&limit=40${category === "all" ? "" : "&category=" + category}&q=${encodeURIComponent(search)}${saved ? "&favorites=true" : ""}`;
  const data = useData<{ profiles: Profile[]; nextCursor: string | null }>(
    key + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
  );
  useEffect(()=>{
    if(data.data&&!cursor)nativeAnalytics.emit('results_received','succeeded',{...analyticsCategory(category),result_bucket:bucket(data.data.profiles.length)});
  },[data.data,cursor,category]);
  const [previousKey, setPreviousKey] = useState(key),
    [previousData, setPreviousData] = useState(data.data);
  if (previousKey !== key) {
    setPreviousKey(key);
    setCursor("");
    setRows([]);
  }
  if (previousData !== data.data) {
    setPreviousData(data.data);
    if (data.data)
      setRows((old) =>
        cursor
          ? [
              ...new Map(
                [...old, ...data.data!.profiles].map((p) => [p.id, p]),
              ).values(),
            ]
          : data.data!.profiles,
      );
  }
  return (
    <>
      <View style={s.pad}>
        <Field label={w.search} value={query} onChange={setQuery} />
        <View style={s.row}>
          <Button title={w.search} primary onPress={() => {nativeAnalytics.emit('search_submitted','started',analyticsCategory(category));setSearch(query);}} />
          <Button title={map ? w.list : w.map} onPress={() => setMap(!map)} />
          <Button
            title={w.saved}
            primary={saved}
            onPress={() => (user ? setSaved(!saved) : open("account"))}
          />
          <Button
            title={w.locate}
            onPress={() =>
              void action.run(async () => {
                if (
                  (await Location.requestForegroundPermissionsAsync())
                    .status !== "granted"
                )
                  throw new Error("LOCATION_DENIED");
                const p = await Location.getCurrentPositionAsync({
                  accuracy: Location.Accuracy.Balanced,
                });
                setCenter({
                  latitude: Math.round(p.coords.latitude * 100) / 100,
                  longitude: Math.round(p.coords.longitude * 100) / 100,
                });
              })
            }
          />
        </View>
        <Category value={category} change={next=>{if(next!==category)nativeAnalytics.emit('filter_changed','succeeded',analyticsCategory(next));setCategory(next);}} lang={lang} all />
        {(data.error || action.error) && (
          <Text style={s.error}>{data.error || action.error}</Text>
        )}
      </View>
      {map && (
        <>
          <MapView
            style={{ height: 260 }}
            region={{ ...center, latitudeDelta: 0.09, longitudeDelta: 0.09 }}
            onRegionChangeComplete={(r, detail) => {
              if (detail?.isGesture !== false) setMoved(r);
            }}
          >
            {rows.map((p) => (
              <Marker
                key={p.id}
                coordinate={{ latitude: p.lat, longitude: p.lng }}
                title={user ? p.name : w.pros}
                onPress={() => open("profile", p.id)}
              />
            ))}
          </MapView>
          {moved && (
            <Button
              title={w.here}
              onPress={() => {
                setCenter({
                  latitude: Math.round(moved.latitude * 100) / 100,
                  longitude: Math.round(moved.longitude * 100) / 100,
                });
                setMoved(null);
              }}
            />
          )}
        </>
      )}
      <View style={s.pad}>
        {!rows.length && !data.loading && <Text>{w.empty}</Text>}
        {rows.map((p) => (
          <View key={p.id} style={s.card}>
            <Text style={s.h}>
              {user ? p.name : w.pros}
            </Text>
            <Text>
              {w[p.category]} · {p.priceFrom} ₽ · {p.distanceKm?.toFixed(1)} km
            </Text>
            <Text>
              {p.rating} / 5 · {p.reviewCount}
            </Text>
            <View style={s.row}>
              <Button title="→" onPress={() => open("profile", p.id)} />
              {!p.demonstration && (
                <Button
                  title={w.save}
                  onPress={() =>
                    void action.run(async () => {
                      if (!user) {
                        open("account");
                        return;
                      }
                      await api(`/favorites/${p.id}`, {
                        method: "POST",
                        body: "{}",
                      });
                    })
                  }
                />
              )}
            </View>
          </View>
        ))}
        {data.data?.nextCursor && (
          <Button
            title={w.more}
            onPress={() => setCursor(data.data!.nextCursor!)}
          />
        )}
        <Button
          title={w.refresh}
          onPress={() => {
            setCursor("");
            void data.reload();
          }}
        />
      </View>
    </>
  );
}
export function ProfileDetail({
  lang,
  user,
  id,
  open,
}: Props & { id: string }) {
  const w = words[lang],
    d = useData<{
      profile: Profile;
      reviews: Review[];
      reviewsPage: { nextCursor: string | null };
    }>(user ? `/profiles/${id}?reviewsLimit=20` : null),
    a = useAction(lang);
  const viewedProfile=d.data?.profile.id;
  useEffect(()=>{if(viewedProfile)nativeAnalytics.emit('profile_viewed','succeeded');},[viewedProfile]);
  if (!user) return <Button title={w.login} onPress={() => open("account")} />;
  const p = d.data?.profile;
  return (
    <View style={s.pad}>
      <Text style={s.error}>{d.error || a.error}</Text>
      {p && (
        <>
          <Text style={s.title}>{p.name}</Text>
          <Text>
            {w[p.category]} · {p.area}
          </Text>
          <Text style={s.text}>{p.bio}</Text>
          <Text>
            {p.priceFrom} ₽ · {p.rating}/5
          </Text>
          <Button
            title={w.create}
            primary
            onPress={() =>
              open("create", undefined, {
                category: p.category,
                invitedProId: p.id,
                area: p.area,
                lat: p.lat,
                lng: p.lng,
              })
            }
          />
          <View style={s.row}>
            <Button
              title={w.save}
              onPress={() =>
                void a.run(async () => {
                  await api(`/favorites/${id}`, { method: "POST", body: "{}" });
                })
              }
            />
            <Button
              title={"− " + w.saved}
              onPress={() =>
                void a.run(async () => {
                  await api(`/favorites/${id}`, { method: "DELETE" });
                })
              }
            />
          </View>
          {d.data?.reviews.map((r) => (
            <View key={r.id} style={s.card}>
              <Text>
                {r.rating}/5 · {r.authorName}
              </Text>
              <Text>{r.comment}</Text>
            </View>
          ))}
          {d.data?.reviewsPage?.nextCursor && (
            <Button
              title={w.more}
              onPress={() =>
                void a.run(async () => {
                  const next = await api<typeof d.data>(
                    `/profiles/${id}?reviewsLimit=20&reviewsCursor=${encodeURIComponent(d.data!.reviewsPage.nextCursor!)}`,
                  );
                  if (next)
                    d.setData({
                      ...next,
                      reviews: [...d.data!.reviews, ...next.reviews],
                    });
                })
              }
            />
          )}
        </>
      )}
    </View>
  );
}
export function TaskFeed({
  lang,
  user,
  open,
  mine = false,
}: Props & { mine?: boolean }) {
  const w = words[lang],
    [cursor, setCursor] = useState(""),
    [rows, setRows] = useState<Task[]>([]),
    d = useData<{ tasks: Task[]; nextCursor: string | null }>(
      mine && !user
        ? null
        : `/tasks?limit=30&mine=${mine}${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`,
    );
  const [previousData, setPreviousData] = useState(d.data);
  if (previousData !== d.data) {
    setPreviousData(d.data);
    if (d.data)
      setRows((old) =>
        cursor
          ? [
              ...new Map(
                [...old, ...d.data!.tasks].map((t) => [t.id, t]),
              ).values(),
            ]
          : d.data!.tasks,
      );
  }
  return (
    <View style={s.pad}>
      <Button
        title={w.create}
        primary
        onPress={() => open(user ? "create" : "account")}
      />
      <Text style={s.error}>{d.error}</Text>
      {rows.map((t) => (
        <View style={s.card} key={t.id}>
          <Text style={s.h}>{t.title}</Text>
          <Text>
            {t.area} · {t.status}
          </Text>
          <Button title="→" onPress={() => open("task", t.id)} />
        </View>
      ))}
      {!rows.length && <Text>{w.empty}</Text>}
      {d.data?.nextCursor && (
        <Button title={w.more} onPress={() => setCursor(d.data!.nextCursor!)} />
      )}
      <Button
        title={w.refresh}
        onPress={() => {
          setCursor("");
          void d.reload();
        }}
      />
    </View>
  );
}
export function Editor({
  lang,
  user,
  open,
  initial = {},
  profile = false,
}: Props & { initial?: any; profile?: boolean }) {
  const w = words[lang],
    key = profile
      ? "profile"
      : "task:" + String(initial.invitedProId || initial.title || "new"),
    a = useAction(lang),
    [form, setForm] = useState<Record<string, string>>(
      () =>
        drafts.get(key) || {
          name: user?.name || "",
          title: "",
          description: "",
          bio: "",
          category: "plumbing",
          area: "",
          lat: "55.75",
          lng: "37.62",
          budget: "",
          priceFrom: "0",
          available: "true",
          preferredTime: "",
          ...Object.fromEntries(
            Object.entries(initial).map(([k, v]) => [k, String(v)]),
          ),
        },
    );
  const locked = pending(key);
  const legal = useData<{
    ready: boolean;
    policyVersion: string;
    texts: { processing: string } | null;
  }>("/legal/config");
  const [consentVersion, setConsentVersion] = useState("");
  const consent = Boolean(
    consentVersion && consentVersion === legal.data?.policyVersion,
  );
  const setConsent = (value: boolean) =>
    setConsentVersion(value ? legal.data?.policyVersion || "" : "");
  function change(k: string, v: string) {
    const next = { ...form, [k]: v };
    drafts.set(key, next);
    setForm(next);
  }
  return (
    <View style={s.pad}>
      <Text style={s.title}>{profile ? w.profile : w.create}</Text>
      {locked && <Text>{w.uncertain}</Text>}
      {profile && (
        <View style={s.row}>
          <Switch
            accessibilityLabel={w.available}
            value={form.available !== "false"}
            disabled={locked}
            onValueChange={(v) => change("available", String(v))}
          />
          <Text>{w.available}</Text>
        </View>
      )}
      <Category
        value={form.category}
        change={(v) => change("category", v)}
        lang={lang}
      />
      {(profile
        ? ["name", "bio", "area", "lat", "lng", "priceFrom"]
        : [
            "title",
            "description",
            "area",
            "lat",
            "lng",
            "budget",
            "preferredTime",
          ]
      ).map((k) => (
        <Field
          key={k}
          label={
            k === "bio"
              ? w.description
              : k === "priceFrom"
                ? w.price
                : k === "preferredTime"
                  ? w.time
                  : w[k as keyof typeof w]
          }
          value={form[k] || ""}
          onChange={(v) => change(k, v)}
          multiline={k === "description" || k === "bio"}
          locked={locked}
          numeric={["lat", "lng", "budget", "priceFrom"].includes(k)}
        />
      ))}
      <Text style={s.text}>
        {legal.data?.texts?.processing || w.legalUnavailable}
      </Text>
      <View style={s.row}>
        <Switch
          accessibilityLabel={w.consent}
          value={consent}
          onValueChange={setConsent}
          disabled={locked || !legal.data?.ready}
        />
        <Text style={{ flex: 1 }}>{w.consent}</Text>
      </View>
      <Button
        title={w.privacy}
        onPress={() => void Linking.openURL(origin + "/legal/privacy")}
      />
      <Text style={s.error}>{a.error || legal.error}</Text>
      <Button
        title={locked ? w.retry : w.save}
        primary
        disabled={a.busy || (!locked && (!consent || !legal.data?.ready))}
        onPress={() =>
          void a.run(async () => {
            if (
              !form.area.trim() ||
              !Number.isFinite(Number(form.lat)) ||
              !Number.isFinite(Number(form.lng))
            )
              throw new Error("INVALID_LOCATION");
            const payload = {
              ...(profile
                ? { name: form.name, bio: form.bio, area: form.area, category: form.category }
                : form),
              lat: Number(form.lat),
              lng: Number(form.lng),
              budget: form.budget ? Number(form.budget) : null,
              priceFrom: Number(form.priceFrom || 0),
              available: form.available !== "false",
              processingConsent: consent,
              processingVersion: legal.data?.policyVersion,
            };
            const r = await mutate(
              key,
              profile ? "/profile" : "/tasks",
              payload,
              profile ? "PATCH" : "POST",
            );
            drafts.delete(key);
            open(profile ? "account" : "task", r.task?.id);
          })
        }
      />
    </View>
  );
}
export function TaskDetail({ lang, user, id, open }: Props & { id: string }) {
  const w = words[lang],
    d = useData<{
      task: Task & { revision?: number };
      bids: (Bid & { revision?: number })[];
      review: Review | null;
    }>(`/tasks/${id}`),
    photos = useData<{ photos: { id: string; url?: string }[] }>(
      user ? `/tasks/${id}/photos` : null,
    ),
    a = useAction(lang),
    [message, setMessage] = useState(""),
    [price, setPrice] = useState(""),
    [rating, setRating] = useState("5");
  const file = useRef<Awaited<ReturnType<typeof chooseFile>>>(null);
  const viewedTask=d.data?.task.id;
  useEffect(()=>{if(viewedTask)nativeAnalytics.emit('task_viewed','succeeded');},[viewedTask]);
  const t = d.data?.task,
    owner = t?.customerId === user?.id;
  async function act(action: string, payload: any = {}) {
    await mutate(`${id}:${action}`, `/tasks/${id}/${action}`, payload);
    await d.reload();
  }
  if (!t) return <Text style={s.error}>{d.error || "…"}</Text>;
  return (
    <View style={s.pad}>
      <Text style={s.title}>{t.title}</Text>
      <Text>
        {t.status} · {t.area} · {t.budget} ₽
      </Text>
      <Text style={s.text}>{t.description}</Text>
      <Text>{t.preferredTime}</Text>
      <Text style={s.error}>{a.error}</Text>
      {!user ? (
        <Button title={w.login} onPress={() => open("account")} />
      ) : (
        <>
          {photos.data?.photos.map((p) => (
            <Image
              key={p.id}
              source={{
                uri: origin + `/api/task-photos/${p.id}`,
                headers: headers(),
              }}
              style={{ height: 200, borderRadius: 12 }}
              resizeMode="contain"
            />
          ))}
          {owner && t.status === "open" && (
            <Button
              title={a.error ? w.retry : w.photos}
              onPress={() =>
                void a.run(async () => {
                  file.current ||= await chooseFile(true);
                  if (file.current) {
                    await upload(`/tasks/${id}/photos`, file.current);
                    file.current = null;
                    await photos.reload();
                  }
                })
              }
            />
          )}
          <Field
            label={w.reason}
            value={message}
            onChange={setMessage}
            multiline
          />
          <Field label={w.price} value={price} onChange={setPrice} numeric />
          {!owner && user.role === "pro" && t.status === "open" && (
            <Button
              title={w.bid}
              primary
              disabled={a.busy}
              onPress={() =>
                void a.run(() =>
                  act("bids", {
                    message,
                    price: price ? Number(price) : null,
                    expectedTaskRevision: t.revision ?? 0,
                  }),
                )
              }
            />
          )}
          <View style={s.row}>
            {owner &&
              ["open", "assigned", "completion_requested"].includes(
                t.status,
              ) && (
                <Button
                  title={w.cancel}
                  onPress={() =>
                    confirm(w.cancel, () => void a.run(() => act("cancel")))
                  }
                />
              )}{" "}
            {user.id === t.proId && t.status === "assigned" && (
              <Button
                title={w.complete}
                onPress={() => void a.run(() => act("complete"))}
              />
            )}{" "}
            {owner && t.status === "completion_requested" && (
              <Button
                title={w.confirm}
                primary
                onPress={() =>
                  confirm(
                    w.confirm,
                    () =>
                      void a.run(() =>
                        act("confirm", { shareApproximateLocation: false }),
                      ),
                  )
                }
              />
            )}{" "}
            {["assigned", "completion_requested"].includes(t.status) &&
              (owner || t.proId === user.id) && (
                <Button
                  title={w.dispute}
                  onPress={() =>
                    void a.run(() => act("dispute", { reason: message }))
                  }
                />
              )}
          </View>
          {d.data?.bids.map((b) => (
            <View key={b.id} style={s.card}>
              <Text style={s.h}>
                {b.proName} · {b.price} ₽
              </Text>
              <Text>{b.message}</Text>
              <View style={s.row}>
                {owner && t.status === "open" && (
                  <Button
                    title={w.select}
                    onPress={() =>
                      confirm(
                        w.select,
                        () =>
                          void a.run(() =>
                            act("select", {
                              bidId: b.id,
                              expectedBidRevision: b.revision ?? 0,
                            }),
                          ),
                      )
                    }
                  />
                )}
                <Button
                  title={w.chats}
                  onPress={() => open("chat", id, { proId: b.proId })}
                />
              </View>
            </View>
          ))}
          {t.proId && (
            <Button
              title={w.chats}
              primary
              onPress={() => open("chat", id, { proId: t.proId })}
            />
          )}{" "}
          {owner && ["completed", "cancelled"].includes(t.status) && (
            <Button
              title={w.repeat}
              onPress={() =>
                void a.run(async () => {
                  const r = await api(`/tasks/${id}/reorder`);
                  open("create", undefined, r.draft);
                })
              }
            />
          )}{" "}
          {owner && t.status === "completed" && !d.data?.review && (
            <>
              <Field
                label={w.rating}
                value={rating}
                onChange={setRating}
                numeric
              />
              <Button
                title={w.review}
                onPress={() =>
                  void a.run(() =>
                    act("review", { rating: Number(rating), comment: message }),
                  )
                }
              />
            </>
          )}
        </>
      )}
    </View>
  );
}
export function Inbox({ lang, user, open }: Props) {
  const d = useData<{ threads: ChatThread[] }>(user ? "/chats" : null);
  return (
    <View style={s.pad}>
      <Text style={s.title}>{words[lang].chats}</Text>
      <Text style={s.error}>{d.error}</Text>
      {d.data?.threads.map((t) => (
        <View key={t.taskId + t.proId} style={s.card}>
          <Text style={s.h}>
            {t.peer.name} {t.unread > 0 ? `(${t.unread})` : ""}
          </Text>
          <Text>{t.title}</Text>
          <Button
            title="→"
            onPress={() => open("chat", t.taskId, { proId: t.proId })}
          />
        </View>
      ))}
      <Button title={words[lang].refresh} onPress={() => void d.reload()} />
    </View>
  );
}
export function Chat({
  lang,
  user,
  id,
  proId,
}: Props & { id: string; proId: string }) {
  const w = words[lang],
    path = `/chats/${id}/${proId}`,
    d = useData<ChatDetail>(path),
    a = useAction(lang),
    key = `chat:${id}:${proId}`,
    [body, setBody] = useState(drafts.get(key) || ""),
    [attachments, setAttachments] = useState<any[]>(
      () => drafts.get(key + ":attachments") || [],
    ),
    [quote, setQuote] = useState(false),
    [q, setQ] = useState<Record<string, string>>(
      () =>
        drafts.get(key + ":quote") || {
          scope: "",
          labor: "0",
          materials: "0",
          travel: "0",
          appointment: "",
        },
    );
  const conversationReady=Boolean(d.data);
  useEffect(()=>{if(conversationReady)nativeAnalytics.emit('conversation_opened','succeeded');},[conversationReady,path]);
  const file = useRef<Awaited<ReturnType<typeof chooseFile>>>(null);
  return (
    <View style={s.pad}>
      <Text style={s.title}>{d.data?.peer.name}</Text>
      <Button title={w.refresh} onPress={() => void d.reload()} />
      <Text style={s.error}>{d.error || a.error}</Text>
      {d.data?.messages.map((m) => (
        <View key={m.id} style={[s.bubble, m.senderId === user?.id && s.own]}>
          <Text style={s.muted}>{m.senderName}</Text>
          <Text style={s.text}>{m.body}</Text>
          {m.attachments.map((f) => (
            <Button
              key={f.id}
              title={f.name}
              onPress={() =>
                void a.run(() =>
                  sharePrivate(
                    f.url,
                    f.mime === "application/pdf" ? "pdf" : "jpg",
                  ),
                )
              }
            />
          ))}
        </View>
      ))}
      {d.data?.quotes.map((v) => (
        <View key={v.id} style={s.card}>
          <Text style={s.h}>
            {w.quote}: {v.labor + v.materials + v.travel} ₽
          </Text>
          <Text>
            {v.scope} · {new Date(v.appointmentAt).toLocaleString(lang)}
          </Text>
          {d.data?.acceptedQuoteId === v.id ? (
            <Text>✓</Text>
          ) : (
            d.data?.canAccept && (
              <Button
                title={w.accept}
                onPress={() =>
                  confirm(
                    w.accept,
                    () =>
                      void a.run(async () => {
                        await mutate(
                          key + ":" + v.id,
                          path + `/quotes/${v.id}/accept`,
                          { expectedQuoteId: d.data?.acceptedQuoteId ?? null },
                        );
                        await d.reload();
                      }),
                  )
                }
              />
            )
          )}
        </View>
      ))}
      {d.data?.canQuote && (
        <Button title={w.quote} onPress={() => setQuote(!quote)} />
      )}{" "}
      {quote && (
        <>
          {Object.keys(q).map((k) => (
            <Field
              key={k}
              label={w[k as keyof typeof w]}
              value={q[k as keyof typeof q]}
              locked={pending(key + ":quote")}
              onChange={(v) => {
                const next = { ...q, [k]: v };
                drafts.set(key + ":quote", next);
                setQ(next);
              }}
            />
          ))}
          <Button
            title={w.send}
            onPress={() =>
              void a.run(async () => {
                await mutate(key + ":quote", path + "/quotes", {
                  ...q,
                  labor: Number(q.labor),
                  materials: Number(q.materials),
                  travel: Number(q.travel),
                  appointmentAt: new Date(q.appointment).toISOString(),
                });
                drafts.delete(key + ":quote");
                setQuote(false);
                await d.reload();
              })
            }
          />
        </>
      )}
      {d.data?.canWrite && (
        <>
          <Field
            label={w.message}
            value={body}
            onChange={(v) => {
              setBody(v);
              drafts.set(key, v);
            }}
            multiline
            locked={pending(key)}
          />
          {attachments.map((f) => (
            <Text key={f.id}>{f.name}</Text>
          ))}
          <Button
            title={a.error ? w.retry : w.attach}
            disabled={a.busy || attachments.length >= 4 || pending(key)}
            onPress={() =>
              void a.run(async () => {
                file.current ||= await chooseFile();
                if (file.current) {
                  const r = await upload(path + "/attachments", file.current);
                  setAttachments((old) => {
                    const next = [...old, r.attachment];
                    drafts.set(key + ":attachments", next);
                    return next;
                  });
                  file.current = null;
                }
              })
            }
          />
          <Button
            title={pending(key) ? w.retry : w.send}
            primary
            disabled={a.busy}
            onPress={() =>
              void a.run(async () => {
                await mutate(key, path + "/messages", {
                  body,
                  attachmentIds: attachments.map((f) => f.id),
                });
                setBody("");
                drafts.delete(key);
                drafts.delete(key + ":attachments");
                setAttachments([]);
                await d.reload();
              })
            }
          />
          {pending(key) && <Text>{w.uncertain}</Text>}
        </>
      )}
    </View>
  );
}
