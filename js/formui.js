/* ═══ Shared form feedback ═══
   One contract for inline validation and touch confirmation across every
   quick-add and settings form: the field carries aria-invalid, the message is
   a live region that is unhidden (never emptied), and a successful action can
   pulse its control once. */

export function markFieldError(input, errorEl, message) {
  if (input) input.setAttribute('aria-invalid', 'true');
  if (!errorEl) return;
  if (typeof message === 'string') errorEl.textContent = message;
  errorEl.hidden = false;
}

export function clearFieldError(input, errorEl) {
  if (input) input.removeAttribute('aria-invalid');
  if (errorEl) errorEl.hidden = true;
}

export function flashSuccess(el, ms = 700) {
  if (!el) return;
  el.classList.remove('form-ok');
  void el.offsetWidth;
  el.classList.add('form-ok');
  clearTimeout(el._formOkTimer);
  el._formOkTimer = setTimeout(() => el.classList.remove('form-ok'), ms);
}
