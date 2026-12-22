import { useEffect, useState } from "react";
import { api } from "../api/client";

interface FieldDef {
  id: string;
  directionId: string;
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
  placeholder: string;
  sortOrder: number;
  isActive: boolean;
}

const FIELD_TYPES = [
  { value: "text", label: "Строка" },
  { value: "textarea", label: "Многострочный текст" },
  { value: "richtext", label: "Текст с форматированием" },
  { value: "number", label: "Число" },
  { value: "date", label: "Дата" },
  { value: "checkbox", label: "Чекбокс" },
  { value: "select", label: "Выпадающий список" },
  { value: "multiselect", label: "Множественный выбор" },
  { value: "url", label: "Ссылка" },
  { value: "money", label: "Деньги" },
  { value: "password", label: "Пароль" },
];

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: 10,
  borderRadius: 12,
  border: "1px solid var(--border-color)",
  background: "var(--bg-input)",
  color: "var(--text-primary)",
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-muted)",
  display: "block",
  marginBottom: 4,
};

interface Props {
  directionId: string;
  directionLabel: string;
  onClose: () => void;
}

export function AccessDirectionFieldsEditor({ directionId, directionLabel, onClose }: Props) {
  const [fields, setFields] = useState<FieldDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    key: "",
    label: "",
    type: "text",
    optionsText: "",
    required: false,
    placeholder: "",
    sortOrder: 0,
    isActive: true,
  });

  useEffect(() => {
    loadFields();
  }, [directionId]);

  const loadFields = async () => {
    setLoading(true);
    try {
      const data = await api.accessDirectionFields.list(directionId);
      setFields(data);
    } catch (err) {
      console.error("Failed to load fields:", err);
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ key: "", label: "", type: "text", optionsText: "", required: false, placeholder: "", sortOrder: fields.length, isActive: true });
    setShowForm(true);
  };

  const openEdit = (f: FieldDef) => {
    setEditingId(f.id);
    setForm({
      key: f.key,
      label: f.label,
      type: f.type,
      optionsText: (f.options || []).join("\n"),
      required: f.required,
      placeholder: f.placeholder || "",
      sortOrder: f.sortOrder,
      isActive: f.isActive,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      directionId,
      key: form.key,
      label: form.label,
      type: form.type,
      options: form.optionsText.split("\n").map((x) => x.trim()).filter(Boolean),
      required: form.required,
      placeholder: form.placeholder,
      sortOrder: form.sortOrder,
      isActive: form.isActive,
    };
    try {
      if (editingId) {
        const { key, directionId: _d, ...rest } = payload as any;
        await api.accessDirectionFields.update(editingId, rest);
      } else {
        await api.accessDirectionFields.create(payload);
      }
      setShowForm(false);
      loadFields();
    } catch (err: any) {
      alert(err.message || "Ошибка сохранения");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Удалить поле из формы доступа? Заполненные значения в записях доступов не удалятся.")) return;
    try {
      await api.accessDirectionFields.delete(id);
      loadFields();
    } catch (err: any) {
      alert(err.message || "Ошибка удаления");
    }
  };

  const toggleActive = async (f: FieldDef) => {
    try {
      await api.accessDirectionFields.update(f.id, { isActive: !f.isActive });
      loadFields();
    } catch (err: any) {
      alert(err.message || "Ошибка");
    }
  };

  const hasOptions = form.type === "select" || form.type === "multiselect";
  const typeLabel = (t: string) => FIELD_TYPES.find((x) => x.value === t)?.label || t;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "var(--bg-card)",
          borderRadius: 16,
          border: "1px solid var(--border-color)",
          maxWidth: 760,
          width: "100%",
          maxHeight: "85vh",
          overflowY: "auto",
          padding: 24,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Поля направления «{directionLabel}»</h3>
          <button onClick={onClose} style={{ padding: "6px 12px", borderRadius: 10, border: "1px solid var(--border-color)", background: "transparent", cursor: "pointer", fontSize: 13 }}>
            ✕ Закрыть
          </button>
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 16 }}>
          Эти поля показываются в форме доступа при выборе направления «{directionLabel}». Поля Описание/Комментарий/Ссылка/Логин/Пароль — стандартные, их значения хранятся в основных колонках; добавленные вами поля хранятся отдельно.
        </div>

        {showForm && (
          <form
            onSubmit={handleSubmit}
            style={{ marginBottom: 16, padding: 16, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-body)" }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 12 }}>
              <div>
                <label style={labelStyle}>Системное имя (en)</label>
                <input
                  value={form.key}
                  onChange={(e) => setForm({ ...form, key: e.target.value })}
                  required
                  disabled={!!editingId}
                  pattern="[a-z0-9_]+"
                  title="Латиница, цифры и подчёркивания"
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Название</label>
                <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Тип поля</label>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} style={inputStyle}>
                  {FIELD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Подсказка (placeholder)</label>
                <input value={form.placeholder} onChange={(e) => setForm({ ...form, placeholder: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Порядок</label>
                <input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: parseInt(e.target.value) || 0 })} style={inputStyle} />
              </div>
            </div>
            {hasOptions && (
              <div style={{ marginBottom: 12 }}>
                <label style={labelStyle}>Варианты (по одному на строку)</label>
                <textarea value={form.optionsText} onChange={(e) => setForm({ ...form, optionsText: e.target.value })} rows={3} required style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }} />
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <input type="checkbox" id="adf-required" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} />
              <label htmlFor="adf-required" style={{ fontSize: 14, cursor: "pointer" }}>Обязательное</label>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setShowForm(false)} style={{ padding: "8px 16px", borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", color: "var(--text-primary)" }}>
                Отмена
              </button>
              <button type="submit" style={{ padding: "8px 16px", borderRadius: 12, border: "none", background: "var(--text-primary)", color: "var(--bg-card)", cursor: "pointer" }}>
                {editingId ? "Сохранить" : "Добавить"}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
          {!showForm && (
            <button onClick={openCreate} style={{ padding: "8px 16px", borderRadius: 12, border: "none", background: "var(--text-primary)", color: "var(--bg-card)", cursor: "pointer", fontSize: 14 }}>
              + Добавить поле
            </button>
          )}
        </div>

        {loading ? (
          <div style={{ padding: 20, textAlign: "center" }}>Загрузка...</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {fields.length === 0 && <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет полей — в форме доступа будет стандартный набор</div>}
            {fields.map((f) => (
              <div key={f.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderRadius: 10, border: "1px solid var(--border-color)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{f.label}</span>
                  <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, background: "#e3f2fd", color: "#1565c0" }}>{typeLabel(f.type)}</span>
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{f.key}</span>
                  {f.required && <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, background: "#fef3c7", color: "#92400e" }}>Обязательное</span>}
                  {!f.isActive && <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, background: "#fee2e2", color: "#991b1b" }}>Неактивно</span>}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={() => toggleActive(f)} style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", fontSize: 12 }}>
                    {f.isActive ? "Выключить" : "Включить"}
                  </button>
                  <button onClick={() => openEdit(f)} style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", fontSize: 12 }}>✏️</button>
                  <button onClick={() => handleDelete(f.id)} style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", fontSize: 12, color: "#dc2626" }}>🗑</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
