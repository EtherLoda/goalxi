"use client";

import { useEffect, useState } from "react";
import { api, type WeatherForecastRes } from "./api";

/**
 * Shared forecast fetcher.
 *
 * Two surfaces (the stadium stage and the header pill) want the same
 * hand-full of numbers at the same time; without a cache that is three
 * requests per navigation. The TTL is short on purpose — the forecast is
 * deterministic per day, so the only reason to refetch is a day rollover.
 */
const CACHE_TTL_MS = 5 * 60_000;

const cache = new Map<string, { at: number; value: WeatherForecastRes }>();

/** `YYYY-MM-DD` in UTC, optionally shifted by whole days. */
export function forecastDate(offsetDays = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function useForecast(date: string | null): WeatherForecastRes | null {
  const [state, setState] = useState<{
    date: string;
    value: WeatherForecastRes;
  } | null>(null);

  useEffect(() => {
    if (!date) return;

    let cancelled = false;

    // Everything — cache hit or network — resolves through the same async
    // path so the effect never sets state synchronously (which would
    // cascade a second render before paint).
    const load = async () => {
      const hit = cache.get(date);
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        if (!cancelled) setState({ date, value: hit.value });
        return;
      }

      try {
        const value = await api.weather.getForecast(date);
        cache.set(date, { at: Date.now(), value });
        if (!cancelled) setState({ date, value });
      } catch {
        // Forecasts are decorative: a failure leaves the widget blank
        // rather than breaking the page it sits in.
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [date]);

  return state?.date === date ? state.value : null;
}
