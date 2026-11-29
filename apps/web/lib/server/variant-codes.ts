import { randomInt } from "node:crypto";

// Auto-generated variant codes (used when the user leaves SKU/barcode blank).
//
// SKU:      <NAME6>-<6 random chars>   e.g. LINENC-X4T9Q2, readable on receipts.
// Barcode:  EAN-13 in the 200–299 prefix range that GS1 reserves for in-store
//           (internal) barcodes — printable as-is and scannable by any EAN scanner.
//
// Both carry enough entropy (31^6 / 10^9) that collisions are practically
// impossible at store scale; the unique indexes on product_variants remain the
// final guard.

// Ambiguous characters removed (0/O, 1/I/L).
const SUFFIX_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function skuBaseFromProductName(name: string): string {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
  return cleaned.slice(0, 6) || "ITEM";
}

function randomSuffix(length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)];
  return out;
}

export function generateSku(productName: string): string {
  return `${skuBaseFromProductName(productName)}-${randomSuffix(6)}`;
}

/** EAN-13 check digit for the first 12 digits (odd positions ×1, even ×3). */
export function ean13CheckDigit(body12: string): number {
  if (!/^\d{12}$/.test(body12)) throw new Error("EAN-13 body must be exactly 12 digits.");
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(body12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

/** True when the 13 digits satisfy the EAN-13 invariant (sum ≡ 0 mod 10). */
export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

export function generateBarcode(): string {
  let body = "200"; // in-store (internal) range
  for (let i = 0; i < 9; i += 1) body += String(randomInt(10));
  return body + String(ean13CheckDigit(body));
}
