const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

/** Convert western digits in a number/string to Bangla digits. */
export function toBn(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}
