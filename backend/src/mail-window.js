import { DateTime } from "luxon";

export const mailRetentionDays = 7;

export function mailboxTime(zone, instant = new Date(Date.now())) {
  const date = DateTime.fromJSDate(instant, { zone: zone || "Asia/Kolkata" });
  return date.isValid ? date : DateTime.fromJSDate(instant, { zone: "Asia/Kolkata" });
}

export function retentionWindow(zone, instant) {
  const now = mailboxTime(zone, instant);
  const today = now.startOf("day");
  return { now, start: today.minus({ days: mailRetentionDays - 1 }), end: today.plus({ days: 1 }) };
}

export function mailExpiry(received, zone) {
  return mailboxTime(zone, received).startOf("day").plus({ days: mailRetentionDays }).toJSDate();
}
