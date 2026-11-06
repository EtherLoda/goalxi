import type { MaterialIconName } from "@/components/icons/AppIcon";

/**
 * Localised names for `WeatherType` values.
 *
 * The engine speaks `sunny | cloudy | rainy | windy | foggy | snowy |
 * stormy`; every surface that shows a forecast has to translate that into
 * the player's language instead of printing the enum. Keep the mapping in
 * one place so the match dossier and the pre-match card can't drift.
 */
const WEATHER_KEYS: Record<string, string> = {
  sunny: "weatherSunny",
  cloudy: "weatherCloudy",
  rainy: "weatherRainy",
  windy: "weatherWindy",
  foggy: "weatherFoggy",
  snowy: "weatherSnowy",
  stormy: "weatherStormy",
};

/** `matchInfo` translator (the namespace that owns the keys above). */
type WeatherTranslate = (key: string) => string;

export function weatherLabel(weather: string, t: WeatherTranslate): string {
  const key = WEATHER_KEYS[weather.toLowerCase()];
  return key ? t(key) : weather;
}

/** Icon name for a weather value (clients map these onto `<AppIcon>`). */
export function weatherIconKey(weather: string): MaterialIconName {
  switch (weather.toLowerCase()) {
    case "sunny":
      return "wb_sunny";
    case "cloudy":
      return "cloud";
    case "rainy":
      return "rainy";
    case "windy":
      return "air";
    case "foggy":
      return "foggy";
    case "snowy":
      return "ac_unit";
    case "stormy":
      return "thunderstorm";
    default:
      return "help_outline";
  }
}

/**
 * Renders a forecast distribution as "多云 52% · 晴 32% · 雨 16%".
 *
 * A forecast is a distribution: showing only the top option's percentage
 * reads as "52% cloudy, 48% ... something", so callers that have the room
 * should print every option — the numbers always add up to 100.
 */
export function formatForecastOptions(
  options: { weather: string; probability: number }[],
  t: WeatherTranslate,
): string {
  return options
    .map((option) => `${weatherLabel(option.weather, t)} ${option.probability}%`)
    .join(" · ");
}
