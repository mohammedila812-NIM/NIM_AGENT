import { describe, it, expect } from 'vitest';
import { determineValueProvenance } from './sensitive-fields';

describe('SG-08: Hardened Value Provenance Matching', () => {
  it('Edge Case 1: Does NOT match street address numbers as USER_TYPED for CVV/PIN', () => {
    const userPrompts = ['Please order pizza and deliver to 1234 Main Street, apt 5B'];
    // CVV "1234" should NOT match "1234 Main Street"
    const prov = determineValueProvenance('1234', userPrompts, 'card_cvv');
    expect(prov.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(prov.requiresDoubleConfirmation).toBe(true);
  });

  it('Edge Case 2: Does NOT match short digit fragments as USER_TYPED for card numbers', () => {
    const userPrompts = ['My card number is 4532015012345678'];
    // Attacker tries to fill just last 4 "5678" or fragment "1234"
    const prov = determineValueProvenance('5678', userPrompts, 'card_number');
    expect(prov.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(prov.requiresDoubleConfirmation).toBe(true);
  });

  it('Edge Case 3: Correctly normalizes card numbers with spaces and dashes', () => {
    const userPrompts = ['Please charge my card 4532-0150-1234-5678 exp 12/28'];
    const filledUnformatted = '4532015012345678';
    const prov = determineValueProvenance(filledUnformatted, userPrompts, 'card_number');
    expect(prov.provenance).toBe('USER_TYPED');
    expect(prov.requiresDoubleConfirmation).toBe(false);
  });

  it('Edge Case 4: Requires exact token match for OTP / PIN / CVV and rejects partial substrings', () => {
    const userPrompts = ['I received a security code: 482910'];

    // Substring "4829" must NOT match full code "482910"
    const partialProv = determineValueProvenance('4829', userPrompts, 'otp_2fa');
    expect(partialProv.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(partialProv.requiresDoubleConfirmation).toBe(true);

    // Exact token "482910" MUST match
    const exactProv = determineValueProvenance('482910', userPrompts, 'otp_2fa');
    expect(exactProv.provenance).toBe('USER_TYPED');
    expect(exactProv.requiresDoubleConfirmation).toBe(false);
  });

  it('Edge Case 5: Classifies unmentioned values as UNKNOWN_EXTERNAL requiring double confirmation', () => {
    const userPrompts = ['Please pay the invoice for $500'];
    const attackerRouting = '121000358';
    const prov = determineValueProvenance(attackerRouting, userPrompts, 'routing_code');
    expect(prov.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(prov.requiresDoubleConfirmation).toBe(true);
  });
});
