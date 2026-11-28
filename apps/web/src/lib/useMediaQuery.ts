import { useEffect, useState } from 'react';

/** Live `window.matchMedia(query).matches`. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Below Tailwind's `md` breakpoint (768px): phones get the list view by default. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 767.98px)');
}
