import { sendTestEmail } from "./email-alerts.mjs";

try {
  await sendTestEmail(new URL("./smtp-credentials.json", import.meta.url));
  console.log("Проверочное письмо передано почтовому серверу.");
} catch (error) {
  console.error(`Не удалось отправить проверочное письмо: ${error.message}`);
  process.exitCode = 1;
}
