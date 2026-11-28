import { err, type Result } from '@flowtask/shared';

/**
 * Errors whose message is safe to show to API clients.
 *
 * Services return a DomainError for expected business failures (not found,
 * permission denied, conflicts, validation). Any other Error is treated as an
 * internal failure by the API layer: it is logged and replaced with a generic
 * message, so database errors (which may contain SQL) never reach clients.
 */
export type DomainErrorCode = 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT';

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Unknown error');
}

/** Run `fn`, returning anything it throws as `err(mapError(error))`. */
export async function attemptWith<T, E>(
  mapError: (error: Error) => E,
  fn: () => Promise<Result<T, E>>
): Promise<Result<T, E>> {
  try {
    return await fn();
  } catch (error) {
    return err(mapError(toError(error)));
  }
}

/** Run `fn`, returning anything it throws as `err(toError(error))`. */
export function attempt<T>(fn: () => Promise<Result<T, Error>>): Promise<Result<T, Error>> {
  return attemptWith((error) => error, fn);
}
