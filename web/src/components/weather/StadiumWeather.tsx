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
 * The stadium's sky, in the stage's bottom-right corner.
 *
 * Today is a fact, not a gamble: when the server has already drawn the day
 * (`actual`) we print the name alone. Tomorrow is a distribution, so every
 * option is listed with its percentage — the numbers add up to 100 and the
 * reader can see that the top line is not a certainty.
 */
export function StadiumWeather() {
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

  return (
    <div className="text-right">
      <div className="text-[10px] font-black uppercase tracking-[0.3em] text-on-surface-variant">
        {tw("title")}
      </div>
      <div className="flex items-center justify-end gap-2">
        <AppIcon
          name={weatherIconKey(current)}
          className="text-2xl text-primary"
        />
        <span className="font-headline text-3xl font-black leading-none text-on-surface">
          {weatherLabel(current, tn)}
        </span>
        {!drawn && lead && (
          <span className="font-mono text-xs tabular-nums text-on-surface-variant">
            {lead.probability}%
          </span>
        )}
      </div>
      {options.length > 0 && (
        <div className="mt-1 text-[10px] leading-relaxed text-on-surface-variant/70">
          {tw("tomorrow")} {formatForecastOptions(options, tn)}
        </div>
      )}
    </div>
  );
}
