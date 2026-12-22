import { useState } from "react";
import { ContactTypeManager } from "./ContactTypeManager";
import { ContactCustomFieldsManager } from "./ContactCustomFieldsManager";
import { AccessDirectionManager, DeviceTypeManager } from "./AdditionalDataManagers";

type SubTab = "types" | "customFields" | "additionalData";

export function ContactSettings() {
  const [subTab, setSubTab] = useState<SubTab>("types");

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
          <AccessDirectionManager />
          <DeviceTypeManager />
        </div>
      )}
    </div>
  );
}
