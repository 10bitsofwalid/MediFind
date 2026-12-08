// frontend/src/app/useRealtime.ts
import { useContext } from 'react';
import { RealtimeContext, type RealtimeContextValue } from './RealtimeContext';

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime must be used within a RealtimeProvider');
  }
  return ctx;
}
