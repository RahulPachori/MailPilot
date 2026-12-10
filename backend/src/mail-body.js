export const mailBodyVersion = 3;

export function stripMailComments(value = "") {
  return value.replace(/(?:<|&(?:amp;)*lt;|&#0*60;|&#x0*3c;)!--[\s\S]*?(?:--!?(?:>|&(?:amp;)*gt;|&#0*62;|&#x0*3e;)|$)/gi, "");
}
