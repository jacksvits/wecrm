import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";

interface CustomField {
  id: string;
  key: string;
  label: string;
  type: string;
  options: string[];
  currency: string;
  required: boolean;
  placeholder: string;
  contactTypes: string[];
  sortOrder: number;
  isActive: boolean;
}

interface ContactType {
  id: string;
  name: string;
  label: string;
  isActive?: boolean;
}

const FIELD_TYPES: { value: string; label: string }[] = [
  { value: "text", label: "Строка" },
  { value: "textarea", label: "Многострочный текст" },
  { value: "number", label: "Число" },
  { value: "date", label: "Дата" },
  { value: "checkbox", label: "Чекбокс" },
  { value: "select", label: "Выпадающий список" },
  { value: "multiselect", label: "Множественный выбор" },
  { value: "url", label: "Ссылка" },
  { value: "money", label: "Деньги" },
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

export function ContactCustomFieldsManager() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [fields, setFields] = useState<CustomField[]>([]);
  const [contactTypes, setContactTypes] = useState<ContactType[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    label: "",
    type: "text",
    optionsText: "",
    currency: "₽",
    required: false,
    placeholder: "",
    contactTypes: [] as string[],
    sortOrder: 0,
    isActive: true,
  });

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [f, t] = await Promise.all([
        api.contactCustomFields.list(),
        api.contactTypes.list(),
      ]);
      setFields(f);
      setContactTypes(t.filter((x: ContactType) => x.isActive !== false));
    } catch (err) {
      console.error("Failed to load custom fields:", err);
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({
      label: "",
      type: "text",
      optionsText: "",
      currency: "₽",
      required: false,
      placeholder: "",
      contactTypes: [],
      sortOrder: fields.length,
      isActive: true,
    });
    setShowForm(true);
  };

  const openEdit = (f: CustomField) => {
    setEditingId(f.id);
    setForm({
      label: f.label,
      type: f.type,
      optionsText: (f.options || []).join("\n"),
      currency: f.currency || "₽",
      required: f.required,
      placeholder: f.placeholder || "",
      contactTypes: f.contactTypes || [],
      sortOrder: f.sortOrder,
      isActive: f.isActive,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      label: form.label,
      type: form.type,
      options: form.optionsText.split("\n").map((x) => x.trim()).filter(Boolean),
      currency: form.currency,
      required: form.required,
      placeholder: form.placeholder,
      contactTypes: form.contactTypes,
      sortOrder: form.sortOrder,
      isActive: form.isActive,
    };
    try {
      if (editingId) {
        await api.contactCustomFields.update(editingId, payload);
      } else {
        await api.contactCustomFields.create(payload);
      }
      setShowForm(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || "Ошибка сохранения");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Удалить поле вместе со всеми заполненными значениями?")) return;
    try {
      await api.contactCustomFields.delete(id);
      loadAll();
    } catch (err: any) {
      alert(err.message || "Ошибка удаления");
    }
  };

  const toggleActive = async (f: CustomField) => {
    try {
      await api.contactCustomFields.update(f.id, { isActive: !f.isActive });
      loadAll();
    } catch (err: any) {
      alert(err.message || "Ошибка");
    }
  };

  const toggleContactType = (name: string) => {
    setForm((prev) => ({
      ...prev,
      contactTypes: prev.contactTypes.includes(name)
        ? prev.contactTypes.filter((x) => x !== name)
        : [...prev.contactTypes, name],
    }));
  };

  const typeLabel = (t: string) => FIELD_TYPES.find((x) => x.value === t)?.label || t;
  const hasOptions = form.type === "select" || form.type === "multiselect";

  if (loading) return <div style={{ padding: 40, textAlign: "center" }}>Загрузка...</div>;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16 }}>Дополнительные поля</h3>
        {isAdmin && (
          <button
            onClick={openCreate}
            style={{
              padding: "8px 16px",
              borderRadius: 12,
              border: "none",
              background: "var(--text-primary)",
              color: "var(--bg-card)",
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            + Добавить
          </button>
        )}
      </div>
      {showForm && (
        <form
          onSubmit={handleSubmit}
          style={{
            marginBottom: 20,
            padding: 20,
            borderRadius: 16,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <div>
              <label style={labelStyle}>Название</label>
              <input
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                required
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Тип поля</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                style={inputStyle}
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            {form.type === "money" && (
              <div>
                <label style={labelStyle}>Валюта</label>
                <input
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  maxLength={5}
                  style={inputStyle}
                />
              </div>
            )}
            <div>
              <label style={labelStyle}>Подсказка (placeholder)</label>
              <input
                value={form.placeholder}
                onChange={(e) => setForm({ ...form, placeholder: e.target.value })}
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Порядок</label>
              <input
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: parseInt(e.target.value) || 0 })}
                style={inputStyle}
              />
            </div>
          </div>
          {hasOptions && (
            <div style={{ marginBottom: 12 }}>
              <label style={labelStyle}>Варианты (по одному на строку)</label>
              <textarea
                value={form.optionsText}
                onChange={(e) => setForm({ ...form, optionsText: e.target.value })}
                rows={4}
                required
                style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }}
              />
            </div>
          )}
          <div style={{ marginBottom: 12 }}>
            <label style={labelStyle}>Типы контактов (если не выбраны — для всех)</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {contactTypes.map((t) => (
                <label key={t.id} style={{ fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.contactTypes.includes(t.name)}
                    onChange={() => toggleContactType(t.name)}
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              id="ccf-required"
              checked={form.required}
              onChange={(e) => setForm({ ...form, required: e.target.checked })}
            />
            <label htmlFor="ccf-required" style={{ fontSize: 14, cursor: "pointer" }}>
              Обязательное
            </label>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              style={{
                padding: "8px 16px",
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: "var(--bg-card)",
                cursor: "pointer",
                color: "var(--text-primary)",
              }}
            >
              Отмена
            </button>
            <button
              type="submit"
              style={{
                padding: "8px 16px",
                borderRadius: 12,
                border: "none",
                background: "var(--text-primary)",
                color: "var(--bg-card)",
                cursor: "pointer",
              }}
            >
              {editingId ? "Сохранить" : "Добавить"}
            </button>
          </div>
        </form>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {fields.length === 0 && (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет дополнительных полей</div>
        )}
        {fields.map((f) => (
          <div
            key={f.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "12px 16px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontSize: 14, fontWeight: 500 }}>{f.label}</span>
              <span
                style={{
                  padding: "2px 8px",
                  borderRadius: 6,
                  fontSize: 11,
                  background: "#e3f2fd",
                  color: "#1565c0",
                }}
              >
                {typeLabel(f.type)}
              </span>
              {f.type === "select" || f.type === "multiselect" ? (
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {(f.options || []).join(", ")}
                </span>
              ) : null}
              {f.contactTypes && f.contactTypes.length > 0 && (
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Типы: {f.contactTypes
                    .map((n) => contactTypes.find((t) => t.name === n)?.label || n)
                    .join(", ")}
                </span>
              )}
              {f.required && (
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    background: "#fef3c7",
                    color: "#92400e",
                  }}
                >
                  Обязательное
                </span>
              )}
              {!f.isActive && (
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    background: "#fee2e2",
                    color: "#991b1b",
                  }}
                >
                  Неактивно
                </span>
              )}
            </div>
            {isAdmin && (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button
                  onClick={() => toggleActive(f)}
                  title={f.isActive ? "Отключить" : "Включить"}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  {f.isActive ? "Выключить" : "Включить"}
                </button>
                <button
                  onClick={() => openEdit(f)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  ✏️
                </button>
                <button
                  onClick={() => handleDelete(f.id)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                    fontSize: 12,
                    color: "#dc2626",
                  }}
                >
                  🗑
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
