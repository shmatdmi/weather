function updateSnowSeason() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Moscow", month: "numeric", day: "numeric",
  }).formatToParts(new Date());
  const month = Number(parts.find(part => part.type === "month").value);
  const day = Number(parts.find(part => part.type === "day").value);
  document.body.classList.toggle("snow-season", month === 12 || month <= 2 || (month === 11 && day === 30));
}

updateSnowSeason();
setInterval(updateSnowSeason, 60 * 1000);
