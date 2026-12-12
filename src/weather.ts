import { prng, smooth } from './terrain';

export function createWeather(seed: string, elapsed = 0) {
  const phase = prng(seed + '/weather')() * Math.PI * 2;
  const wind = { time: elapsed, storm: 0, x: 0, z: 0 };
  let front = -1, arrival = 0, duration = 0;
  function update(dt: number) {
    wind.time += dt;
    const t = wind.time;
    // A passing front every few minutes. The gradual leading and trailing edges
    // let the driver see it coming and keep the first stretch clear.
    const cycle = Math.floor(t / 375);
    if (cycle !== front) {
      front = cycle;
      const dice = prng(seed + '/front/' + cycle);
      arrival = 137 + dice() * 145;
      duration = 54 + dice() * 27;
    }
    const age = t - cycle * 375 - arrival;
    wind.storm = smooth(age / 22) * smooth((duration - age) / 24);
    const gust = Math.sin(t * 0.53 + phase) * 0.6 + Math.sin(t * 0.15 - phase) * 0.54;
    wind.x = 2.4 + gust + wind.storm * (13 + gust * 2);
    wind.z = (1 + 3 * wind.storm) * Math.sin(t * 0.042 + phase);
    return wind;
  }
  update(0);
  return { wind, update };
}
export type Wind = ReturnType<typeof createWeather>['wind'];
