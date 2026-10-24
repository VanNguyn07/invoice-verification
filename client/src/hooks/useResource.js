import { useEffect, useRef, useState, useCallback } from 'react';
export function useResource(loader, deps = []) {
  const [data, setData] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    generation = useRef(0),
    alive = useRef(true);
  const load = useCallback(async (quiet = false) => {
    const n = ++generation.current;
    if (!quiet) setLoading(true);
    try {
      const result = await loader();
      if (alive.current && n === generation.current) {
        setData(result);
        setError('');
      }
      return result;
    } catch (e) {
      if (alive.current && n === generation.current) setError(e.message);
      return null;
    } finally {
      if (alive.current && n === generation.current) setLoading(false);
    }
  }, deps);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [load]);
  return { data, loading, error, reload: load, setData };
}
