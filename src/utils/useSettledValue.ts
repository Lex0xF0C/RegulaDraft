import { useEffect, useState } from 'react';

/** 値の変化が ms ミリ秒止まってから追随する(重い派生計算を入力の合間に走らせないため)。最初の値はすぐ返す。 */
export function useSettledValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return settled;
}
