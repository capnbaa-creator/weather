// WMO weather interpretation codes, as used by Open-Meteo.

export type WeatherIcon = "clear" | "partly" | "cloudy" | "fog" | "rain" | "ice" | "snow" | "storm" | "unknown";

export function describeWeather(code: number | null): { icon: WeatherIcon; label: string } {
  if (code === null) return { icon: "unknown", label: "Not available" };
  if (code === 0) return { icon: "clear", label: "Clear" };
  if (code === 1) return { icon: "partly", label: "Mostly clear" };
  if (code === 2) return { icon: "partly", label: "Partly cloudy" };
  if (code === 3) return { icon: "cloudy", label: "Cloudy" };
  if (code === 45 || code === 48) return { icon: "fog", label: "Fog" };
  if (code === 56 || code === 57) return { icon: "ice", label: "Freezing drizzle" };
  if (code >= 51 && code <= 55) return { icon: "rain", label: "Drizzle" };
  if (code === 66 || code === 67) return { icon: "ice", label: "Freezing rain" };
  if (code >= 61 && code <= 65) return { icon: "rain", label: "Rain" };
  if (code >= 71 && code <= 77) return { icon: "snow", label: "Snow" };
  if (code >= 80 && code <= 82) return { icon: "rain", label: "Showers" };
  if (code === 85 || code === 86) return { icon: "snow", label: "Snow showers" };
  if (code >= 95 && code <= 99) return { icon: "storm", label: "Thunderstorms" };
  return { icon: "unknown", label: "Not available" };
}
