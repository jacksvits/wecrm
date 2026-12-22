import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { AccessDirectionFieldsEditor } from "./AccessDirectionFieldsEditor";

interface DictItem {
  id: string;
  key: string;
  label: string;
  color: string;
  textColor: string;
  sortOrder: number;
  isActive: boolean;
  showTab?: boolean;
  groupId?: string;
}

interface GroupItem {
  id: string;
  key: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  showInContact?: boolean;
  _count?: { directions: number };
}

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

interface ManagerProps {
  title: string;
  listFn: () => Promise<any[]>;
  createFn: (data: any) => Promise<any>;
  updateFn: (id: string, data: any) => Promise<any>;
  deleteFn: (id: string) => Promise<any>;
  keyHint?: string;
  fieldsButton?: boolean;
  tabToggle?: boolean;
  titleBadge?: string;
  extraHeaderButtons?: React.ReactNode;
}

function DictManager({ title, listFn, createFn, updateFn, deleteFn, keyHint, fieldsButton, tabToggle, titleBadge, extraHeaderButtons }: ManagerProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [items, setItems] = useState<DictItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    key: "",
    label: "",
    color: "#e3f2fd",
    textColor: "#1565c0",
    sortOrder: 0,
    isActive: true,
    showTab: false,
  });
  const [fieldsFor, setFieldsFor] = useState<DictItem | null>(null);

  useEffect(() => {
    loadItems();
  }, []);

  const loadItems = async () => {
    setLoading(true);
    try {
      setItems(await listFn());
    } catch (err) {
      console.error("Failed to load:", err);
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ key: "", label: "", color: "#e3f2fd", textColor: "#1565c0", sortOrder: items.length, isActive: true, showTab: false });
    setShowForm(true);
  };

  const openEdit = (t: DictItem) => {
    setEditingId(t.id);
    setForm({ key: t.key, label: t.label, color: t.color, textColor: t.textColor, sortOrder: t.sortOrder, isActive: t.isActive, showTab: t.showTab ?? false });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await updateFn(editingId, form);
      } else {
        await createFn(form);
      }
      setShowForm(false);
      loadItems();
    } catch (err: any) {
      alert(err.message || "Ошибка сохранения");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Удалить запись? Данные контактов не пострадают — они хранят ключ отдельно.")) return;
    try {
      await deleteFn(id);
      loadItems();
    } catch (err: any) {
      alert(err.message || "Ошибка удаления");
    }
  };

  const toggleActive = async (t: DictItem) => {
    try {
      await updateFn(t.id, { isActive: !t.isActive });
      loadItems();
    } catch (err: any) {
      alert(err.message || "Ошибка");
    }
  };

  if (loading) return <div style={{ padding: 20, textAlign: "center" }}>Загрузка...</div>;

  return (
    <div style={{ marginBottom: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
        <h4 style={{ margin: 0, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
          {title}
          {titleBadge && (
            <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, background: "#dbeafe", color: "#1e40af", fontWeight: 600 }}>
              {titleBadge}
            </span>
          )}
        </h4>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {extraHeaderButtons}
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
      </div>
      {showForm && (
        <form
          onSubmit={handleSubmit}
          style={{
            marginBottom: 16,
            padding: 20,
            borderRadius: 16,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 12 }}>
            <div>
              <label style={labelStyle}>Системное имя (en) {keyHint}</label>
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
              <input
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                required
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Цвет фона</label>
              <input
                type="color"
                value={form.color}
                onChange={(e) => setForm({ ...form, color: e.target.value })}
                style={{ width: "100%", height: 40, borderRadius: 12, border: "1px solid var(--border-color)", cursor: "pointer" }}
              />
            </div>
            <div>
              <label style={labelStyle}>Цвет текста</label>
              <input
                type="color"
                value={form.textColor}
                onChange={(e) => setForm({ ...form, textColor: e.target.value })}
                style={{ width: "100%", height: 40, borderRadius: 12, border: "1px solid var(--border-color)", cursor: "pointer" }}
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
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              id={`dict-active-${title}`}
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <label htmlFor={`dict-active-${title}`} style={{ fontSize: 14, cursor: "pointer" }}>
              Активен
            </label>
          </div>
          {tabToggle && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <input
                type="checkbox"
                id={`dict-tab-${title}`}
                checked={form.showTab}
                onChange={(e) => setForm({ ...form, showTab: e.target.checked })}
              />
              <label htmlFor={`dict-tab-${title}`} style={{ fontSize: 14, cursor: "pointer" }}>
                Отображать вкладку в контакте
              </label>
            </div>
          )}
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
        {items.length === 0 && (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Записей нет</div>
        )}
        {items.map((t) => (
          <div
            key={t.id}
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
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                style={{
                  padding: "4px 12px",
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 600,
                  background: t.color,
                  color: t.textColor,
                }}
              >
                {t.label}
              </span>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t.key}</span>
              {!t.isActive && (
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    background: "#fee2e2",
                    color: "#991b1b",
                  }}
                >
                  Неактивен
                </span>
              )}
              {t.showTab && (
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    background: "#dbeafe",
                    color: "#1e40af",
                  }}
                >
                  Вкладка
                </span>
              )}
            </div>
            {isAdmin && (
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button
                  onClick={() => toggleActive(t)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  {t.isActive ? "Выключить" : "Включить"}
                </button>
                {fieldsButton && (
                  <button
                    onClick={() => setFieldsFor(t)}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 8,
                      border: "1px solid var(--border-color)",
                      background: "var(--bg-card)",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    Поля
                  </button>
                )}
                <button
                  onClick={() => openEdit(t)}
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
                  onClick={() => handleDelete(t.id)}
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
      {fieldsFor && fieldsButton && (
        <AccessDirectionFieldsEditor
          directionId={fieldsFor.id}
          directionLabel={fieldsFor.label}
          onClose={() => setFieldsFor(null)}
        />
      )}
    </div>
  );
}

// Группы справочников дополнительных данных: «Доступы» (по умолчанию) + пользовательские.
// Каждая группа — список записей (как «Направления доступов»): у каждой записи свои
// поля («Поля») и опция «Отображать вкладку в контакте».
export function ContactDataGroups() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [allDirections, setAllDirections] = useState<DictItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ key: "", label: "", sortOrder: 0, showInContact: false });

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [g, d] = await Promise.all([
        api.contactDataGroups.list(),
        api.contactAccessDirections.list(),
      ]);
      setGroups(g);
      setAllDirections(d);
    } catch (err) {
      console.error("Failed to load groups:", err);
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ key: "", label: "", sortOrder: groups.length, showInContact: false });
    setShowForm(true);
  };

  const openEdit = (g: GroupItem) => {
    setEditingId(g.id);
    setForm({ key: g.key, label: g.label, sortOrder: g.sortOrder, showInContact: g.showInContact ?? false });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await api.contactDataGroups.update(editingId, { label: form.label, sortOrder: form.sortOrder, showInContact: form.showInContact });
      } else {
        await api.contactDataGroups.create(form);
      }
      setShowForm(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || "Ошибка сохранения");
    }
  };

  const handleDelete = async (g: GroupItem) => {
    if (!confirm(`Удалить группу «${g.label}»?`)) return;
    try {
      await api.contactDataGroups.delete(g.id);
      loadAll();
    } catch (err: any) {
      alert(err.message || "Ошибка удаления");
    }
  };

  if (loading) return <div style={{ padding: 20, textAlign: "center" }}>Загрузка...</div>;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        {isAdmin && !showForm && (
          <button
            onClick={openCreate}
            style={{
              padding: "8px 16px",
              borderRadius: 12,
              border: "1px dashed var(--border-color)",
              background: "transparent",
              cursor: "pointer",
              fontSize: 14,
              color: "var(--text-primary)",
            }}
          >
            + Добавить группу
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
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 12 }}>
            {!editingId && (
              <div>
                <label style={labelStyle}>Системное имя (en)</label>
                <input
                  value={form.key}
                  onChange={(e) => setForm({ ...form, key: e.target.value })}
                  required
                  pattern="[a-z0-9_]+"
                  title="Латиница, цифры и подчёркивания"
                  style={inputStyle}
                />
              </div>
            )}
            <div>
              <label style={labelStyle}>Название группы</label>
              <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Порядок</label>
              <input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: parseInt(e.target.value) || 0 })} style={inputStyle} />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              id="cdg-show-in-contact"
              checked={form.showInContact}
              onChange={(e) => setForm({ ...form, showInContact: e.target.checked })}
            />
            <label htmlFor="cdg-show-in-contact" style={{ fontSize: 14, cursor: "pointer" }}>
              Отображать в контакте
            </label>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
            Когда включено, записи группы с отмеченной опцией «Отображать вкладку в контакте» показываются
            вкладками в карточке контакта и в правой панели задачи.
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
      {groups.map((g) => (
        <DictManager
          key={g.id}
          title={g.label}
          fieldsButton={true}
          tabToggle={true}
          titleBadge={g.showInContact ? "В контакте" : undefined}
          listFn={() => Promise.resolve(allDirections.filter((d) => d.groupId === g.id))}
          createFn={(data) => api.contactAccessDirections.create({ ...data, groupId: g.id })}
          updateFn={(id, data) => api.contactAccessDirections.update(id, data)}
          deleteFn={(id) => api.contactAccessDirections.delete(id)}
          extraHeaderButtons={
            isAdmin ? (
              <>
                <button
                  onClick={() => openEdit(g)}
                  style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", fontSize: 12 }}
                >
                  ✏️ Группу
                </button>
                <button
                  onClick={() => handleDelete(g)}
                  style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)", cursor: "pointer", fontSize: 12, color: "#dc2626" }}
                >
                  🗑 Группу
                </button>
              </>
            ) : undefined
          }
        />
      ))}
    </div>
  );
}

export function DeviceTypeManager() {
  return (
    <DictManager
      title="Виды устройств"
      listFn={() => api.deviceTypes.list()}
      createFn={(data) => api.deviceTypes.create(data)}
      updateFn={(id, data) => api.deviceTypes.update(id, data)}
      deleteFn={(id) => api.deviceTypes.delete(id)}
    />
  );
}
