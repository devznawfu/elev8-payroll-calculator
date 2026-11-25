/**
 * Pure integer cents & hundredths-of-an-hour math.
 * Money is always integer cents ($21.50 -> 2150).
 * Hours are always integer hundredths (19.25 h -> 1925).
 */

/**
 * Exact half-up integer division for `numerator / denominator`.
 * Denominator must be a positive integer.
 * For positive values: 0.5 rounds up (e.g. 75787.5 -> 75788).
 * For negative values: -0.5 rounds away from zero (-75787.5 -> -75788).
 */
export function roundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new Error('roundHalfUp requires integer numerator and denominator');
  }
  if (denominator <= 0) {
    throw new Error('roundHalfUp requires a positive denominator');
  }
  if (numerator === 0) return 0;

  const sign = numerator < 0 ? -1 : 1;
  const absNum = Math.abs(numerator);
  const quotient = Math.floor(absNum / denominator);
  const remainder = absNum % denominator;
  const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
  return sign * rounded;
}

/**
 * Computes pay in integer cents for a single line item:
 * lineCents = roundHalfUp(hundredths * rateCents * multiplierNum, 100 * multiplierDen)
 */
export function calcLinePayCents(
  hundredths: number,
  rateCents: number,
  multiplierNum = 1,
  multiplierDen = 1,
): number {
  if (hundredths === 0 || rateCents === 0) return 0;
  return roundHalfUp(hundredths * rateCents * multiplierNum, 100 * multiplierDen);
}

/**
 * Parses a decimal string (e.g. "19.25", ".5", "8.", "86.6", "$21.50", "-18") into integer
 * hundredths/cents without floating-point drift. Returns null if invalid or empty (#84, #117).
 */
export function parseScaledInt(raw: string, allowNegative = false): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, '');
  if (cleaned === '') return null;

  const pattern = allowNegative ? /^-?(?:\d+(?:\.\d*)?|\.\d+)$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (!pattern.test(cleaned)) return null;

  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePartRaw = '0', fracPart = ''] = unsigned.split('.');
  const wholePart = wholePartRaw === '' ? '0' : wholePartRaw;

  const whole = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(whole)) return null;

  const padded = fracPart.padEnd(3, '0');
  const firstTwo = Number.parseInt(padded.slice(0, 2), 10);
  const thirdDigit = Number.parseInt(padded.slice(2, 3), 10);
  const carry = thirdDigit >= 5 ? 1 : 0;

  const total = whole * 100 + firstTwo + carry;
  if (!Number.isSafeInteger(total)) return null;
  if (total === 0) return 0;
  return negative ? -total : total;
}

export function parseHoursToHundredths(raw: string): number | null {
  return parseScaledInt(raw, false);
}

export function parseDollarsToCents(raw: string, allowNegative = false): number | null {
  return parseScaledInt(raw, allowNegative);
}

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

export function hoursToHundredths(hours: number): number {
  return Math.round(hours * 100);
}

export function centsToDollars(cents: number): number {
  return cents / 100;
}

export function hundredthsToHours(hundredths: number): number {
  return hundredths / 100;
}

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

export function formatHours(hundredths: number): string {
  if (hundredths === 0) return '0';
  const sign = hundredths < 0 ? '-' : '';
  const abs = Math.abs(hundredths);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${sign}${whole}`;
  if (frac % 10 === 0) return `${sign}${whole}.${frac / 10}`;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

export function formatHoursFixed(hundredths: number): string {
  const sign = hundredths < 0 ? '-' : '';
  const abs = Math.abs(hundredths);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}
