// Определение мобильной сенсорной клавиатуры (телефон/планшет).
// На сенсорной клавиатуре клавиша Enter должна переносить строку,
// а отправка сообщения — выполняться только по кнопке «Отправить».
export function isMobileKeyboard(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return true;
  }
  return navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

// Отправлять ли сообщение по Enter в зависимости от настроек профиля и типа клавиатуры.
// По умолчанию сохраняется прежнее поведение: мобильная — только кнопкой, десктоп — по Enter.
export function shouldSendOnEnter(user?: { chatEnterSendMobile?: boolean; chatEnterSendDesktop?: boolean } | null): boolean {
  if (isMobileKeyboard()) return user?.chatEnterSendMobile ?? false;
  return user?.chatEnterSendDesktop ?? true;
}
