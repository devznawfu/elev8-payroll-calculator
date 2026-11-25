import { describe, expect, it } from 'vitest';
import {
  calcLinePayCents,
  centsToDollars,
  dollarsToCents,
  formatHours,
  formatHoursFixed,
  formatMoney,
  hoursToHundredths,
  hundredthsToHours,
  parseDollarsToCents,
  parseHoursToHundredths,
  parseScaledInt,
  roundHalfUp,
} from '../money';

describe('money & integer scaling', () => {
  it('rounds exact half-up on positive and negative numerators', () => {
    expect(roundHalfUp(0, 100)).toBe(0);
    expect(roundHalfUp(757875, 10)).toBe(75788);
    expect(roundHalfUp(757874, 10)).toBe(75787);
    expect(roundHalfUp(-757875, 10)).toBe(-75788);
    expect(roundHalfUp(-757874, 10)).toBe(-75787);
  });

  it('throws on non-integer or non-positive denominator in roundHalfUp', () => {
    expect(() => roundHalfUp(1.5, 2)).toThrow();
    expect(() => roundHalfUp(5, 0)).toThrow();
    expect(() => roundHalfUp(5, -2)).toThrow();
  });

  it('computes 23.5 h × $21.50 × 1.5 (= 23.5 × $32.25) as $757.88', () => {
    expect(calcLinePayCents(2350, 2150, 3, 2)).toBe(75788);
    expect(calcLinePayCents(0, 2150, 3, 2)).toBe(0);
    expect(calcLinePayCents(1000, 0, 1, 1)).toBe(0);
    expect(calcLinePayCents(725, 2000)).toBe(14500);
  });

  it('parses decimal hours and dollar strings accurately without float drift', () => {
    expect(parseHoursToHundredths('19.25')).toBe(1925);
    expect(parseHoursToHundredths('86.6')).toBe(8660);
    expect(parseHoursToHundredths('0')).toBe(0);
    expect(parseHoursToHundredths('12.345')).toBe(1235);
    expect(parseHoursToHundredths('12.344')).toBe(1234);
    expect(parseHoursToHundredths('.5')).toBe(50);
    expect(parseHoursToHundredths('.25')).toBe(25);
    expect(parseHoursToHundredths('8.')).toBe(800);
    expect(parseHoursToHundredths('')).toBeNull();
    expect(parseHoursToHundredths('abc')).toBeNull();
    expect(parseHoursToHundredths('-5')).toBeNull();

    expect(parseDollarsToCents('$2,118.00')).toBe(211800);
    expect(parseDollarsToCents('-18.50', true)).toBe(-1850);
    expect(parseDollarsToCents('-.5', true)).toBe(-50);
    expect(Object.is(parseDollarsToCents('-0', true), 0)).toBe(true);
    expect(Object.is(parseDollarsToCents('-0.00', true), 0)).toBe(true);
    expect(parseDollarsToCents('-18.50', false)).toBeNull();
    expect(parseScaledInt('99999999999999999999999999999')).toBeNull();
  });

  it('converts and formats money and hours', () => {
    expect(dollarsToCents(21.5)).toBe(2150);
    expect(centsToDollars(2150)).toBe(21.5);
    expect(hoursToHundredths(19.25)).toBe(1925);
    expect(hundredthsToHours(1925)).toBe(19.25);

    expect(formatMoney(211800)).toBe('$2,118.00');
    expect(formatMoney(-1800)).toBe('-$18.00');

    expect(formatHours(0)).toBe('0');
    expect(formatHours(1925)).toBe('19.25');
    expect(formatHours(8660)).toBe('86.6');
    expect(formatHours(1200)).toBe('12');
    expect(formatHours(-550)).toBe('-5.5');

    expect(formatHoursFixed(1200)).toBe('12.00');
    expect(formatHoursFixed(-550)).toBe('-5.50');
  });
});
