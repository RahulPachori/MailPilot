export function emailContext(mail, body, receivedAt = mail.received) {
  const from = mail.from || "";
  const match = /^(.*?)<([^<>]+)>\s*$/.exec(from);
  return {
    mailId: mail.id,
    senderName: match ? match[1].trim().replace(/^"|"$/g, "") : from.includes("@") ? "" : from,
    senderEmail: match?.[2] || (from.includes("@") ? from : ""),
    subject: mail.subject || "",
    receivedAt: receivedAt || null,
    to: mail.to || "",
    cc: mail.cc || "",
    body,
  };
}
