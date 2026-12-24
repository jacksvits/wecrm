import { useEffect, useState } from 'react';
import { api } from '../api/client';

const fmt = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v || 0);
const REASONS: Record<string, string> = { cashback: 'Кэшбэк', spend: 'Оплата заказа баллами', bonus: 'Начисление бонуса', adjust: 'Корректировка', refund: 'Возврат при отмене', expire: 'Сгорание' };

export default function ContactWalletSection({ contactId }: { contactId: string }) {
  const [data, setData] = useState<{ balance: number; transactions: any[] }>({ balance: 0, transactions: [] });
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = () => {
    api.wallet.get(contactId).then(setData).catch((e: any) => setErr(e.message));
  };
  useEffect(load, [contactId]);

  const adjust = async (sign: 1 | -1) => {
    const v = Math.abs(Number(amount));
    if (!v) { setErr('Укажите количество баллов'); return; }
    setErr(''); setMsg('');
    try {
      await api.wallet.adjust(contactId, { amount: sign * v, comment: comment || undefined });
      setAmount(''); setComment(''); setMsg('Баланс обновлён'); load();
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 680 }}>
      <div style={{ padding: 18, borderRadius: 14, background: 'var(--bg-card)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Баланс кошелька</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: '#16a34a' }}>{fmt(data.balance)} <span style={{ fontSize: 15, fontWeight: 500 }}>баллов</span></div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
          Кошелёк используется на витрине (/shop). Покупатель указывает телефон или email при оформлении — баллы копятся и списываются на его заказы.
        </div>
      </div>

      <div style={{ padding: 16, borderRadius: 14, background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, marginBottom: 10 }}>Ручная корректировка</div>
        <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, marginBottom: 8 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Кол-во баллов</div>
            <input type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', boxSizing: 'border-box' }} />
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Комментарий</div>
            <input value={comment} onChange={e => setComment(e.target.value)} placeholder="Причина начисления / списания" style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', boxSizing: 'border-box' }} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => adjust(1)} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#16a34a', color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>+ Начислить</button>
          <button onClick={() => adjust(-1)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #fca5a5', background: 'transparent', color: '#dc2626', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>− Списать</button>
        </div>
        {err && <div style={{ color: '#ef4444', fontSize: 13, marginTop: 8 }}>{err}</div>}
        {msg && <div style={{ color: '#16a34a', fontSize: 13, marginTop: 8 }}>{msg}</div>}
      </div>

      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, marginBottom: 8 }}>История операций</div>
        {!data.transactions.length && <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Операций пока нет</div>}
        {data.transactions.map(t => (
          <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-color)', fontSize: 13 }}>
            <div>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{REASONS[t.reason] || t.reason}</div>
              {t.comment && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.comment}</div>}
            </div>
            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <div style={{ fontWeight: 700, color: t.amount >= 0 ? '#16a34a' : '#dc2626' }}>{t.amount >= 0 ? '+' : ''}{fmt(t.amount)}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{new Date(t.createdAt).toLocaleString('ru-RU')}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
