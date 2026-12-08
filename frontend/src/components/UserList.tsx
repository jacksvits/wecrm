import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useRealtime } from "../hooks/useRealtime";
import { User, Role, UserDeletePreview } from "../types";
import { useAuth } from "../hooks/useAuth";
import { useCall } from "../context/CallContext";
import { PasswordField } from './PasswordField';
function isRoleObject(role: Role | string | undefined): role is Role {
  return typeof role === "object" && role !== null && "id" in role;
}
export function UserList() {
  const { user: currentUser } = useAuth();
  const { startCall } = useCall();
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [passwordModal, setPasswordModal] = useState<{ id: string; name: string } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    roleId: "" as string,
    canBeCurator: false,
    stockAccess: false,
    defaultTaskAssignee: false,
    defaultTaskCurator: false,
    novofonExtension: "" as string,
    phone: "" as string,
  });
  useEffect(() => {
    loadUsers();
    api.roles
      .list()
      .then(setRoles)
      .catch(() => {});
  }, []);
  const loadUsers = () => {
    api.users
      .list()
      .then(setUsers)
      .catch(() => {});
  };
  const openCreate = () => {
    setEditingId(null);
    setForm({ name: "", email: "", password: "", roleId: roles[0]?.id || "", canBeCurator: false, stockAccess: false, defaultTaskAssignee: false, defaultTaskCurator: false, novofonExtension: "", phone: "" });
    setError("");
    setShowModal(true);
  };
  const openEdit = (u: User) => {
    setEditingId(u.id);
    setForm({
      name: u.name,
      email: u.email,
      password: "",
      roleId: u.roleId || "",
      canBeCurator: u.canBeCurator ?? false,
      stockAccess: u.stockAccess ?? false,
      defaultTaskAssignee: u.defaultTaskAssignee ?? false,
      defaultTaskCurator: u.defaultTaskCurator ?? false,
      novofonExtension: u.novofonExtension || "",
      phone: u.phone || "",
    });
    setError("");
    setShowModal(true);
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      if (editingId) {
        const data: any = { name: form.name, roleId: form.roleId || null, stockAccess: form.stockAccess, canBeCurator: form.canBeCurator, defaultTaskAssignee: form.defaultTaskAssignee, defaultTaskCurator: form.defaultTaskCurator, novofonExtension: form.novofonExtension || null, phone: form.phone || null };
        if (form.email !== users.find((u) => u.id === editingId)?.email)
          data.email = form.email;
        await api.users.update(editingId, data);
      } else {
        await api.users.create({ ...form, roleId: form.roleId || undefined });
      }
      setShowModal(false);
      loadUsers();
    } catch (err: any) {
      setError(err.message || "Ошибка");
    }
  };
  const openResetPassword = (u: User) => {
    setPasswordModal({ id: u.id, name: u.name });
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
  };
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError("");
    if (newPassword.length < 6) {
      setPasswordError("Пароль должен быть не менее 6 символов");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Пароли не совпадают");
      return;
    }
    try {
      const target = passwordModal!;
      await api.users.resetPassword(target.id, newPassword);
      setPasswordModal(null);
      alert(`Пароль пользователя ${target.name} изменён`);
    } catch (err: any) {
      setPasswordError(err.message || "Ошибка");
    }
  };
  const [deleteModal, setDeleteModal] = useState<{
    id: string;
    name: string;
    preview: UserDeletePreview | null;
    loading: boolean;
  } | null>(null);
  const [reassignToId, setReassignToId] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const openDelete = async (u: User) => {
    setDeleteModal({ id: u.id, name: u.name, preview: null, loading: true });
    setReassignToId("");
    setDeleteError("");
    try {
      const preview = await api.users.deletePreview(u.id);
      setDeleteModal((m) => (m && m.id === u.id ? { ...m, preview, loading: false } : m));
    } catch (err: any) {
      setDeleteModal((m) => (m && m.id === u.id ? { ...m, loading: false } : m));
      setDeleteError(err.message || "Ошибка загрузки данных");
    }
  };
  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModal) return;
    setDeleteError("");
    const { id, preview } = deleteModal;
    if (preview && preview.reassign.length > 0 && !reassignToId) {
      setDeleteError("Выберите пользователя, на которого переназначить записи");
      return;
    }
    try {
      await api.users.delete(id, reassignToId || undefined);
      setDeleteModal(null);
      loadUsers();
    } catch (err: any) {
      setDeleteError(err.message || "Ошибка удаления");
    }
  };
  const filteredUsers = users.filter(
    (u) =>
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()),
  );
  const grouped = filteredUsers.reduce<
    Record<string, { role?: Role; users: User[] }>
  >((acc, u) => {
    const rid = u.roleId || "none";
    if (!acc[rid])
      acc[rid] = { role: isRoleObject(u.role) ? u.role : undefined, users: [] };
    acc[rid].users.push(u);
    return acc;
  }, {});
  const sortedGroupKeys = Object.keys(grouped).sort((a, b) => {
    const ra = grouped[a].role?.sortOrder || 999;
    const rb = grouped[b].role?.sortOrder || 999;
    return ra - rb;
  });
  const isAdmin =
    typeof currentUser?.role === "string"
      ? currentUser.role === "admin"
      : currentUser?.role?.name === "admin";
  return (
    <div>
      {" "}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {" "}
        <h2 style={{ margin: 0, fontSize: 18 }}>
          Пользователи
        </h2>{" "}
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          {" "}
          <input
            placeholder="Поиск..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              padding: "6px 12px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              fontSize: 14,
              width: 200,
            }}
          />{" "}
          {isAdmin && (
            <button
              onClick={openCreate}
              style={{
                padding: "8px 16px",
                borderRadius: 12,
                border: "none",
                background: "#1a1a1a",
                color: "#fff",
                fontSize: 14,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              + Добавить
            </button>
          )}{" "}
        </div>{" "}
      </div>{" "}
      {sortedGroupKeys.map((roleId) => {
        const group = grouped[roleId];
        const r = group.role;
        return (
          <div key={roleId} style={{ marginBottom: 20 }}>
            {" "}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 8,
              }}
            >
              {" "}
              <span
                style={{
                  padding: "3px 10px",
                  borderRadius: 10,
                  fontSize: 12,
                  fontWeight: 500,
                  background: r?.color || "#f0f0f0",
                  color: r?.textColor || "#666",
                }}
              >
                {r?.label || "Без роли"}
              </span>{" "}
              <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                {group.users.length} чел.
              </span>{" "}
            </div>{" "}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 12,
              }}
            >
              {" "}
              {group.users.map((u) => (
                <div
                  key={u.id}
                  style={{
                    background: "var(--bg-card)",
                    borderRadius: 16,
                    border: "1px solid var(--border-color)",
                    padding: 16,
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    boxShadow: "var(--shadow)",
                  }}
                >
                  {" "}
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: "50%",
                      background: u.avatar ? "transparent" : "var(--bg-hover)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                      fontWeight: 600,
                      color: "var(--text-secondary)",
                      flexShrink: 0,
                      overflow: "hidden",
                    }}
                  >
                    {u.avatar ? (
                      <img
                        src={u.avatar}
                        alt={u.name}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: "50%",
                          objectFit: "cover",
                        }}
                      />
                    ) : (
                      u.name.charAt(0).toUpperCase()
                    )}
                  </div>{" "}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {" "}
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 500,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {u.name}
                    </div>{" "}
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {u.email}
                    </div>{" "}
                    {u.phone && (
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--text-muted)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        📱 {u.phone}
                      </div>
                    )}{" "}
                    {u.canBeCurator && (
                      <span
                        style={{
                          display: "inline-block",
                          marginTop: 4,
                          padding: "2px 8px",
                          borderRadius: 8,
                          fontSize: 11,
                          fontWeight: 500,
                          background: "#dbeafe",
                          color: "#1e40af",
                        }}
                      >
                        Куратор
                      </span>
                    )}{" "}
                    {u.stockAccess && (
                      <span
                        style={{
                          display: "inline-block",
                          marginTop: 4,
                          padding: "2px 8px",
                          borderRadius: 8,
                          fontSize: 11,
                          fontWeight: 500,
                          background: "#dcfce7",
                          color: "#166534",
                        }}
                      >
                        Складской учёт
                      </span>
                    )}
                    {u.lastActiveAt && (
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--text-muted)",
                          marginTop: 2,
                        }}
                      >
                        Активность: {" "}
                        {new Date(u.lastActiveAt).toLocaleString("ru")}
                      </div>
                    )}{" "}
                  </div>{" "}
                  {u.id !== currentUser?.id && (
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      {" "}
                      <button
                        onClick={() => startCall({ id: u.id, name: u.name, avatar: u.avatar }, "audio")}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: 14,
                          padding: 4,
                        }}
                        title="Аудиозвонок"
                      >
                        📞
                      </button>{" "}
                      <button
                        onClick={() => startCall({ id: u.id, name: u.name, avatar: u.avatar }, "video")}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: 14,
                          padding: 4,
                        }}
                        title="Видеозвонок"
                      >
                        🎥
                      </button>{" "}
                    </div>
                  )}{" "}
                  {isAdmin && u.id !== currentUser?.id && (
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                      {" "}
                      <button
                        onClick={() => openResetPassword(u)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: 12,
                          padding: 4,
                        }}
                        title="Сменить пароль"
                      >
                        🔑
                      </button>{" "}
                      <button
                        onClick={() => openEdit(u)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: 12,
                          padding: 4,
                        }}
                        title="Редактировать"
                      >
                        ✏️
                      </button>{" "}
                      <button
                        onClick={() => openDelete(u)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          fontSize: 12,
                          padding: 4,
                        }}
                        title="Удалить"
                      >
                        🗑
                      </button>{" "}
                    </div>
                  )}{" "}
                </div>
              ))}{" "}
            </div>{" "}
          </div>
        );
      })}{" "}
      {filteredUsers.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: 40,
            color: "var(--text-muted)",
            fontSize: 14,
          }}
        >
          Пользователи не найдены
        </div>
      )}{" "}
      {showModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          {" "}
          <div
            style={{
              background: "var(--bg-card)",
              borderRadius: 12,
              padding: 24,
              width: "100%",
              maxWidth: 420,
              maxHeight: "90vh",
              overflow: "auto",
              boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            }}
          >
            {" "}
            <h3 style={{ margin: "0 0 16px", fontSize: 18 }}>
              {editingId ? "Редактировать пользователя" : "Новый пользователь"}
            </h3>{" "}
            {error && (
              <div
                style={{
                  color: "#dc2626",
                  fontSize: 13,
                  marginBottom: 12,
                  padding: "8px 12px",
                  background: "#fef2f2",
                  borderRadius: 10,
                }}
              >
                {error}
              </div>
            )}{" "}
            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              {" "}
              <input
                placeholder="Имя"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              />{" "}
              <input
                placeholder="Email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              />{" "}
              {!editingId && (
                <input
                  placeholder="Пароль (мин. 6 символов)"
                  type="password"
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                  required
                  style={{
                    padding: 10,
                    borderRadius: 12,
                    border: "1px solid var(--border-color)",
                    fontSize: 14,
                  }}
                />
              )}{" "}
              <select
                value={form.roleId}
                onChange={(e) => setForm({ ...form, roleId: e.target.value })}
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              >
                {" "}
                <option value="">— Без роли —</option>{" "}
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}{" "}
              </select>{" "}
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={form.canBeCurator}
                  onChange={(e) =>
                    setForm({ ...form, canBeCurator: e.target.checked })
                  }
                />
                Может быть куратором
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={form.stockAccess}
                  onChange={(e) =>
                    setForm({ ...form, stockAccess: e.target.checked })
                  }
                />
                Доступ к складскому учёту
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={form.defaultTaskAssignee}
                  onChange={(e) =>
                    setForm({ ...form, defaultTaskAssignee: e.target.checked })
                  }
                />
                Указывать исполнителем при создании новой задачи
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={form.defaultTaskCurator}
                  onChange={(e) =>
                    setForm({ ...form, defaultTaskCurator: e.target.checked })
                  }
                />
                Указывать куратором при создании новой задачи
              </label>
              <label style={{ display: 'block', marginTop: 12, fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                Телефон
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+7 (___) ___-__-__"
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd', fontSize: 14, marginTop: 4 }}
                />
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 400 }}>
                  Только один номер. При совпадении с телефоном контакта пользователь привяжется к нему и получит доступ к задачам контакта. Сменить номер может только администратор.
                </div>
              </label>
              <label style={{ display: 'block', marginTop: 12, fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                Короткий номер Novofon
                <input
                  type="text"
                  value={form.novofonExtension}
                  onChange={(e) => setForm({ ...form, novofonExtension: e.target.value })}
                  placeholder="101"
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd', fontSize: 14, marginTop: 4 }}
                />
              </label>
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  justifyContent: "flex-end",
                  marginTop: 8,
                }}
              >
                {" "}
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 12,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                  }}
                >
                  Отмена
                </button>{" "}
                <button
                  type="submit"
                  style={{
                    padding: "8px 16px",
                    borderRadius: 12,
                    border: "none",
                    background: "#1a1a1a",
                    color: "#fff",
                    cursor: "pointer",
                  }}
                >
                  {editingId ? "Сохранить" : "Создать"}
                </button>{" "}
              </div>{" "}
            </form>{" "}
          </div>{" "}
        </div>
      )}{" "}
      {deleteModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          {" "}
          <div
            style={{
              background: "var(--bg-card)",
              borderRadius: 12,
              padding: 24,
              width: "100%",
              maxWidth: 440,
              maxHeight: "90vh",
              overflow: "auto",
              boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            }}
          >
            {" "}
            <h3 style={{ margin: "0 0 16px", fontSize: 18 }}>
              Удалить пользователя «{deleteModal.name}»?
            </h3>{" "}
            {deleteModal.loading && (
              <div style={{ fontSize: 14, color: "var(--text-muted)", marginBottom: 12 }}>
                Загрузка связанных записей...
              </div>
            )}{" "}
            {!deleteModal.loading && deleteModal.preview && deleteModal.preview.reassign.length === 0 && deleteModal.preview.remove.length === 0 && (
              <div style={{ fontSize: 14, color: "var(--text-muted)", marginBottom: 12 }}>
                У пользователя нет связанных записей. Удаление безопасно.
              </div>
            )}{" "}
            {!deleteModal.loading && deleteModal.preview && deleteModal.preview.reassign.length > 0 && (
              <>
                <div
                  style={{
                    fontSize: 14,
                    marginBottom: 8,
                    color: "var(--text-secondary)",
                  }}
                >
                  У пользователя есть связанные записи. Выберите, на кого их переназначить:
                </div>
                <div
                  style={{
                    border: "1px solid var(--border-color)",
                    borderRadius: 10,
                    padding: "10px 12px",
                    marginBottom: 12,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    maxHeight: 180,
                    overflow: "auto",
                  }}
                >
                  {deleteModal.preview.reassign.map((l) => (
                    <div
                      key={l.key}
                      style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}
                    >
                      <span>{l.label}</span>
                      <span style={{ color: "var(--text-muted)" }}>{l.count}</span>
                    </div>
                  ))}
                </div>
                <select
                  value={reassignToId}
                  onChange={(e) => setReassignToId(e.target.value)}
                  style={{
                    width: "100%",
                    padding: 10,
                    borderRadius: 12,
                    border: "1px solid var(--border-color)",
                    fontSize: 14,
                    marginBottom: 8,
                  }}
                >
                  <option value="">— Выберите пользователя —</option>
                  {deleteModal.preview.candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.role?.label ? ` (${c.role.label})` : ""}
                    </option>
                  ))}
                </select>
              </>
            )}{" "}
            {!deleteModal.loading && deleteModal.preview && deleteModal.preview.remove.length > 0 && (
              <div
                style={{
                  fontSize: 13,
                  color: "var(--text-muted)",
                  marginBottom: 12,
                  padding: "8px 12px",
                  background: "var(--bg-secondary, rgba(0,0,0,0.04))",
                  borderRadius: 10,
                }}
              >
                Также будут удалены:{" "}
                {deleteModal.preview.remove
                  .map((l) => `${l.label.toLowerCase()} (${l.count})`)
                  .join(", ")}
              </div>
            )}{" "}
            {deleteModal.preview && deleteModal.preview.reassign.length > 0 && deleteModal.preview.candidates.length === 0 && (
              <div
                style={{
                  color: "#dc2626",
                  fontSize: 13,
                  marginBottom: 12,
                  padding: "8px 12px",
                  background: "#fef2f2",
                  borderRadius: 10,
                }}
              >
                В системе нет других пользователей для переназначения записей
              </div>
            )}{" "}
            {deleteError && (
              <div
                style={{
                  color: "#dc2626",
                  fontSize: 13,
                  marginBottom: 12,
                  padding: "8px 12px",
                  background: "#fef2f2",
                  borderRadius: 10,
                }}
              >
                {deleteError}
              </div>
            )}{" "}
            <form
              onSubmit={handleDelete}
              style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}
            >
              {" "}
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  cursor: "pointer",
                }}
              >
                Отмена
              </button>{" "}
              <button
                type="submit"
                style={{
                  padding: "8px 16px",
                  borderRadius: 12,
                  border: "none",
                  background: "#dc2626",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                Удалить
              </button>{" "}
            </form>{" "}
          </div>{" "}
        </div>
      )}{" "}
      {passwordModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: 16,
          }}
        >
          {" "}
          <div
            style={{
              background: "var(--bg-card)",
              borderRadius: 12,
              padding: 24,
              width: "100%",
              maxWidth: 420,
              boxShadow: "0 20px 60px rgba(0,0,0,0.3)",
            }}
          >
            {" "}
            <h3 style={{ margin: "0 0 16px", fontSize: 18 }}>
              Смена пароля: {passwordModal.name}
            </h3>{" "}
            <div
              style={{
                fontSize: 13,
                color: "var(--text-muted)",
                marginBottom: 12,
              }}
            >
              Новый пароль будет установлен без ввода текущего
            </div>{" "}
            {passwordError && (
              <div
                style={{
                  color: "#dc2626",
                  fontSize: 13,
                  marginBottom: 12,
                  padding: "8px 12px",
                  background: "#fef2f2",
                  borderRadius: 10,
                }}
              >
                {passwordError}
              </div>
            )}{" "}
            <form
              onSubmit={handleResetPassword}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              {" "}
              <input
                placeholder="Новый пароль (мин. 6 символов)"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              />{" "}
              <input
                placeholder="Подтверждение пароля"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                }}
              />{" "}
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  justifyContent: "flex-end",
                  marginTop: 8,
                }}
              >
                {" "}
                <button
                  type="button"
                  onClick={() => setPasswordModal(null)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 12,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-card)",
                    cursor: "pointer",
                  }}
                >
                  Отмена
                </button>{" "}
                <button
                  type="submit"
                  style={{
                    padding: "8px 16px",
                    borderRadius: 12,
                    border: "none",
                    background: "#1a1a1a",
                    color: "#fff",
                    cursor: "pointer",
                  }}
                >
                  Сохранить
                </button>{" "}
              </div>{" "}
            </form>{" "}
          </div>{" "}
        </div>
      )}{" "}
    </div>
  );
}
