import { useEffect, useState } from 'react';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * A session-scoped copy of localStorage for in-progress screens (the POS cart).
 *
 * - values older than 24 hours are discarded, so a forgotten cart never reappears days later;
 * - the key is suffixed with the signed-in session, so two cashiers sharing one device cannot
 *   see each other's half-finished invoice;
 * - setting an empty value removes the entry instead of storing "[]".
 */
function sessionSuffix() {
  try {
    const token = localStorage.getItem('token') || '';
    return token ? token.slice(-10) : 'guest';
  } catch {
    return 'guest';
  }
}

function buildKey(key) {
  return `${key}:${sessionSuffix()}`;
}

export default function usePersistentState(key, initialValue) {
  const storageKey = buildKey(key);

  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return typeof initialValue === 'function' ? initialValue() : initialValue;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !('value' in parsed)) {
        return typeof initialValue === 'function' ? initialValue() : initialValue;
      }
      if (Date.now() - Number(parsed.savedAt || 0) > MAX_AGE_MS) {
        localStorage.removeItem(storageKey);
        return typeof initialValue === 'function' ? initialValue() : initialValue;
      }
      return parsed.value;
    } catch {
      return typeof initialValue === 'function' ? initialValue() : initialValue;
    }
  });

  useEffect(() => {
    try {
      const isEmpty = value === '' || value === null || value === undefined || (Array.isArray(value) && value.length === 0);
      if (isEmpty) {
        localStorage.removeItem(storageKey);
      } else {
        localStorage.setItem(storageKey, JSON.stringify({ value, savedAt: Date.now() }));
      }
    } catch {
      // Storage can be full or blocked; the screen must keep working regardless.
    }
  }, [storageKey, value]);

  return [value, setValue];
}
