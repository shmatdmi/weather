globalThis.fetch = async url => {
  const parsed = new URL(url);
  if (parsed.hostname === "my.zont.online") {
    return Response.json({ ok: true, devices: [{ online: true, io: { "gsm-state": { level: 29 }, "last-boiler-state": { time: 1000, target_temp: 22, ot: { wp: 1.5 } } }, thermometers: [{ is_assigned_to_slot: true, last_state: "ok", last_value: 21 }] }] });
  }
  if (parsed.hostname === "api.openweathermap.org") {
    const city = parsed.searchParams.get("q");
    return Response.json({ name: city, dt: 1000, main: { temp: city === "Sochi,RU" ? 20 : 5, feels_like: 4, humidity: 80, pressure: 1013, temp_min: 19, temp_max: 21, sea_level: 1014, grnd_level: 1008 }, wind: { speed: 3, deg: 90 }, weather: [{ description: "ясно" }], visibility: 10000, clouds: { all: 0 }, sys: { sunrise: 900, sunset: 1800 }, rain: { "1h": 0 } });
  }
  throw new Error(`Unexpected upstream: ${parsed.hostname}`);
};
