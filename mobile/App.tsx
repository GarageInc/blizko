import React, { useSyncExternalStore, useLayoutEffect, useCallback, useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  BackHandler,
  Pressable,
  Alert,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  api,
  restore,
  login,
  logout,
  clearSession,
  resetOperations,
  onSessionCleared,
  rememberDeletion,
  deletionReceipt,
  type User,
} from "./src/api";
import { s, words, Button, useAction, confirm, type Lang } from "./src/ui";
import {
  Discovery,
  ProfileDetail,
  TaskFeed,
  TaskDetail,
  Editor,
  Inbox,
  Chat,
  drafts,
} from "./src/screens";
import {analyticsWords} from '../lib/client/analytics-preferences';
import AnalyticsSettings from './src/AnalyticsSettings';
import {nativeAnalytics,nativeContext,nativePreferences} from './src/analytics';
import { sharePrivate } from "./src/media";
import { useData } from "./src/data";
export default function App() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [lang, setLang] = useState<Lang>("ru");
  useLayoutEffect(()=>{if(ready)nativeAnalytics.setIdentity(user?.id||null);},[ready,user?.id]);
  useEffect(()=>nativeAnalytics.setContext(nativeContext(lang)),[lang]);
  useEffect(
    () =>
      onSessionCleared(() => {
        drafts.clear();
        resetOperations();
        setUser(null);
      }),
    [],
  );
  useEffect(() => {
    let live = true;
    void restore()
      .then(() => api<{ user: User | null }>("/me"))
      .then((r) => {
        if (live) setUser(r.user);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.page}>
        <StatusBar barStyle="dark-content" />
        <View
          style={[
            s.row,
            { paddingHorizontal: 18, justifyContent: "space-between" },
          ]}
        >
          <Text style={s.h}>Близко</Text>
          <View style={s.row}>
            {(["ru", "en", "de"] as const).map((l) => (
              <Button
                key={l}
                title={l.toUpperCase()}
                primary={lang === l}
                onPress={() => setLang(l)}
              />
            ))}
          </View>
        </View>
        {ready ? (
          <Workspace
            key={user?.id || "guest"}
            user={user}
            lang={lang}
            setUser={(next) => {
              if (next?.id !== user?.id) {
                drafts.clear();
                resetOperations();
              }
              setUser(next);
            }}
          />
        ) : (
          <Text style={s.muted}>…</Text>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
function Workspace({
  user,
  lang,
  setUser,
}: {
  user: User | null;
  lang: Lang;
  setUser: (u: User | null) => void;
}) {
  const [tab, setTab] = useState("pros"),
    [screen, setScreen] = useState<{
      kind: string;
      id?: string;
      extra?: any;
    } | null>(null);
  const w = words[lang];
  useEffect(()=>{
    if(!screen&&tab==='pros')nativeAnalytics.emit('discovery_opened','succeeded');
    if(!screen&&tab==='tasks')nativeAnalytics.emit('tasks_viewed','succeeded');
    if(screen?.kind==='editor')nativeAnalytics.emit('profile_setup_opened','succeeded');
  },[tab,screen]);
  function open(kind: string, id?: string, extra?: any) {
    if (kind === "account") {
      setScreen(null);
      setTab("account");
      if (user)
        void api<{ user: User | null }>("/me")
          .then((r) => setUser(r.user))
          .catch(() => {});
    } else setScreen({ kind, id, extra });
  }
  const close = useCallback(() => {
    const leave=()=>{nativeAnalytics.emit('navigation_back','succeeded',{reason:'back'});setScreen(null);};
    if (screen && ["create", "editor", "chat"].includes(screen.kind)) confirm(w.back,leave);
    else leave();
  }, [screen, w.back]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (screen) {
          close();
          return true;
        }
        return false;
      },
    );
    return () => subscription.remove();
  }, [screen, close]);
  const props = { lang, user, open };
  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 20 }}
      >
        {tab === "pros" ? (
          <Discovery {...props} />
        ) : tab === "tasks" ? (
          <TaskFeed {...props} />
        ) : tab === "mine" ? (
          <TaskFeed key="mine" {...props} mine />
        ) : tab === "chats" ? (
          <Inbox {...props} />
        ) : (
          <Account {...props} setUser={setUser} />
        )}
      </ScrollView>
      <View style={s.nav}>
        {(["pros", "tasks", "mine", "chats", "account"] as const).map((t) => (
          <View key={t} style={s.navItem}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              style={{
                minHeight: 54,
                width: "100%",
                padding: 4,
                justifyContent: "center",
                borderRadius: 10,
                backgroundColor: tab === t ? "#ffdc35" : "#fff",
              }}
            >
              <Text
                style={{ fontSize: 12, textAlign: "center", color: "#202020" }}
              >
                {w[t]}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
      <Modal
        visible={Boolean(screen)}
        animationType="slide"
        onRequestClose={close}
        presentationStyle="fullScreen"
      >
        <SafeAreaView style={s.page}>
          <KeyboardAvoidingView
            style={s.page}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <Button title={w.back} onPress={close} />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 28 }}
            >
              {screen?.kind === "profile" && (
                <ProfileDetail {...props} id={screen.id!} />
              )}{" "}
              {screen?.kind === "task" && (
                <TaskDetail {...props} id={screen.id!} />
              )}{" "}
              {screen?.kind === "create" && (
                <Editor {...props} initial={screen.extra} />
              )}{" "}
              {screen?.kind === "editor" && (
                <Editor {...props} initial={screen.extra} profile />
              )}{" "}
              {screen?.kind === "chat" && (
                <Chat {...props} id={screen.id!} proId={screen.extra.proId} />
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}
function Account({
  lang,
  user,
  open,
  setUser,
}: {
  lang: Lang;
  user: User | null;
  open: (kind: string, id?: string, extra?: any) => void;
  setUser: (u: User | null) => void;
}) {
  const w = words[lang],
    a = useAction(lang),
    providers = useData<{
      providers: { id: string; name: string; available: boolean }[];
    }>("/auth/providers"),
    [receipt, setReceipt] = useState("");
  useEffect(() => {
    void deletionReceipt().then((id) => setReceipt(id || ""));
  }, []);
  const tracking=useSyncExternalStore(nativeAnalytics.subscribe,nativeAnalytics.isActive);
  const signInUnavailable=!user&&!!providers.data&&!providers.data.providers.some(p=>p.available);
  useEffect(()=>{if(tracking&&!user)nativeAnalytics.emit('sign_in_prompt','succeeded');},[user?.id,tracking]);
  useEffect(()=>{if(tracking&&signInUnavailable)nativeAnalytics.emit('sign_in','unavailable',{reason:'not_available'});},[signInUnavailable,tracking]);
  const deletion = useData<{ status: string }>(
    receipt ? `/account/deletion/${encodeURIComponent(receipt)}` : null,
  );
  return (
    <View style={s.pad}>
      <Text style={s.title}>{user?.name || w.account}</Text>
      <Text style={s.error}>{a.error || providers.error}</Text>
      {user ? (
        <>
          <Text>{user.role}</Text>
          <Button
            title={w.profile}
            onPress={() =>
              void a.run(async () => {
                const r = await api("/profile");
                open("editor", undefined, r.profile || { name: user.name });
              })
            }
          />
          <Button
            title={w.export}
            onPress={() => void a.run(() => sharePrivate("/api/legal/export"))}
          />
          <Button
            title={w.delete}
            onPress={() =>
              void a.run(async () => {
                const preflight = await api("/account/deletion");
                if (preflight.activeTasks?.length)
                  throw new Error("ACTIVE_TASKS_REMAIN");
                confirm(
                  w.delete,
                  () =>
                    void a.run(async () => {
                      const r = await api("/account/deletion", {
                        method: "POST",
                        body: JSON.stringify({
                          confirm: true,
                          expectedOwnerId: user.id,
                        }),
                      });
                      void nativePreferences.stop().catch(()=>Alert.alert(w.delete,analyticsWords[lang].cleanup));
                      Alert.alert(w.delete, String(r.id));
                      await rememberDeletion(r.id);
                      setReceipt(r.id);
                      await clearSession();
                      setUser(null);
                    }),
                  w.retention,
                );
              })
            }
          />
          <Button
            title={w.logout}
            onPress={() =>
              void a.run(async () => {
                try {
                  await logout();
                } finally {
                  setUser(null);
                }
              })
            }
          />
        </>
      ) : (
        <>
          {providers.data?.providers
            .filter((p) => p.available)
            .map((p) => (
              <Button
                key={p.id}
                title={w.login + " · " + p.name}
                primary
                disabled={a.busy}
                onPress={() =>
                  void a.run(async () => {
                    const u = await login(p.id);
                    if (u) setUser(u);
                  })
                }
              />
            ))}
          {providers.data &&
            !providers.data.providers.some((p) => p.available) && (
              <Text>{w.authUnavailable}</Text>
            )}
        </>
      )}
      <AnalyticsSettings key={lang} lang={lang}/>
      {receipt && (
        <View style={s.card}>
          <Text>
            {w.delete}: {deletion.data?.status || "…"}
          </Text>
          <Text selectable>{receipt}</Text>
          <Button title={w.refresh} onPress={() => void deletion.reload()} />
        </View>
      )}
    </View>
  );
}
