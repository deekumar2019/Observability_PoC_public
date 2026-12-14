import { createContext, useContext } from 'react';
import type { RouteState } from '@/lib/route';

type RouteContextValue = { route: RouteState; navigate: (patch: Partial<RouteState>) => void };

export const RouteContext = createContext<RouteContextValue | null>(null);

export function useRoute(): RouteContextValue {
  const v = useContext(RouteContext);
  if (!v) throw new Error('useRoute must be used inside RouteContext');
  return v;
}
