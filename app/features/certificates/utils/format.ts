// How the pages print a certificate's issue date: Cambodia time, like the PDF ("11 December 2026").

const ISSUED_ON = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "long", year: "numeric" });

export function formatIssuedOn(issuedAt: number) {
  return ISSUED_ON.format(new Date(issuedAt));
}
