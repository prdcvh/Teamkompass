import { WeatherProvider } from '../app/core/weather/weather-provider';

/** Festes Beispielwetter (kalt, Regen), damit Wetter und Kleidungsgrafik mitgemessen werden. */
export class SampleWeatherProvider extends WeatherProvider {
  async fetchDay(_coords: unknown, date: string): Promise<unknown> {
    const time = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
    const all = (value: number) => time.map(() => value);
    return { hourly: { time, temperature_2m: all(3), apparent_temperature: all(-1), precipitation_probability: all(80), precipitation: all(1.2), wind_speed_10m: all(25), weather_code: all(63) } };
  }
}
