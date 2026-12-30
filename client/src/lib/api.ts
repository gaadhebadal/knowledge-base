import { useCallback, useEffect, useState } from 'react';

/** An error with a message that is ready to show to the user. */
export class ApiError extends Error {
  readonly problem: string | undefined;

  constructor(message: string, problem?: string) {
    super(message);
    this.problem = problem;
  }
}

export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Could not reach the server. Check your connection and try again.';
}

export async function readError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { error?: string; problem?: string } | null;
  return new ApiError(body?.error ?? `The server answered with an error (${res.status}).`, body?.problem);
}

export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await readError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

interface Loaded<T> {
  key: string;
  data?: T;
  error?: string;
}

/** Loads data and keeps the previous data on screen while newer data is on its way. */
export function useLoad<T>(path: string, delayMs = 0) {
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded<T>>({ key: '' });
  const key = `${path}#${round}`;

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<T>(path)
        .then((data) => active && setLoaded({ key, data }))
        .catch((err: unknown) => active && setLoaded({ key, error: errorText(err) }));
    }, delayMs);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, key, delayMs]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { data: loaded.data, error: loaded.error, loading: loaded.key !== key, reload };
}
