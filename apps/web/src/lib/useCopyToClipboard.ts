import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../components/ui/Toast';

const DEFAULT_KEY = 'default';

interface CopyToClipboardOptions {
  /** How long `isCopied` stays true after a copy. */
  timeoutMs?: number;
  /** Toast shown when the clipboard write fails. */
  errorMessage?: string;
}

interface CopyToClipboard {
  /** Whether `key` (or the single unkeyed value) was copied within the timeout. */
  isCopied: (key?: string) => boolean;
  /** Copy `value`; pass `key` when one component copies several values. */
  copy: (value: string, key?: string) => Promise<void>;
  reset: () => void;
}

/** Clipboard copy with a short-lived "Copied" state and an error toast on failure. */
export function useCopyToClipboard({
  timeoutMs = 2000,
  errorMessage = 'Could not copy the link',
}: CopyToClipboardOptions = {}): CopyToClipboard {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const reset = useCallback(() => {
    clearTimeout(timer.current);
    setCopiedKey(null);
  }, []);

  const copy = useCallback(
    async (value: string, key: string = DEFAULT_KEY) => {
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        toast.error(errorMessage);
        return;
      }
      clearTimeout(timer.current);
      setCopiedKey(key);
      timer.current = setTimeout(() => setCopiedKey(null), timeoutMs);
    },
    [errorMessage, timeoutMs]
  );

  const isCopied = useCallback((key: string = DEFAULT_KEY) => copiedKey === key, [copiedKey]);

  return { isCopied, copy, reset };
}
