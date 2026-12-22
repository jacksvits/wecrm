import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useRealtime } from "../hooks/useRealtime";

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

interface Props {
  contactId: string;
  contactType: string;
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 10,
  border: "1px solid var(--border-color)",
  background: "var(--bg-input)",
  color: "var(--text-primary)",
  fontSize: 13,
};

function parseValue(raw: string | undefined, type: string): unknown {
  if (raw === undefined || raw === "") return type === "checkbox" ? false : type === "multiselect" ? [] : "";
  if (type === "checkbox") return raw === "true";
  if (type === "multiselect") {
    try {
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return raw;
}

export function ContactCustomFieldsSection({ contactId, contactType }: Props) {
  const [fields, setFields] = useState<CustomField[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    load();
  }, [contactId, contactType]);
  // Обновление справочника полей в реальном времени
  useRealtime(['dictionaries'], () => load());

  const load = async () => {
    setLoading(true);
    try {
      const all = await api.contactCustomFields.list();
      const applicable = all
        .filter(
          (f: CustomField) =>
            f.isActive &&
            (!f.contactTypes || f.contactTypes.length === 0 || f.contactTypes.includes(contactType))
        )
        .sort((a: CustomField, b: CustomField) => a.sortOrder - b.sortOrder);
      setFields(applicable);
      if (applicable.length > 0) {
        const vals = await api.contactCustomFields.getValues(contactId);
        const init: Record<string, unknown> = {};
        for (const f of applicable) {
          init[f.id] = parseValue(vals[f.id], f.type);
        }
        setValues(init);
      }
    } catch (err) {
      console.error("Failed to load custom fields:", err);
    } finally {
      setLoading(false);
    }
  };

  const setVal = (fieldId: string, v: unknown) => setValues((prev) => ({ ...prev, [fieldId]: v }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.contactCustomFields.saveValues(contactId, values);
    } catch (err: any) {
      alert(err.message || "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const renderInput = (f: CustomField) => {
    const v = values[f.id];
    switch (f.type) {
      case "textarea":
        return (
          <textarea
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            placeholder={f.placeholder}
            rows={3}
            style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }}
          />
        );
      case "number":
        return (
          <input
            type="number"
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            placeholder={f.placeholder}
            style={inputStyle}
          />
        );
      case "money":
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="number"
              value={String(v ?? "")}
              onChange={(e) => setVal(f.id, e.target.value)}
              placeholder={f.placeholder}
              style={inputStyle}
            />
            <span style={{ fontSize: 13, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{f.currency}</span>
          </div>
        );
      case "date":
        return (
          <input
            type="date"
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            style={inputStyle}
          />
        );
      case "checkbox":
        return (
          <input
            type="checkbox"
            checked={Boolean(v)}
            onChange={(e) => setVal(f.id, e.target.checked)}
            style={{ width: 18, height: 18, cursor: "pointer" }}
          />
        );
      case "select":
        return (
          <select
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            style={inputStyle}
          >
            <option value="">— не выбрано —</option>
            {(f.options || []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      case "multiselect":
        return (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {(f.options || []).map((o) => {
              const arr = Array.isArray(v) ? (v as string[]) : [];
              const on = arr.includes(o);
              return (
                <label key={o} style={{ fontSize: 13, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setVal(f.id, on ? arr.filter((x) => x !== o) : [...arr, o])
                    }
                  />
                  {o}
                </label>
              );
            })}
          </div>
        );
      case "url":
        return (
          <input
            type="url"
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            placeholder={f.placeholder || "https://"}
            style={inputStyle}
          />
        );
      default:
        return (
          <input
            value={String(v ?? "")}
            onChange={(e) => setVal(f.id, e.target.value)}
            placeholder={f.placeholder}
            style={inputStyle}
          />
        );
    }
  };

  if (loading) return null;
  if (fields.length === 0) return null;

  return (
    <div style={{ marginTop: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
        }}
      >
        <h4 style={{ margin: 0, fontSize: 14 }}>Дополнительные поля</h4>
        <button
          onClick={handleSave}
          disabled={saving}
          style={{
            padding: "6px 14px",
            borderRadius: 10,
            border: "none",
            background: "var(--text-primary)",
            color: "var(--bg-card)",
            cursor: saving ? "default" : "pointer",
            fontSize: 13,
            opacity: saving ? 0.6 : 1,
          }}
        >
          {saving ? "Сохранение..." : "Сохранить"}
        </button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        {fields.map((f) => (
          <div key={f.id}>
            <label style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>
              {f.label}
              {f.required && <span style={{ color: "#dc2626" }}> *</span>}
            </label>
            {renderInput(f)}
          </div>
        ))}
      </div>
    </div>
  );
}
