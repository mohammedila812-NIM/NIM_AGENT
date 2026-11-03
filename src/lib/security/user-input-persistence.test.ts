import { describe, it, expect, beforeEach } from 'vitest';
import {
  hasSensitiveUserValues,
  redactSensitiveText,
} from './redact';
import { saveTask, loadTask, saveMacro, loadMacro } from '../storage/tasks';
import { upsertNode, clearGraph } from '../knowledge/graph-db';

describe('SG-07: Sensitive User Input Masking and Persistence Guard', () => {
  beforeEach(async () => {
    // Reset chrome.storage.local mock
    await chrome.storage.local.clear();
    await clearGraph().catch(() => {});
  });

  describe('hasSensitiveUserValues classifier', () => {
    it('detects Luhn-valid credit card numbers', () => {
      expect(hasSensitiveUserValues('My card is 4111 1111 1111 1111')).toBe(true);
      expect(hasSensitiveUserValues('Random numbers 1234 5678 9012 3456')).toBe(false); // fails Luhn
    });

    it('detects standalone IBANs', () => {
      expect(hasSensitiveUserValues('Wire money to GB82WEST12345698765432')).toBe(true);
      expect(hasSensitiveUserValues('Just some text without IBAN')).toBe(false);
    });

    it('detects crypto wallet addresses (EVM, BTC, Solana)', () => {
      // EVM
      expect(hasSensitiveUserValues('Send ETH to 0x71C84517575E871674b33707ec44400E7e3532aC')).toBe(true);
      // BTC Bech32
      expect(hasSensitiveUserValues('Send BTC to bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe(true);
      // Solana
      expect(hasSensitiveUserValues('Solana address 4Nd1mBQtrMJVYVfKf2PJy9NZBind3KPCTb8q46M9gYF8')).toBe(true);
    });

    it('detects government IDs (SSN, Aadhaar, PAN)', () => {
      expect(hasSensitiveUserValues('My SSN is 000-12-3456')).toBe(true);
      expect(hasSensitiveUserValues('Aadhaar: 1234 5678 9012')).toBe(true);
      expect(hasSensitiveUserValues('PAN card ABCDE1234F')).toBe(true);
    });

    it('detects contextual OTPs / 2FA codes', () => {
      expect(hasSensitiveUserValues('Enter OTP: 492019')).toBe(true);
      expect(hasSensitiveUserValues('Your 2fa code is 123456')).toBe(true);
      expect(hasSensitiveUserValues('PIN: 8492')).toBe(true);
      expect(hasSensitiveUserValues('Meeting room 1234')).toBe(false);
    });

    it('returns false for normal browsing queries', () => {
      expect(hasSensitiveUserValues('Find best wireless noise canceling headphones on Amazon under $200')).toBe(false);
      expect(hasSensitiveUserValues('Read the top news headlines on bbc.com')).toBe(false);
    });
  });

  describe('redactSensitiveText extended redactions', () => {
    it('redacts standalone IBANs', () => {
      const out = redactSensitiveText('Transfer to GB82WEST12345698765432 now');
      expect(out).not.toContain('GB82WEST12345698765432');
      expect(out).toContain('[REDACTED_IBAN]');
    });

    it('redacts crypto wallet addresses', () => {
      const evm = redactSensitiveText('Pay to 0x71C84517575E871674b33707ec44400E7e3532aC on mainnet');
      expect(evm).not.toContain('0x71C84517575E871674b33707ec44400E7e3532aC');
      expect(evm).toContain('[REDACTED_WALLET]');

      const btc = redactSensitiveText('BTC address bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
      expect(btc).not.toContain('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
      expect(btc).toContain('[REDACTED_WALLET]');
    });

    it('redacts PAN and Aadhaar government IDs', () => {
      const pan = redactSensitiveText('My tax PAN is ABCDE1234F');
      expect(pan).not.toContain('ABCDE1234F');
      expect(pan).toContain('[REDACTED_GOV_ID]');

      const aadhaar = redactSensitiveText('Aadhaar: 1234 5678 9012');
      expect(aadhaar).not.toContain('1234 5678 9012');
      expect(aadhaar).toContain('[REDACTED_GOV_ID]');
    });

    it('redacts contextual OTPs', () => {
      const otp = redactSensitiveText('Please use OTP: 492019 to login');
      expect(otp).not.toContain('492019');
      expect(otp).toContain('[REDACTED_OTP]');
    });
  });

  describe('Storage persistence redaction', () => {
    it('redacts sensitive values in saveTask instruction and result', async () => {
      await saveTask({
        taskId: 'test-task-1',
        instruction: 'Pay using card 4532 0150 1234 5678 and OTP: 981244',
        status: 'done',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        result: 'Confirmed payment for card 4532 0150 1234 5678 to GB82WEST12345698765432',
      });

      const loaded = await loadTask('test-task-1');
      expect(loaded).not.toBeNull();
      expect(loaded!.instruction).not.toContain('4532 0150 1234 5678');
      expect(loaded!.instruction).not.toContain('981244');
      expect(loaded!.result).not.toContain('GB82WEST12345698765432');
    });

    it('redacts sensitive values in saveMacro name and instruction', async () => {
      await saveMacro({
        macroId: 'macro-1',
        name: 'Auto-fill card 4532 0150 1234 5678',
        instruction: 'Pay with 0x71C84517575E871674b33707ec44400E7e3532aC',
        actionSequence: [],
        createdAt: Date.now(),
        runCount: 0,
      });

      const loaded = await loadMacro('macro-1');
      expect(loaded).not.toBeNull();
      expect(loaded!.name).not.toContain('4532 0150 1234 5678');
      expect(loaded!.instruction).not.toContain('0x71C84517575E871674b33707ec44400E7e3532aC');
    });

    it('redacts sensitive values in knowledge graph upsertNode', async () => {
      const node = await upsertNode(
        'Account 0x71C84517575E871674b33707ec44400E7e3532aC',
        'concept',
        {
          beneficiary: 'Alice',
          pan: 'ABCDE1234F',
        },
      );

      expect(node.label).not.toContain('0x71C84517575E871674b33707ec44400E7e3532aC');
      expect(node.label).toContain('[REDACTED_WALLET]');
      expect(node.attributes.pan).not.toContain('ABCDE1234F');
      expect(node.attributes.pan).toContain('[REDACTED_GOV_ID]');
    });
  });
});
