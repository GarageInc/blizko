import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
export function useData<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; data: T } | null>(null),
    [error, setError] = useState("");
  const version = useRef(0);
  const invalidate = useCallback(() => {
    version.current++;
  }, []);
  const reload = useCallback(async () => {
    if (!path) return;
    const v = ++version.current;
    try {
      const data = await api<T>(path);
      if (v === version.current) {
        setResult({ path, data });
        setError("");
      }
    } catch (e) {
      if (v === version.current)
        setError(e instanceof Error ? e.message : "NETWORK_ERROR");
    }
  }, [path]);
  useEffect(() => {
    // The only state writes in reload occur after the awaited network request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    return invalidate;
  }, [reload, invalidate]);
  const setData = (data: T) => {
    if (path) setResult({ path, data });
  };
  return {
    data: result?.path === path ? result.data : null,
    error,
    loading: Boolean(path && result?.path !== path && !error),
    reload,
    setData,
  };
}
