// Calls to the API (contract: src/shared/api.ts). A failed call throws ApiError with the
// server's own message.
import type { ErrorResponse } from '../shared/api'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: ErrorResponse | null,
  ) {
    super(message)
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, options: { keepalive?: boolean } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: options.keepalive,
    })
  } catch (e) {
    // A request too big for keepalive throws too: the caller may try again without it.
    if (options.keepalive) throw e
    throw new ApiError('Could not reach the server. Check the connection and try again.', 0, null)
  }
  if (res.status === 204) return undefined as T
  const data = (await res.json().catch(() => null)) as (T & Partial<ErrorResponse>) | null
  if (!res.ok) throw new ApiError(data?.message ?? 'Something went wrong. Try again.', res.status, (data as ErrorResponse | null) ?? null)
  return data as T
}
