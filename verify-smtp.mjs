import { verifyEmail } from "./email-alerts.mjs";

try {
  await verifyEmail(new URL("./smtp-credentials.json", import.meta.url));
  console.log("Подключение к Яндекс Почте и авторизация проверены.");
} catch (error) {
  console.error(`Не удалось подключиться к почте: ${error.message}`);
  process.exitCode = 1;
}
