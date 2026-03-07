import type { Tool } from "../types.ts";

type CurrentWeather = {
  temperature_2m: number;
  relative_humidity_2m: number;
  apparent_temperature: number;
  wind_speed_10m: number;
  weather_code: number;
};

type DailyWeather = {
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  precipitation_sum: number[];
  precipitation_probability_max: number[];
  sunrise: string[];
  sunset: string[];
};

type WeatherResponse = {
  current: CurrentWeather;
  daily: DailyWeather;
};

const WEATHER_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

const LAT = 47.6062;
const LON = -122.3321;

const tool: Tool = {
  name: "seattleweather",
  description: "Current Seattle weather report",
  trigger: { type: "command" },
  async run(ctx) {
    if (ctx.kind !== "command") return;

    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(LAT));
    url.searchParams.set("longitude", String(LON));
    url.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code");
    url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset");
    url.searchParams.set("temperature_unit", "fahrenheit");
    url.searchParams.set("wind_speed_unit", "mph");
    url.searchParams.set("precipitation_unit", "inch");
    url.searchParams.set("timezone", "America/Los_Angeles");
    url.searchParams.set("forecast_days", "1");

    const res = await fetch(url.toString());
    if (!res.ok) {
      await ctx.reply("Failed to fetch weather data.");
      return;
    }

    const data = (await res.json()) as WeatherResponse;
    const { current, daily } = data;
    const condition = WEATHER_CODES[current.weather_code] ?? `Code ${current.weather_code}`;

    const sunrise = daily.sunrise[0]?.split("T")[1] ?? "—";
    const sunset = daily.sunset[0]?.split("T")[1] ?? "—";

    const lines = [
      `Seattle Weather`,
      `${condition}`,
      ``,
      `Now: ${current.temperature_2m}°F (feels ${current.apparent_temperature}°F)`,
      `High: ${daily.temperature_2m_max[0]}°F / Low: ${daily.temperature_2m_min[0]}°F`,
      `Humidity: ${current.relative_humidity_2m}%`,
      `Wind: ${current.wind_speed_10m} mph`,
      `Rain: ${daily.precipitation_sum[0]}" (${daily.precipitation_probability_max[0]}% chance)`,
      `Sunrise: ${sunrise} / Sunset: ${sunset}`,
    ];

    await ctx.reply(lines.join("\n"));
  },
};

export default tool;
