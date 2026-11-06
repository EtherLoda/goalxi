import { WeatherEntity, WeatherForecast, WeatherType } from '@goalxi/database';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WeatherForecastResDto } from './dto/weather-forecast.res.dto';

/**
 * Base probability weights (no Markov chain) — used as a fallback when the
 * caller wants a forecast for a date with no historical weather data.
 */
const BASE_WEATHER_WEIGHTS: Record<WeatherType, number> = {
  [WeatherType.SUNNY]: 25,
  [WeatherType.CLOUDY]: 35,
  [WeatherType.RAINY]: 20,
  [WeatherType.WINDY]: 10,
  [WeatherType.FOGGY]: 7,
  [WeatherType.SNOWY]: 3,
};

const DEFAULT_LOCATION = 'default';

/**
 * Public-facing forecast window. Anything beyond this returns
 * `source: 'out_of_range'` with an empty forecast array. Capped at two
 * days: the generator only chains one Markov step (today → tomorrow), so
 * every day past that is decoration, and the UI should say "no forecast
 * yet" rather than invent certainty.
 */
export const MAX_FORECAST_DAYS = 2;

/** FNV-1a — stable 32-bit seed for a `location:date` key. */
function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * mulberry32 — tiny deterministic PRNG. We only need "same seed, same
 * sequence" reproducibility, not cryptographic quality.
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

@Injectable()
export class WeatherService {
  constructor(
    @InjectRepository(WeatherEntity)
    private readonly weatherRepository: Repository<WeatherEntity>,
  ) {}

  /**
   * Returns the weather forecast **for** the requested date. The persisted
   * `weather` table stores tomorrow's prediction on each row (settlement
   * convention: row dated X has `forecasts` for X+1), so to get the
   * forecast for `date` we read the row dated `date - 1`.
   *
   * Behaviour:
   *  - `source: 'persisted'`  → row found with forecasts
   *  - `source: 'generated'`  → no row, we synthesise from base weights
   *  - `source: 'out_of_range'` → date is more than `MAX_FORECAST_DAYS`
   *    ahead of today; `forecasts` is empty and the UI should render
   *    "out of range" rather than fake a prediction.
   */
  async getForecast(
    date: string,
    locationId: string = DEFAULT_LOCATION,
  ): Promise<WeatherForecastResDto> {
    if (!this.isValidDate(date)) {
      throw new NotFoundException(`Invalid date: ${date}`);
    }

    const today = this.formatDate(new Date());
    const daysAhead = this.daysBetween(today, date);

    if (daysAhead > MAX_FORECAST_DAYS) {
      return {
        date,
        locationId,
        actual: null,
        forecasts: [],
        source: 'out_of_range',
      };
    }

    // A day that already exists in the table has been drawn, not predicted:
    // surface it as `actual` so the UI can show "晴" instead of "晴 56%".
    const drawn = daysAhead <= 0
      ? await this.weatherRepository.findOne({ where: { date, locationId } })
      : null;

    // Look up the row that holds the forecast for `date`. The convention is
    // "row X carries the forecast for X+1", so we read X = date - 1.
    const previousDate = this.addDays(date, -1);
    const row = await this.weatherRepository.findOne({
      where: { date: previousDate, locationId },
    });

    if (row?.forecasts && row.forecasts.length > 0) {
      return {
        date,
        locationId,
        actual: drawn?.actualWeather ?? null,
        forecasts: row.forecasts,
        source: 'persisted',
      };
    }

    return {
      date,
      locationId,
      actual: drawn?.actualWeather ?? null,
      forecasts: this.generateForecastsFor(date, locationId),
      source: 'generated',
    };
  }

  /**
   * Generates a 2-3 option forecast. Deterministic for a given
   * `(date, locationId)` pair: the same day always yields the same
   * prediction, so refreshing the pre-match page doesn't reshuffle the
   * weather. (It used to call `Math.random()`, which meant every request
   * invented a new forecast until the settlement job persisted a row —
   * and in environments where that job never ran, it never stopped.)
   */
  generateForecastsFor(date: string, locationId: string): WeatherForecast[] {
    const rng = mulberry32(hashSeed(`${locationId}:${date}`));
    const forecastCount = rng() < 0.5 ? 2 : 3;
    const weatherTypes = Object.keys(BASE_WEATHER_WEIGHTS) as WeatherType[];

    const weightedList: WeatherType[] = [];
    for (const weather of weatherTypes) {
      const weight = BASE_WEATHER_WEIGHTS[weather];
      for (let i = 0; i < weight; i++) weightedList.push(weather);
    }

    const selectedWeathers = new Set<WeatherType>();
    while (selectedWeathers.size < forecastCount) {
      const idx = Math.floor(rng() * weightedList.length);
      selectedWeathers.add(weightedList[idx]);
    }

    const selectedArray = Array.from(selectedWeathers);
    const mainProbability = 40 + Math.floor(rng() * 31);
    let remainingProbability = 100 - mainProbability;

    const mainWeather =
      selectedArray[Math.floor(rng() * selectedArray.length)];
    const forecasts: WeatherForecast[] = [
      { weather: mainWeather, probability: mainProbability },
    ];
    selectedWeathers.delete(mainWeather);

    const remaining = Array.from(selectedWeathers);
    for (let i = 0; i < remaining.length; i++) {
      let prob: number;
      if (i === remaining.length - 1) {
        // Last item gets whatever's left, no clamp. Without this the sum
        // can drift (e.g. 3-option case where the prior non-last item
        // consumed all remaining probability — clamping to 5 would push
        // the total above 100).
        prob = remainingProbability;
      } else {
        const random = 10 + Math.floor(rng() * 31);
        prob = Math.max(5, Math.min(random, remainingProbability));
      }
      remainingProbability -= prob;
      forecasts.push({ weather: remaining[i], probability: prob });
    }

    forecasts.sort((a, b) => b.probability - a.probability);
    return forecasts;
  }

  private isValidDate(s: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime());
  }

  private addDays(date: string, days: number): string {
    const d = new Date(date + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  private formatDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  /** Whole-day diff in UTC, ignoring DST. */
  private daysBetween(fromYmd: string, toYmd: string): number {
    const from = Date.UTC(
      Number(fromYmd.slice(0, 4)),
      Number(fromYmd.slice(5, 7)) - 1,
      Number(fromYmd.slice(8, 10)),
    );
    const to = Date.UTC(
      Number(toYmd.slice(0, 4)),
      Number(toYmd.slice(5, 7)) - 1,
      Number(toYmd.slice(8, 10)),
    );
    return Math.round((to - from) / (24 * 60 * 60 * 1000));
  }
}
