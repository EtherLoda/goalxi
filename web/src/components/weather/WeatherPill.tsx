"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { AppIcon } from "@/components/icons/AppIcon";
import {
  formatForecastOptions,
  weatherIconKey,
  weatherLabel,
} from "@/lib/weather-labels";
import { forecastDate, useForecast } from "@/lib/use-weather";

/**
 * Compact today/tomorrow readout in the header rail.
 *
 * Sits between the season badge and the market icon: same pill language as
 * the season chip, but it is a read-out, not a control. Today's sky is shown
 * as a fact (the day is already drawn); tomorrow's distribution lives in the
 * hover title, where its percentages have room to add up to 100.
 */
export function WeatherPill() {
  const tw = useTranslations("weather");
  const tn = useTranslations("matchInfo");

  const today = useMemo(() => forecastDate(0), []);
  const tomorrow = useMemo(() => forecastDate(1), []);

  const todayForecast = useForecast(today);
  const tomorrowForecast = useForecast(tomorrow);

  const lead = todayForecast?.forecasts?.[0];
  const drawn = todayForecast?.actual ?? null;
  const current = drawn ?? lead?.weather ?? null;
  if (!current) return null;
  const options = tomorrowForecast?.forecasts ?? [];

  const title = [
    `${tw("today")} ${weatherLabel(current, tn)}`,
    options.length > 0
      ? `${tw("tomorrow")} ${formatForecastOptions(options, tn)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <span
      title={title}
      className="hidden sm:inline-flex items-center gap-2 rounded-full border border-white/5 bg-surface-container px-3 py-1.5"
    >
      <AppIcon
        name={weatherIconKey(current)}
        className="text-[14px] text-primary"
      />
      <span className="font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant">
        {weatherLabel(current, tn)}
      </span>
    </span>
  );
}
