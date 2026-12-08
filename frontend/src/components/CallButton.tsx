// Кнопка «позвонить» через Новофон: АТС сначала звонит на добавочный сотрудника, затем соединяет с клиентом.
import { useState } from 'react';
import { api } from '../api/client';

export function CallButton({ phone, style }: { phone: string; style?: any }) {
  const [state, setState] = useState<'idle' | 'calling' | 'error'>('idle');

  const call = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (state === 'calling') return;
    setState('calling');
    try {
      const cleaned = String(phone || '').replace(/[^0-9+]/g, '');
      if (cleaned.length < 5) throw new Error('bad number');
      await api.telephony.callback(cleaned);
      setTimeout(() => setState('idle'), 2500);
    } catch {
      setState('error');
      setTimeout(() => setState('idle'), 3000);
    }
  };

  return (
    <button
      type="button"
      onClick={call}
      title="Позвонить через Новофон: сначала вызов на ваш добавочный, затем соединение с клиентом"
      style={{
        padding: '1px 8px', fontSize: 12, borderRadius: 8, whiteSpace: 'nowrap',
        border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer',
        color: state === 'error' ? '#c0392b' : state === 'calling' ? '#007AFF' : 'var(--text-primary)',
        ...style,
      }}
    >
      {state === 'calling' ? 'Вызов…' : state === 'error' ? 'Ошибка' : 'Позвонить'}
    </button>
  );
}
