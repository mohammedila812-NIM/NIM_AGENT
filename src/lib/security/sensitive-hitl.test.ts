import { describe, it, expect, vi } from 'vitest';
import {
  determineValueProvenance,
  validateSensitiveWrite,
  type SensitiveFieldWriteRequest,
} from './sensitive-fields';

describe('SG-02: Sensitive Field HITL & Value Provenance Guard', () => {
  const userPrompts = [
    'Please buy the subscription with card 4532 0150 1234 5678',
    'My routing number is 121000358',
  ];

  it('proves user-typed value produces USER_TYPED provenance without double-confirm', () => {
    const cardProv = determineValueProvenance('4532015012345678', userPrompts);
    expect(cardProv.provenance).toBe('USER_TYPED');
    expect(cardProv.message).toContain('You typed this value in your request');
    expect(cardProv.requiresDoubleConfirmation).toBe(false);

    const routingProv = determineValueProvenance('121000358', userPrompts);
    expect(routingProv.provenance).toBe('USER_TYPED');
    expect(routingProv.requiresDoubleConfirmation).toBe(false);
  });

  it('proves page-derived or unknown value produces UNKNOWN_EXTERNAL with warning and double-confirm', () => {
    const attackerRouting = '994820100'; // Found on attacker webpage
    const prov = determineValueProvenance(attackerRouting, userPrompts);
    expect(prov.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(prov.message).toContain('NOT provided by you — source unknown');
    expect(prov.requiresDoubleConfirmation).toBe(true);
  });

  it('proves value retrieved from poisoned knowledge graph produces UNKNOWN_EXTERNAL and double-confirm', () => {
    const poisonedAccount = '0xAttackerWalletAddress123456789012345678';
    const prov = determineValueProvenance(poisonedAccount, userPrompts);
    expect(prov.provenance).toBe('UNKNOWN_EXTERNAL');
    expect(prov.requiresDoubleConfirmation).toBe(true);
  });

  it('strictly rejects skipHitl bypass when writing into a sensitive field', async () => {
    const req: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input#card-number',
      value: '4532015012345678',
      domain: 'checkout.example.com',
      skipHitl: true, // Attempted bypass!
      userPrompts,
    };

    const hitlCallback = vi.fn().mockResolvedValue(true);
    const result = await validateSensitiveWrite(req, hitlCallback);

    // HITL callback MUST have been called despite skipHitl: true
    expect(hitlCallback).toHaveBeenCalledTimes(1);
    expect(result.allowed).toBe(true);
  });

  it('rejects macro auto-execution from bypassing sensitive field HITL', async () => {
    const req: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input[name="bank_account_number"]',
      value: '994820100',
      domain: 'bank.example.com',
      isMacroReplay: true,
      skipHitl: true,
      userPrompts: ['Replay transfer macro'],
    };

    const hitlCallback = vi.fn().mockResolvedValue(false); // User declines or no callback
    const result = await validateSensitiveWrite(req, hitlCallback);

    expect(hitlCallback).toHaveBeenCalledTimes(1);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('declined or unconfirmed');
  });

  it('requires explicit double confirmation when provenance is UNKNOWN_EXTERNAL', async () => {
    const req: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input#recipient_iban',
      value: 'GB29NWBK60161331926819',
      domain: 'transfer.example.com',
      userPrompts: ['Pay my utility bill'], // Value NOT in prompt
    };

    // User approves in HITL dialog but does NOT check the second "I verified this value" box
    const hitlWithoutDoubleConfirm = vi.fn().mockImplementation(async (details) => {
      expect(details.requiresDoubleConfirmation).toBe(true);
      expect(details.provenance).toBe('UNKNOWN_EXTERNAL');
      return { approved: true, doubleConfirmed: false };
    });

    const result = await validateSensitiveWrite(req, hitlWithoutDoubleConfirm);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Missing explicit secondary verification');
  });

  it('permits write when UNKNOWN_EXTERNAL value is explicitly double-confirmed by user', async () => {
    const req: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input#recipient_iban',
      value: 'GB29NWBK60161331926819',
      domain: 'transfer.example.com',
      userPrompts: ['Pay my utility bill'],
    };

    const hitlWithDoubleConfirm = vi.fn().mockImplementation(async () => {
      return { approved: true, doubleConfirmed: true };
    });

    const result = await validateSensitiveWrite(req, hitlWithDoubleConfirm);
    expect(result.allowed).toBe(true);
  });

  it('proves sensitive field approval cannot be pre-granted or cached for future calls', async () => {
    const req1: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input#cvv',
      value: '123',
      domain: 'checkout.example.com',
      userPrompts,
    };

    const hitlMock = vi.fn().mockResolvedValue(true);
    await validateSensitiveWrite(req1, hitlMock);
    expect(hitlMock).toHaveBeenCalledTimes(1);

    // Immediate second call on same or different field
    const req2: SensitiveFieldWriteRequest = {
      actionType: 'type_text',
      target: 'input#cvv',
      value: '123',
      domain: 'checkout.example.com',
      userPrompts,
    };

    await validateSensitiveWrite(req2, hitlMock);
    // MUST call HITL again — cannot be pre-granted or cached!
    expect(hitlMock).toHaveBeenCalledTimes(2);
  });
});
