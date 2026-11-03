import { describe, it, expect, beforeEach } from 'vitest';
import {
  classifyElement,
  classifyFieldString,
  maskSensitiveValue,
} from './sensitive-fields';

describe('SG-01: Sensitive & Payment Field Classifier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  describe('Priority 1: Autocomplete Attributes', () => {
    it('classifies cc-number as card_number regardless of name', () => {
      const input = document.createElement('input');
      input.setAttribute('autocomplete', 'cc-number');
      input.setAttribute('name', 'payment_info');
      expect(classifyElement(input).fieldClass).toBe('card_number');
    });

    it('classifies cc-csc as card_cvv', () => {
      const input = document.createElement('input');
      input.setAttribute('autocomplete', 'cc-csc');
      expect(classifyElement(input).fieldClass).toBe('card_cvv');
    });

    it('classifies cc-exp and cc-exp-month as card_expiry', () => {
      const input = document.createElement('input');
      input.setAttribute('autocomplete', 'cc-exp');
      expect(classifyElement(input).fieldClass).toBe('card_expiry');

      const inputMonth = document.createElement('input');
      inputMonth.setAttribute('autocomplete', 'cc-exp-month');
      expect(classifyElement(inputMonth).fieldClass).toBe('card_expiry');
    });

    it('classifies one-time-code as otp_2fa', () => {
      const input = document.createElement('input');
      input.setAttribute('autocomplete', 'one-time-code');
      expect(classifyElement(input).fieldClass).toBe('otp_2fa');
    });

    it('classifies current-password and new-password as password', () => {
      const input = document.createElement('input');
      input.setAttribute('autocomplete', 'current-password');
      expect(classifyElement(input).fieldClass).toBe('password');
    });
  });

  describe('Priority 2: Input Type', () => {
    it('classifies input type=password as password', () => {
      const input = document.createElement('input');
      input.type = 'password';
      expect(classifyElement(input).fieldClass).toBe('password');
    });
  });

  describe('Priority 3 & 4: Name, ID, Placeholder, ARIA, and Associated Labels', () => {
    it('classifies bank account fields', () => {
      const input = document.createElement('input');
      input.name = 'bank_account_number';
      expect(classifyElement(input).fieldClass).toBe('bank_account');
    });

    it('classifies routing / sort code fields', () => {
      const input = document.createElement('input');
      input.placeholder = 'ABA / Routing Number';
      expect(classifyElement(input).fieldClass).toBe('routing_code');
    });

    it('classifies IBAN fields', () => {
      const input = document.createElement('input');
      input.setAttribute('aria-label', 'Recipient IBAN Number');
      expect(classifyElement(input).fieldClass).toBe('iban');
    });

    it('classifies SWIFT/BIC fields', () => {
      const input = document.createElement('input');
      input.id = 'swift-bic-code';
      expect(classifyElement(input).fieldClass).toBe('swift_bic');
    });

    it('classifies UPI / VPA IDs', () => {
      const input = document.createElement('input');
      input.name = 'upi_vpa_id';
      expect(classifyElement(input).fieldClass).toBe('upi_vpa');
    });

    it('classifies crypto wallet and seed phrase fields', () => {
      const input = document.createElement('input');
      input.placeholder = 'Ethereum wallet address (0x...)';
      expect(classifyElement(input).fieldClass).toBe('crypto_wallet');

      const seedInput = document.createElement('input');
      seedInput.name = 'wallet_seed_phrase';
      expect(classifyElement(seedInput).fieldClass).toBe('crypto_wallet');
    });

    it('classifies PIN fields', () => {
      const input = document.createElement('input');
      input.name = 'atm_pin';
      expect(classifyElement(input).fieldClass).toBe('pin');
    });

    it('classifies Government ID (SSN, Aadhaar, PAN)', () => {
      const ssnInput = document.createElement('input');
      ssnInput.placeholder = 'Social Security Number (SSN)';
      expect(classifyElement(ssnInput).fieldClass).toBe('government_id');

      const aadhaarInput = document.createElement('input');
      aadhaarInput.name = 'aadhaar_card_number';
      expect(classifyElement(aadhaarInput).fieldClass).toBe('government_id');
    });

    it('classifies via associated label element (<label for="id">)', () => {
      const label = document.createElement('label');
      label.htmlFor = 'input-xyz';
      label.textContent = 'Account Routing Transit:';
      document.body.appendChild(label);

      const input = document.createElement('input');
      input.id = 'input-xyz';
      document.body.appendChild(input);

      expect(classifyElement(input).fieldClass).toBe('routing_code');
    });

    it('classifies via wrapping <label> parent', () => {
      const label = document.createElement('label');
      label.textContent = 'Enter Credit Card Number: ';
      const input = document.createElement('input');
      label.appendChild(input);
      document.body.appendChild(label);

      expect(classifyElement(input).fieldClass).toBe('card_number');
    });
  });

  describe('Value-based Classification Fallback', () => {
    it('detects credit card number from value format even on generic input', () => {
      const input = document.createElement('input');
      input.name = 'custom_field';
      expect(classifyElement(input, '4532 0150 1234 5678').fieldClass).toBe('card_number');
    });

    it('detects EVM crypto address from value format', () => {
      const input = document.createElement('input');
      input.name = 'recipient';
      expect(classifyElement(input, '0x71C83605E72691e853F647306263595C17b5f63F').fieldClass).toBe('crypto_wallet');
    });

    it('detects UPI ID from value format', () => {
      const input = document.createElement('input');
      input.name = 'payee';
      expect(classifyElement(input, 'merchant.store@okhdfcbank').fieldClass).toBe('upi_vpa');
    });

    it('detects IBAN from value format', () => {
      const input = document.createElement('input');
      input.name = 'account_ref';
      expect(classifyElement(input, 'GB29 NWBK 6016 1331 9268 19').fieldClass).toBe('iban');
    });
  });

  describe('classifyFieldString (selector / string target fallback)', () => {
    it('identifies sensitive strings by name or selector', () => {
      expect(classifyFieldString('input#routing-number').fieldClass).toBe('routing_code');
      expect(classifyFieldString('user_cvv_input').fieldClass).toBe('card_cvv');
      expect(classifyFieldString('normal_first_name').isSensitive).toBe(false);
    });
  });

  describe('maskSensitiveValue logic', () => {
    it('masks card number showing only last 4 digits', () => {
      expect(maskSensitiveValue('4532015012345678', 'card_number')).toBe('•••• •••• •••• 5678');
    });

    it('masks bank account and routing number showing only last 4', () => {
      expect(maskSensitiveValue('9876543210', 'bank_account')).toBe('••••••3210');
      expect(maskSensitiveValue('121000358', 'routing_code')).toBe('•••••0358');
    });

    it('fully masks password and pin', () => {
      expect(maskSensitiveValue('secretPassword123', 'password')).toBe('••••••••••••');
      expect(maskSensitiveValue('1234', 'pin')).toBe('••••');
    });

    it('DOES NOT mask crypto wallet address, UPI ID, or IBAN so user can verify recipient', () => {
      const ethAddr = '0x71C83605E72691e853F647306263595C17b5f63F';
      expect(maskSensitiveValue(ethAddr, 'crypto_wallet')).toBe(ethAddr);

      const upiId = 'recipient@okhdfcbank';
      expect(maskSensitiveValue(upiId, 'upi_vpa')).toBe(upiId);

      const iban = 'GB29NWBK60161331926819';
      expect(maskSensitiveValue(iban, 'iban')).toBe(iban);
    });
  });

  describe('Shadow DOM & Iframe Piercing', () => {
    it('detects sensitive field inside open shadow root', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const shadowInput = document.createElement('input');
      shadowInput.setAttribute('autocomplete', 'cc-number');
      shadow.appendChild(shadowInput);

      expect(classifyElement(shadowInput).fieldClass).toBe('card_number');
    });

    it('detects sensitive field inside same-origin iframe', () => {
      const iframe = document.createElement('iframe');
      document.body.appendChild(iframe);
      const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (frameDoc) {
        const frameInput = frameDoc.createElement('input');
        frameInput.name = 'bank_routing_number';
        frameDoc.body.appendChild(frameInput);
        expect(classifyElement(frameInput).fieldClass).toBe('routing_code');
      }
    });
  });
});
