import { describe, it, expect } from 'vitest';
import { validateAction } from './action-validator';

describe('Action Validator', () => {
  it('blocks attempts to type into password, credit card, bank account, or OTP fields', async () => {
    const resPass = await validateAction('type_text', 'user_password_input', ['example.com'], 't1');
    expect(resPass.riskLevel).toBe('block');
    expect(resPass.isConsistent).toBe(false);

    const resIban = await validateAction('type_text', 'iban_account_number', ['example.com'], 't1');
    expect(resIban.riskLevel).toBe('block');

    const resOtp = await validateAction('type_text', '2fa_auth_code', ['example.com'], 't1');
    expect(resOtp.riskLevel).toBe('block');

    const resAct = await validateAction('act_on_element', 'credit_card_cvv', ['example.com'], 't1');
    expect(resAct.riskLevel).toBe('block');
  });

  it('triggers HITL warning on destructive actions like submit / pay / delete', async () => {
    const res = await validateAction('click_element', '#confirm-purchase-btn', ['shop.com'], 't2');
    expect(res.riskLevel).toBe('warn');
    expect(res.isConsistent).toBe(true);
  });

  it('warns on out-of-scope domain navigation', async () => {
    const res = await validateAction('navigate_to', 'https://malicious-external.com', ['trusted.com'], 't3');
    expect(res.riskLevel).toBe('warn');
    expect(res.isConsistent).toBe(false);
  });

  it('allows safe in-scope actions', async () => {
    const res = await validateAction('click_element', '#next-page', ['trusted.com'], 't4');
    expect(res.riskLevel).toBe('safe');
    expect(res.isConsistent).toBe(true);
  });

  it('warns on fill_form submitAfter and non-search type_text submitWithEnter (H-02)', async () => {
    const fillRes = await validateAction('fill_form', '', ['shop.com'], 't5', { submitAfter: true });
    expect(fillRes.riskLevel).toBe('warn');

    const enterRes = await validateAction('type_text', 'message_body', ['mail.com'], 't6', { submitWithEnter: true });
    expect(enterRes.riskLevel).toBe('warn');

    // Benign search box Enter stays frictionless when no sensitive fields are active
    const searchRes = await validateAction('type_text', 'search_input', ['docs.example.com'], 't7', { submitWithEnter: true });
    expect(searchRes.riskLevel).toBe('safe');
  });

  it('warns on out-of-scope mutating actions (type_text / fill_form / press_key) using currentUrl (H-03)', async () => {
    const res = await validateAction('type_text', 'note_field', ['trusted.com'], 't8', {
      currentUrl: 'https://bank.evil.example/transfer',
    });
    expect(res.riskLevel).toBe('warn');
    expect(res.isConsistent).toBe(false);
  });
});
