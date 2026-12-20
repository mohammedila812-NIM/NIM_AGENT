// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { recordElementEventToAction, buildTargetDescriptor } from './macro-recorder';

describe('zero-token macro recorder', () => {
  it('captures button click cleanly and skips text-input focus clicks', () => {
    const btn = document.createElement('button');
    btn.id = 'search-btn';
    btn.textContent = 'Search Deals';

    const clickAction = recordElementEventToAction(btn, 'click', 'https://shop.example.com');
    expect(clickAction).not.toBeNull();
    expect(clickAction!.tool).toBe('click_element');
    expect(clickAction!.args?.target).toBe('#search-btn');

    const textInput = document.createElement('input');
    textInput.type = 'text';
    expect(recordElementEventToAction(textInput, 'click', 'https://shop.example.com')).toBeNull();
  });

  it('captures plain text input values and select options', () => {
    const search = document.createElement('input');
    search.setAttribute('name', 'q');
    search.value = 'ergonomic chair';
    const act = recordElementEventToAction(search, 'change', 'https://shop.example.com');
    expect(act?.tool).toBe('type_text');
    expect(act?.args?.value).toBe('ergonomic chair');

    const sel = document.createElement('select');
    sel.id = 'sort';
    const opt = document.createElement('option');
    opt.value = 'price_asc';
    opt.text = 'Price: Low to High';
    sel.appendChild(opt);
    sel.selectedIndex = 0;

    const selAct = recordElementEventToAction(sel, 'change', 'https://shop.example.com');
    expect(selAct?.tool).toBe('select_option');
    expect(selAct?.args?.option).toBe('Price: Low to High');
  });

  it('NEVER stores raw sensitive inputs — replaces with {{SENSITIVE:...}} placeholder', () => {
    const cardInput = document.createElement('input');
    cardInput.setAttribute('autocomplete', 'cc-number');
    cardInput.setAttribute('aria-label', 'Credit card number');
    cardInput.value = '4111222233334444';

    const act = recordElementEventToAction(cardInput, 'change', 'https://pay.example.com');
    expect(act?.tool).toBe('type_text');
    expect(act?.args?.value).toBe('{{SENSITIVE:card_number}}');
    expect(JSON.stringify(act)).not.toContain('4111');
  });

  it('prefers #id then data-testid then name for descriptor', () => {
    const el = document.createElement('button');
    el.setAttribute('data-testid', 'checkout-cta');
    expect(buildTargetDescriptor(el).target).toBe('[data-testid="checkout-cta"]');
  });
});
