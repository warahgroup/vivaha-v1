import { useCallback, useEffect, useState } from "react";
import { ApiError, get } from "./api";

/** Load JSON from the API, with loading and error states, and a reload function. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));

  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await get<T>(path));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "error", "Something went wrong. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}

/** "2026-12-25" -> "25 Dec 2026"; "2026-12" -> "December 2026". */
export function formatDate(d: string | null | undefined) {
  if (!d) return "";
  if (d.length === 7) {
    const [y, m] = d.split("-").map(Number);
    return new Date(y!, m! - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y!, m! - 1, day!).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatWhen(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
