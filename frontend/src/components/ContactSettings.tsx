import { useEffect, useState } from "react";
import { ContactTypeManager } from "./ContactTypeManager";
import { ContactCustomFieldsManager } from "./ContactCustomFieldsManager";
import { ContactDataGroups, DeviceTypeManager } from "./AdditionalDataManagers";

type SubTab = "types" | "customFields" | "additionalData";

export function ContactSettings() {
  const [subTab, setSubTab] = useState<SubTab>("types");
  // Плагин «Учёт компьютеров»: секция «Виды устройств» — только при активном плагине
  const [computerPluginActive, setComputerPluginActive] = useState(false);
  useEffect(() => {
    fetch("/api/computer-plugin/status", { headers: { ...(localStorage.getItem("token") ? { "X-Auth-Token": localStorage.getItem("token")! } : {}) } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setComputerPluginActive(d.isActive === true) })
      .catch(() => {});
  }, []);

  const subTabStyle = (active: boolean): React.CSSProperties => ({
    padding: "6px 14px",
    borderRadius: 10,
    cursor: "pointer",
    fontSize: 13,
    background: active ? "var(--text-primary)" : "var(--bg-card)",
    color: active ? "var(--bg-card)" : "var(--text-primary)",
    border: active ? "none" : "1px solid var(--border-color)",
  });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
        <button style={subTabStyle(subTab === "types")} onClick={() => setSubTab("types")}>
          Типы контактов
        </button>
        <button style={subTabStyle(subTab === "customFields")} onClick={() => setSubTab("customFields")}>
          Дополнительные поля
        </button>
        <button style={subTabStyle(subTab === "additionalData")} onClick={() => setSubTab("additionalData")}>
          Дополнительные данные
        </button>
      </div>
      {subTab === "types" && <ContactTypeManager />}
      {subTab === "customFields" && <ContactCustomFieldsManager />}
      {subTab === "additionalData" && (
        <div>
          <ContactDataGroups />
          {computerPluginActive && <DeviceTypeManager />}
        </div>
      )}
    </div>
  );
}
