import React from "react";

const mailDate = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });
const mailTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function MailTimestamp({ value }) {
  const time = value == null ? null : new Date(value);
  if (!time || !Number.isFinite(time.getTime())) return null;
  return <time className="mail-timestamp" dateTime={time.toISOString()}>
    <span>{mailDate.format(time)}</span>{" "}<span>{mailTime.format(time)}</span>
  </time>;
}
