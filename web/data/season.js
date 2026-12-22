function updateSeason() {
  const month = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Moscow", month: "numeric",
  }).format(new Date()));
  const season = month >= 3 && month <= 5 ? "spring"
    : month >= 6 && month <= 8 ? "summer"
    : month >= 9 && month <= 11 ? "autumn" : "winter";
  for (const name of ["winter", "spring", "summer", "autumn"]) {
    document.body.classList.toggle(`season-${name}`, name === season);
  }
}

updateSeason();
setInterval(updateSeason, 60 * 1000);
