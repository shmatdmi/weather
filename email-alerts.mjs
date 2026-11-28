import { readFile } from "node:fs/promises";
import nodemailer from "nodemailer";

async function getMailer(credentialsFile) {
  const { user, password, recipient } = JSON.parse(await readFile(credentialsFile, "utf8"));
  if (![user, password, recipient].every(value => typeof value === "string" && value.trim())) {
    throw new Error("Не заданы параметры почты для уведомлений");
  }
  const transport = nodemailer.createTransport({
    host: "smtp.yandex.ru", port: 465, secure: true,
    auth: { user, pass: password },
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  return { user, recipient, transport };
}

export async function verifyEmail(credentialsFile) {
  const { transport } = await getMailer(credentialsFile);
  await transport.verify();
}

export async function sendTestEmail(credentialsFile) {
  const { user, recipient, transport } = await getMailer(credentialsFile);
  await transport.sendMail({
    from: user, to: recipient,
    subject: "ZONT: проверка уведомлений",
    text: "Это проверочное письмо системы уведомлений ZONT. Оно не означает, что давление в котле низкое.",
  });
}

export async function sendPressureEmail(credentialsFile, { pressure, time }) {
  const { user, recipient, transport } = await getMailer(credentialsFile);
  const when = new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow",
  }).format(new Date(time));
  const value = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(pressure);
  await transport.sendMail({
    from: user, to: recipient,
    subject: "ZONT: низкое давление теплоносителя",
    text: `Давление теплоносителя опустилось ниже 1 бар.\n\nПоказание: ${value} бар.\nВремя показания: ${when} (Москва).\n\nДанные получены от термостата ZONT.`,
  });
}
