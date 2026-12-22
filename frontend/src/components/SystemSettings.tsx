import { useEffect, useState } from "react";
import ReactQuill from './LazyQuill' ;
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";
import { loadBranding } from "../lib/branding";
import { TIMEZONES } from "../lib/timezones";
import { setSystemTimezone } from "../lib/formatDate";
import { THEMES } from "../lib/themes";
import { User, AutoReplyTrigger } from "../types";
import PromoBlocks from "./PromoBlocks";
import AdBlocks from "./AdBlocks";
import LoginSlides from "./LoginSlides";
import { CallHistory } from "./CallHistory";
import { SeoSettings } from "./SeoSettings";
import { RequisitesSettings } from "./RequisitesSettings";
import { MenuLinksSettings } from "./MenuLinksSettings";
import { HeaderMenuSettings } from "./HeaderMenuSettings";
import { safeHtml } from '../lib/safeHtml';

// WYSIWYG-редактор — та же конфигурация, что и в остальных текстовых полях проекта
const quillModules = {
  toolbar: [
    ["bold", "italic", "underline", "strike"],
    [{ list: "ordered" }, { list: "bullet" }],
    ["link"],
    ["clean"],
  ],
};

const quillFormats = ["bold", "italic", "underline", "strike", "list", "bullet", "link"];

// === Обработчик: конструктор пользовательских условий отправки ===
type HandlerCond = { param: string; op: string; value: string };
type HandlerRule = { logic: "and" | "or"; conditions: HandlerCond[]; text?: string };
type HandlerRuleSet = { mode: "always" | "rules"; rules: HandlerRule[] };
type HandlerRulesState = { greeting: HandlerRuleSet; completion: HandlerRuleSet };

const HANDLER_COND_PARAMS: { value: string; label: string; valueKind: "none" | "text" | "number" | "channel" | "tags" | "types"; placeholder?: string; ops: { value: string; label: string }[] }[] = [
  { value: "contact.phone", label: "Телефон контакта", valueKind: "none", ops: [{ value: "set", label: "указан" }, { value: "not_set", label: "не указан" }] },
  { value: "contact.email", label: "Email контакта", valueKind: "none", ops: [{ value: "set", label: "указан" }, { value: "not_set", label: "не указан" }] },
  { value: "contact.org", label: "Организация контакта", valueKind: "none", ops: [{ value: "set", label: "указана" }, { value: "not_set", label: "не указана" }] },
  { value: "contact.type", label: "Тип контакта", valueKind: "types", ops: [{ value: "eq", label: "равен" }, { value: "neq", label: "не равен" }] },
  { value: "contact.tags", label: "Метка контакта", valueKind: "tags", ops: [{ value: "contains", label: "содержит" }, { value: "not_contains", label: "не содержит" }] },
  { value: "task.channel", label: "Канал задачи", valueKind: "channel", ops: [{ value: "eq", label: "равен" }, { value: "neq", label: "не равен" }] },
  { value: "task.manager_replied", label: "Менеджер ответил в обсуждении", valueKind: "none", ops: [{ value: "is", label: "да" }, { value: "is_not", label: "нет" }] },
  { value: "task.greeted", label: "Авто-сообщение уже отправлено в задачу", valueKind: "none", ops: [{ value: "is", label: "да" }, { value: "is_not", label: "нет" }] },
  { value: "contact.recent", label: "Задачи контакта с авто-сообщением за последние", valueKind: "number", placeholder: "часов", ops: [{ value: "within", label: "были за N часов" }, { value: "not_within", label: "не было за N часов" }] },
  { value: "time.range", label: "Текущее время", valueKind: "text", placeholder: "09:00-18:00", ops: [{ value: "in", label: "в диапазоне" }, { value: "not_in", label: "вне диапазона" }] },
];

const emptyHandlerRuleSet = (): HandlerRuleSet => ({ mode: "always", rules: [] });

function HandlerRuleSetEditor({ value, onChange, title, contactTags, contactTypes }: { value: HandlerRuleSet; onChange: (v: HandlerRuleSet) => void; title: string; contactTags: string[]; contactTypes: { name: string; label: string }[] }) {
  const setRuleSet = (patch: Partial<HandlerRuleSet>) => onChange({ ...value, ...patch });
  const setRule = (i: number, rule: HandlerRule) => { const rules = value.rules.slice(); rules[i] = rule; setRuleSet({ rules }); };
  const setCond = (i: number, j: number, cond: HandlerCond) => { const rule = value.rules[i]; const conditions = rule.conditions.slice(); conditions[j] = cond; setRule(i, { ...rule, conditions }); };
  const inputStyle: any = { padding: "7px 10px", borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-color)", color: "var(--text-color)", fontSize: 13, outline: "none" };
  const btnStyle: any = { padding: "6px 12px", borderRadius: 8, background: "transparent", color: "var(--text-secondary)", border: "1px solid var(--border-color)", cursor: "pointer", fontSize: 13 };
  const delStyle: any = { ...btnStyle, padding: "2px 9px", color: "#ff3b30" };
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".04em" }}>{title}</span>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
          <input type="radio" checked={value.mode === "always"} onChange={() => setRuleSet({ mode: "always" })} /> Всегда
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
          <input type="radio" checked={value.mode === "rules"} onChange={() => setRuleSet({ mode: "rules" })} /> По правилам
        </label>
      </div>
      {value.mode === "rules" && (
        <div style={{ border: "1px dashed var(--border-color)", borderRadius: 10, padding: 12 }}>
          {value.rules.length === 0 && (
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 10 }}>
              Правил нет — сообщение отправляется всегда. Добавьте правило ниже.
            </div>
          )}
          {value.rules.map((rule, i) => (
            <div key={i} style={{ marginBottom: 12, padding: 10, borderRadius: 10, background: "var(--bg-color)", border: "1px solid var(--border-color)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Правило {i + 1}</span>
                <select value={rule.logic} onChange={(e) => setRule(i, { ...rule, logic: e.target.value as "and" | "or" })} style={inputStyle}>
                  <option value="and">все условия (И)</option>
                  <option value="or">любое условие (ИЛИ)</option>
                </select>
                <button onClick={() => setRuleSet({ rules: value.rules.filter((_, x) => x !== i) })} style={delStyle}>Удалить правило</button>
              </div>
              {rule.conditions.map((cond, j) => {
                const param = HANDLER_COND_PARAMS.find((p) => p.value === cond.param) || HANDLER_COND_PARAMS[0];
                return (
                  <div key={j} style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      value={cond.param}
                      onChange={(e) => { const p = HANDLER_COND_PARAMS.find((x) => x.value === e.target.value) || HANDLER_COND_PARAMS[0]; setCond(i, j, { param: p.value, op: p.ops[0].value, value: "" }); }}
                      style={{ ...inputStyle, minWidth: 230 }}
                    >
                      {HANDLER_COND_PARAMS.map((p) => (<option key={p.value} value={p.value}>{p.label}</option>))}
                    </select>
                    <select value={cond.op} onChange={(e) => setCond(i, j, { ...cond, op: e.target.value })} style={inputStyle}>
                      {param.ops.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
                    </select>
                    {param.valueKind !== "none" && param.valueKind !== "channel" && (
                      <input
                        type={param.valueKind === "number" ? "number" : "text"}
                        value={cond.value}
                        placeholder={param.placeholder}
                        onChange={(e) => setCond(i, j, { ...cond, value: e.target.value })}
                        style={{ ...inputStyle, width: 140 }}
                      />
                    )}
                    {param.valueKind === "channel" && (
                      <select value={cond.value} onChange={(e) => setCond(i, j, { ...cond, value: e.target.value })} style={inputStyle}>
                        <option value="">— канал —</option>
                        <option value="max">MAX</option>
                        <option value="telegram">Telegram</option>
                        <option value="vk">ВК сообщество</option>
                      </select>
                    )}
                    {param.valueKind === "tags" && (
                      <select value={cond.value} onChange={(e) => setCond(i, j, { ...cond, value: e.target.value })} style={{ ...inputStyle, minWidth: 160 }}>
                        <option value="">— метка —</option>
                        {contactTags.map((t) => (<option key={t} value={t}>{t}</option>))}
                      </select>
                    )}
                    {param.valueKind === "types" && (
                      <select value={cond.value} onChange={(e) => setCond(i, j, { ...cond, value: e.target.value })} style={{ ...inputStyle, minWidth: 160 }}>
                        <option value="">— тип —</option>
                        {contactTypes.map((t) => (<option key={t.name} value={t.name}>{t.label || t.name}</option>))}
                      </select>
                    )}
                    <button onClick={() => setRule(i, { ...rule, conditions: rule.conditions.filter((_, x) => x !== j) })} title="Удалить условие" style={delStyle}>×</button>
                  </div>
                );
              })}
              <button onClick={() => setRule(i, { ...rule, conditions: [...rule.conditions, { param: "contact.phone", op: "set", value: "" }] })} style={btnStyle}>+ Условие</button>
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>Свой текст для этого правила (необязательно)</div>
                <ReactQuill
                  theme="snow"
                  value={rule.text || ""}
                  onChange={(text) => setRule(i, { ...rule, text })}
                  modules={quillModules}
                  formats={quillFormats}
                  placeholder="Пусто — отправится основной текст выше. Работают [name], [task] и блоки [if !phone]…[/if]"
                />
              </div>
            </div>
          ))}
          <button onClick={() => setRuleSet({ rules: [...value.rules, { logic: "and", conditions: [{ param: "contact.phone", op: "set", value: "" }] }] })} style={btnStyle}>+ Правило (иначе если…)</button>
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
            Сообщение отправляется, если сработало хотя бы одно правило.
          </p>
        </div>
      )}
    </div>
  );
}

// Шаблоны «по умолчанию» для обработчика — подставляются кнопкой «По умолчанию»
const HANDLER_DEFAULT_GREETING = `<p>Здравствуйте, <strong>[name]</strong>.</p><p><br></p><p>Заявка № <strong>[task]</strong></p><p>Менеджера уже позвал. Ожидайте пожалуйста.</p><p>(Если это очень срочно - напишите: "срочно!")</p><p>----------------------------------------</p><p>Пока оператор подключается скажите пожалуйста:</p><ul><li>Подскажите Ваш номер телефона.</li><li>Вы обращаетесь от организации?</li></ul>`;

const HANDLER_DEFAULT_COMPLETION = `<p>Задача № <strong>[task]</strong> перешла в статус "<strong>Выполнено</strong>". </p><p>Если есть ещё вопросы, то обращайтесь иначе будет создана новая заявка.</p><p>Через 10 мин перейдёт в статус "<strong>Завершено</strong>"</p><p>----------------------------------------</p><p>Будем рады если оставите отзыв: <a href="https://yandex.ru/maps/-/CLdgeDoA" rel="noopener noreferrer" target="_blank">Yandex</a> / <a href="https://2gis.ru/reviews/70000001089480719/addReview" rel="noopener noreferrer" target="_blank">2Gis</a></p><p>Заранее благодарим! </p><p> </p>`;

const TAB_CONFIGS = [
  { key: "programs", label: "Программы", defaultPath: "/volume3/SOFT" },
  { key: "drivers", label: "Драйвера", defaultPath: "/volume3/DRIVER" },
  { key: "documents", label: "Документы", defaultPath: "/volume2/BOOK" },
  { key: "games", label: "Игры", defaultPath: "/volume3/GAME" },
];

type SystemSubTab = "design" | "themes" | "storage" | "promo" | "ads" | "slides" | "calls" | "handler" | "autoreply" | "legal" | "requisites" | "seo" | "menu";
type MenuSection = "auth" | "header";

export function SystemSettings() {
  // По умолчанию открываем под-вкладку «Дизайн»
  const [subTab, setSubTab] = useState<SystemSubTab>("design");
  // Вложенные вкладки раздела «Меню» (Настройки → Системные → Меню)
  const [menuSection, setMenuSection] = useState<MenuSection>("auth"); const { user } = useAuth() as any ; const ssPages: string[] = (user as any)?.allowedPages || [] ; const catalogAllowed = ssPages.length === 0 || ssPages.includes('/products') ; const callsAllowed = (user as any)?.crmCalls !== false ; const tasksAllowedSS = ssPages.length === 0 || ssPages.includes('/tasks') ;
  const [settings, setSettings] = useState<Record<string, { url: string; path: string }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  // === Брендинг: иконка приложения, логотип компании, логотип тёмной темы, цвет акцента ===
  const [branding, setBranding] = useState<{ iconUrl: string | null; logoUrl: string | null; darkLogoUrl: string | null; accentColor: string | null; defaultTheme: string | null; timezone: string; newsCoverUrl: string | null; productDefaultImageUrl: string | null; productCardStyle: string | null; splashEnabled: boolean; splashUrl: string | null }>({ iconUrl: null, logoUrl: null, darkLogoUrl: null, accentColor: null, timezone: "Europe/Moscow", newsCoverUrl: null, productDefaultImageUrl: null, productCardStyle: null, defaultTheme: null, splashEnabled: true, splashUrl: null });
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [newsCoverFile, setNewsCoverFile] = useState<File | null>(null);
  const [productDefaultImageFile, setProductDefaultImageFile] = useState<File | null>(null);
  const [splashVideoFile, setSplashVideoFile] = useState<File | null>(null);
  const [splashToggling, setSplashToggling] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [darkLogoFile, setDarkLogoFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [accentInput, setAccentInput] = useState("");
  const [accentSaving, setAccentSaving] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);

  // Текущая организация (tenant) — администратору показываем, чьи настройки дизайна он редактирует.
  // У каждой организации своя БД, поэтому настройки дизайна изолированы и применяются только к её поддомену.
  const [designTenant, setDesignTenant] = useState<{ name: string; isMain: boolean } | null>(null);
  useEffect(() => {
    fetch("/api/platform/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data) setDesignTenant(data); })
      .catch(() => {});
  }, []);

  // === Обработчик: авто-сообщения в обсуждение задачи ===
  const [handlerGreeting, setHandlerGreeting] = useState("");
  const [handlerCompletion, setHandlerCompletion] = useState("");
  const [handlerUserId, setHandlerUserId] = useState<string | null>(null);
  const [handlerRules, setHandlerRules] = useState<HandlerRulesState>({ greeting: emptyHandlerRuleSet(), completion: emptyHandlerRuleSet() });
  const [handlerContactTags, setHandlerContactTags] = useState<string[]>([]);
  const [handlerContactTypes, setHandlerContactTypes] = useState<{ name: string; label: string }[]>([]);
  useEffect(() => { if (subTab === 'promo' && !catalogAllowed) setSubTab('design') ; if (subTab === 'autoreply' && !tasksAllowedSS) setSubTab('design') ; if (subTab === 'legal' && !catalogAllowed) setSubTab('design') ; }, [subTab, catalogAllowed, tasksAllowedSS]) ; const [handlerUsers, setHandlerUsers] = useState<User[]>([]);
  const [handlerLoading, setHandlerLoading] = useState(true);
  const [handlerSaving, setHandlerSaving] = useState(false);

  // === Автоответчик: триггеры и ответы в обсуждениях задач ===
  const [arUserId, setArUserId] = useState<string | null>(null);
  const [arTriggers, setArTriggers] = useState<AutoReplyTrigger[]>([]);
  const [arUsers, setArUsers] = useState<User[]>([]);
  const [arNewWord, setArNewWord] = useState("");
  const [arNewAnswer, setArNewAnswer] = useState("");
  const [arLoading, setArLoading] = useState(true);
  const [arSaving, setArSaving] = useState(false);
  // Редактируемый триггер: id → { word, answer }
  const [arEditing, setArEditing] = useState<Record<string, { word: string; answer: string }>>({});

  // === Юридические документы: публичная оферта и политика конфиденциальности ===
  const [legalOffer, setLegalOffer] = useState("");
  const [legalPrivacy, setLegalPrivacy] = useState("");
  const [legalCookies, setLegalCookies] = useState("");
  const [legalLoading, setLegalLoading] = useState(true);
  const [legalSaving, setLegalSaving] = useState<"offer" | "privacy" | "cookies" | null>(null);

  useEffect(() => {
    Promise.all([api.handlerSettings.get(), api.autoReplySettings.get(), api.users.list()])
      .then(([s, ar, users]) => {
        setHandlerGreeting(s.greeting || "");
        setHandlerCompletion(s.completion || "");
        setHandlerUserId(s.userId || null);
        setHandlerContactTags(s.contactTags || []);
        setHandlerContactTypes(s.contactTypes || []);
        try {
          const parsedRules = s.rules ? JSON.parse(s.rules) : null;
          if (parsedRules && typeof parsedRules === "object") {
            setHandlerRules({
              greeting: parsedRules.greeting && Array.isArray(parsedRules.greeting.rules) ? parsedRules.greeting : emptyHandlerRuleSet(),
              completion: parsedRules.completion && Array.isArray(parsedRules.completion.rules) ? parsedRules.completion : emptyHandlerRuleSet(),
            });
          }
        } catch { /* повреждённые правила — режим «Всегда» */ }
        setHandlerUsers(users || []);
        setArUserId(ar.userId || null);
        setArTriggers(ar.triggers || []);
        setArUsers(users || []);
        setArLoading(false);
        setHandlerLoading(false);
      })
      .catch(() => {
        setArLoading(false);
        setHandlerLoading(false);
      });
  }, []);

  useEffect(() => {
    Promise.all([api.legal.get("offer"), api.legal.get("privacy"), api.legal.get("cookies")])
      .then(([offer, privacy, cookies]) => {
        setLegalOffer(offer.content || "");
        setLegalPrivacy(privacy.content || "");
        setLegalCookies(cookies.content || "");
        setLegalLoading(false);
      })
      .catch(() => setLegalLoading(false));
  }, []);

  const saveHandler = async () => {
    setHandlerSaving(true);
    try {
      await api.handlerSettings.save({
        greeting: handlerGreeting,
        completion: handlerCompletion,
        rules: JSON.stringify(handlerRules),
        userId: handlerUserId,
      });
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setHandlerSaving(false);
    }
  };

  // === Автоответчик: обработчики ===
  const saveArUser = async () => {
    setArSaving(true);
    try {
      await api.autoReplySettings.saveUser(arUserId);
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setArSaving(false);
    }
  };

  const addArTrigger = async () => {
    if (!arNewWord.trim() || !arNewAnswer.trim()) {
      alert("Заполните слово-триггер и ответ");
      return;
    }
    setArSaving(true);
    try {
      const trigger = await api.autoReplySettings.addTrigger({ word: arNewWord.trim(), answer: arNewAnswer });
      setArTriggers((prev) => [...prev, trigger]);
      setArNewWord("");
      setArNewAnswer("");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setArSaving(false);
    }
  };

  const toggleArTrigger = async (t: AutoReplyTrigger) => {
    try {
      const updated = await api.autoReplySettings.updateTrigger(t.id, { isActive: !t.isActive });
      setArTriggers((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...updated } : x)));
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    }
  };

  const saveArTrigger = async (t: AutoReplyTrigger) => {
    const edit = arEditing[t.id];
    if (!edit) return;
    if (!edit.word.trim() || !edit.answer.trim()) {
      alert("Заполните слово-триггер и ответ");
      return;
    }
    setArSaving(true);
    try {
      const updated = await api.autoReplySettings.updateTrigger(t.id, { word: edit.word.trim(), answer: edit.answer });
      setArTriggers((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...updated } : x)));
      setArEditing((prev) => {
        const next = { ...prev };
        delete next[t.id];
        return next;
      });
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setArSaving(false);
    }
  };

  const deleteArTrigger = async (t: AutoReplyTrigger) => {
    if (!confirm(`Удалить триггер "${t.word}"?`)) return;
    try {
      await api.autoReplySettings.deleteTrigger(t.id);
      setArTriggers((prev) => prev.filter((x) => x.id !== t.id));
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    }
  };

  useEffect(() => {
    fetch("/api/branding")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!b) return;
        setBranding({ iconUrl: b.iconUrl, logoUrl: b.logoUrl, darkLogoUrl: b.darkLogoUrl, accentColor: b.accentColor, defaultTheme: b.defaultTheme || null, timezone: b.timezone || "UTC", newsCoverUrl: b.newsCoverUrl, productDefaultImageUrl: b.productDefaultImageUrl || null, productCardStyle: b.productCardStyle || null, splashEnabled: b.splashEnabled ?? true, splashUrl: b.splashUrl || null });
        setAccentInput(b.accentColor || "");
      })
      .catch(() => {});
  }, []);

  const uploadBranding = async (kind: "icon" | "logo" | "dark-logo" | "news-cover" | "product-default-image", file: File) => {
    setUploading(kind);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/branding/${kind}`, {
        method: "POST",
        headers: token ? { 'X-Auth-Token': token as string } : undefined,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка загрузки");
      setBranding((prev) => ({
        ...prev,
        ...(kind === "icon" ? { iconUrl: data.iconUrl } : kind === "logo" ? { logoUrl: data.logoUrl } : kind === "news-cover" ? { newsCoverUrl: data.newsCoverUrl } : kind === "product-default-image" ? { productDefaultImageUrl: data.productDefaultImageUrl } : { darkLogoUrl: data.darkLogoUrl }),
      }));
      await loadBranding(); // применить сразу: favicon, manifest PWA, логотип, цвет акцента
      if (kind === "icon") setIconFile(null);
      else if (kind === "logo") setLogoFile(null);
      else if (kind === "news-cover") setNewsCoverFile(null);
      else if (kind === "product-default-image") setProductDefaultImageFile(null);
      else setDarkLogoFile(null);
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setUploading(null);
    }
  };

  // Системный часовой пояс организации (только админ) — действует у всех,
  // у кого в профиле не выбран личный пояс
  const saveTimezone = async (tz: string) => {
    const res = await fetch("/api/branding/timezone", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(localStorage.getItem("token") ? { "X-Auth-Token": localStorage.getItem("token")! } : {}),
      },
      body: JSON.stringify({ timezone: tz }),
    });
    if (res.ok) {
      setBranding((prev: any) => ({ ...prev, timezone: tz }));
      setSystemTimezone(tz);
    }
  };

  // Сброс обложки новостей к дефолту (без картинки)
  const resetNewsCover = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/news-cover", {
        method: "DELETE",
        headers: token ? { 'X-Auth-Token': token as string } : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка сброса");
      setBranding((prev) => ({ ...prev, newsCoverUrl: null }));
      await loadBranding();
      alert("Сброшено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    }
  };

  // Сброс изображения товара по умолчанию (пустая подложка у товаров без фото)
  const resetProductDefaultImage = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/product-default-image", {
        method: "DELETE",
        headers: token ? { 'X-Auth-Token': token as string } : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка сброса");
      setBranding((prev) => ({ ...prev, productDefaultImageUrl: null }));
      await loadBranding();
      alert("Сброшено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    }
  };

  // === Заставка при запуске: показ вкл/выкл, загрузка своего видео, сброс к дефолту ===
  const toggleSplashEnabled = async () => {
    setSplashToggling(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/splash/enabled", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { 'X-Auth-Token': token as string } : {}),
        },
        body: JSON.stringify({ enabled: !branding.splashEnabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка сохранения");
      setBranding((prev) => ({ ...prev, splashEnabled: data.splashEnabled }));
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setSplashToggling(false);
    }
  };

  const uploadSplash = async (file: File) => {
    setUploading("splash");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/splash", {
        method: "POST",
        headers: token ? { 'X-Auth-Token': token as string } : undefined,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка загрузки");
      setBranding((prev) => ({ ...prev, splashUrl: data.splashUrl }));
      setSplashVideoFile(null);
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setUploading(null);
    }
  };

  // Сброс заставки к видео по умолчанию (/splash.mp4)
  const resetSplash = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/splash", {
        method: "DELETE",
        headers: token ? { 'X-Auth-Token': token as string } : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Ошибка сброса");
      setBranding((prev) => ({ ...prev, splashUrl: null }));
      alert("Сброшено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    }
  };

  // Сохранение цвета акцента: пустое значение — сброс к цвету по умолчанию
  const saveAccentColor = async (color: string | null) => {
    setAccentSaving(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/accent-color", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { 'X-Auth-Token': token as string } : {}),
        },
        body: JSON.stringify({ color }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка сохранения");
      setBranding((prev) => ({ ...prev, accentColor: data.accentColor }));
      setAccentInput(data.accentColor || "");
      await loadBranding(); // применить цвет сразу
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setAccentSaving(false);
    }
  };

  // Сохранение темы оформления проекта
  const saveTheme = async (theme: string) => {
    setThemeSaving(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/theme", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { 'X-Auth-Token': token as string } : {}),
        },
        body: JSON.stringify({ theme }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка сохранения");
      setBranding((prev) => ({ ...prev, defaultTheme: data.defaultTheme }));
      await loadBranding(); // применить тему сразу
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setThemeSaving(false);
    }
  };

  // Стиль карточек товаров на витрине: gloss (глянец) | flat (классика) | neomorph
  const [cardStyleSaving, setCardStyleSaving] = useState(false);
  const saveProductCardStyle = async (style: string) => {
    setCardStyleSaving(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch("/api/branding/product-card-style", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { 'X-Auth-Token': token as string } : {}),
        },
        body: JSON.stringify({ style }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Ошибка сохранения");
      setBranding((prev) => ({ ...prev, productCardStyle: data.productCardStyle }));
      await loadBranding(); // применить стиль сразу
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setCardStyleSaving(false);
    }
  };

  // === Под-вкладка «Темы»: выбор темы оформления проекта ===
  const renderThemes = () => {
    const current = branding.defaultTheme || "classic";
    return (
      <div>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>
          Тема применяется для всего проекта. Тёмный режим (профиль → «Тёмная тема») работает
          поверх темы и окрашивается в её палитру. Цвет акцента из вкладки «Дизайн» имеет приоритет.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 16 }}>
          {THEMES.map((t) => {
            const selected = current === t.key;
            return (
              <button
                key={t.key}
                onClick={() => saveTheme(t.key)}
                disabled={themeSaving}
                style={{
                  textAlign: "left",
                  padding: 0,
                  borderRadius: 14,
                  border: selected ? "2px solid var(--accent-color)" : "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  cursor: "pointer",
                  overflow: "hidden",
                  transition: "all 0.2s",
                }}
              >
                {/* Превью темы: миниатюра интерфейса в её палитре */}
                <div style={{ display: "flex", height: 120, background: t.light.body }}>
                  <div style={{ width: 26, background: t.light.sidebar, borderRight: `1px solid ${t.light.border}` }} />
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: 8, gap: 6 }}>
                    <div style={{ height: 14, borderRadius: 4, background: t.light.sidebar, border: `1px solid ${t.light.border}` }} />
                    <div style={{ flex: 1, borderRadius: 6, background: t.light.card, border: `1px solid ${t.light.border}`, padding: 5, display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ height: 6, width: "70%", borderRadius: 3, background: t.light.textSecondary, opacity: 0.6 }} />
                      <div style={{ height: 6, width: "45%", borderRadius: 3, background: t.light.border }} />
                      <div style={{ marginTop: "auto", height: 10, width: 44, borderRadius: 5, background: t.light.accent }} />
                    </div>
                  </div>
                </div>
                <div style={{ padding: "12px 14px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{t.label}</span>
                    {selected && <span style={{ fontSize: 12, color: "var(--accent-color)", fontWeight: 600 }}>Выбрана</span>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>{t.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  useEffect(() => {
    api.files
      .tabs()
      .then((data: any[]) => {
        const map: Record<string, { url: string; path: string }> = {};
        data.forEach((t) => {
          map[t.tabKey] = { url: t.url || "", path: t.path || "" };
        });
        TAB_CONFIGS.forEach((cfg) => {
          if (!map[cfg.key]?.path) {
            map[cfg.key] = { ...(map[cfg.key] || {}), path: cfg.defaultPath };
          }
        });
        setSettings(map);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const updateField = (key: string, field: "url" | "path", value: string) => {
    setSettings((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || { url: "", path: "" }), [field]: value },
    }));
  };

  const save = async (key: string) => {
    setSaving(key);
    try {
      const s = settings[key] || { url: "", path: "" };
      await api.files.updateTab(key, s.url, s.path);
      alert("Сохранено");
    } catch (e: any) {
      alert("Ошибка: " + e.message);
    } finally {
      setSaving(null);
    }
  };

  // Стиль под-вкладок — в единой стилистике с основными вкладками настроек
  const subTabStyle = (isActive: boolean): React.CSSProperties => ({
    padding: "10px 20px",
    borderRadius: 12,
    border: "none",
    background: isActive ? "var(--text-primary)" : "transparent",
    color: isActive ? "var(--bg-card)" : "var(--text-secondary)",
    fontSize: 14,
    fontWeight: 500,
    cursor: "pointer",
    transition: "all 0.2s",
  });

  // === Под-вкладка «Хранение»: пути к NFS-папкам для страницы «Файлы» ===
  const renderStorage = () => {
    if (loading) return <div style={{ padding: 20, color: "var(--text-muted)" }}>Загрузка...</div>;

    return (
      <div>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>
          Настройка путей к NFS-папкам для вкладок на странице «Файлы»
        </p>

        {TAB_CONFIGS.map((cfg) => (
          <div
            key={cfg.key}
            style={{
              marginBottom: 20,
              padding: 20,
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>{cfg.label}</div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, color: "var(--text-muted)" }}>
                Путь к NFS папке
              </label>
              <input
                type="text"
                value={settings[cfg.key]?.path || cfg.defaultPath}
                onChange={(e) => updateField(cfg.key, "path", e.target.value)}
                placeholder="/volume3/SOFT"
                style={{
                  width: "100%",
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-color)",
                  color: "var(--text-color)",
                  fontSize: 14,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </div>

            <button
              onClick={() => save(cfg.key)}
              disabled={saving === cfg.key}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                background: "#007AFF",
                color: "#fff",
                border: "none",
                cursor: "pointer",
                fontSize: 14,
                opacity: saving === cfg.key ? 0.7 : 1,
              }}
            >
              {saving === cfg.key ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        ))}
      </div>
    );
  };

  // === Под-вкладка «Дизайн»: брендинг (иконка приложения и логотип компании) ===
  const renderDesign = () => (
    <div>
      {/* Системный часовой пояс организации: действует у всех без личного пояса в профиле */}
      <div style={{ marginBottom: 20, padding: "10px 16px", borderRadius: 10, border: "1px solid var(--border-color)", background: "var(--bg-card)" }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Часовой пояс организации</div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 10 }}>
          Системный пояс для отображения дат и времени у всех пользователей, у которых в профиле не выбран личный пояс
        </div>
        <select
          value={branding.timezone || "UTC"}
          onChange={(e) => saveTimezone(e.target.value)}
          style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border-color)", background: "var(--bg-card)", fontSize: 14 }}
        >
          {TIMEZONES.map((tz) => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
        </select>
      </div>

      {/* Подсказка: настройки дизайна изолированы для каждой организации (tenant'а) */}
      <div
        style={{
          marginBottom: 20,
          padding: "10px 16px",
          borderRadius: 10,
          border: "1px solid var(--border-color)",
          background: "var(--bg-card)",
          fontSize: 13,
          color: "var(--text-muted)",
        }}
      >
        Вы редактируете дизайн:{" "}
        <strong style={{ color: "var(--text-primary)" }}>
          {designTenant ? (designTenant.isMain ? "WeCRM (главный домен)" : designTenant.name) : window.location.hostname}
        </strong>{" "}
        · {window.location.hostname}. Настройки применяются только к этой организации.
      </div>

      {/* Иконка приложения: PWA, favicon, уведомления */}
      <div
        style={{
          marginBottom: 20,
          padding: 20,
          borderRadius: 12,
          border: "1px solid var(--border-color)",
          background: "var(--bg-card)",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Иконка приложения</div>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
          Используется для PWA-приложения, favicon и push-уведомлений (кнопка по центру мобильной версии)
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginBottom: 16,
            padding: 12,
            borderRadius: 10,
            border: "1px solid var(--border-color)",
            background: "var(--bg-color)",
          }}
        >
          <img
            src={branding.iconUrl || "/icon-192x192.png"}
            alt="Текущая иконка"
            style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 8 }}
          />
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Текущая иконка</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setIconFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-muted)" }}
          />
          <button
            onClick={() => iconFile && uploadBranding("icon", iconFile)}
            disabled={!iconFile || uploading === "icon"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: iconFile && uploading !== "icon" ? "pointer" : "default",
              fontSize: 14,
              opacity: !iconFile || uploading === "icon" ? 0.7 : 1,
            }}
          >
            {uploading === "icon" ? "Загрузка..." : "Загрузить"}
          </button>
        </div>
      </div>

      {/* Логотип компании: страница авторизации и интерфейс */}
      <div
        style={{
          marginBottom: 20,
          padding: 20,
          borderRadius: 12,
          border: "1px solid var(--border-color)",
          background: "var(--bg-card)",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Логотип компании</div>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
          Используется на странице авторизации и во всех местах интерфейса, где выводится логотип
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginBottom: 16,
            padding: 12,
            borderRadius: 10,
            border: "1px solid var(--border-color)",
            background: "var(--bg-color)",
          }}
        >
          <img
            src={branding.logoUrl || "/welans-logo.png"}
            alt="Текущий логотип"
            style={{ height: 48, maxWidth: 180, objectFit: "contain", borderRadius: 8 }}
          />
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Текущий логотип</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-muted)" }}
          />
          <button
            onClick={() => logoFile && uploadBranding("logo", logoFile)}
            disabled={!logoFile || uploading === "logo"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: logoFile && uploading !== "logo" ? "pointer" : "default",
              fontSize: 14,
              opacity: !logoFile || uploading === "logo" ? 0.7 : 1,
            }}
          >
            {uploading === "logo" ? "Загрузка..." : "Загрузить"}
          </button>
        </div>
      </div>

      {/* Логотип для тёмной темы */}
      <div
        style={{
          marginBottom: 20,
          padding: 20,
          borderRadius: 12,
          border: "1px solid var(--border-color)",
          background: "var(--bg-card)",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Логотип для тёмной темы</div>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
          Используется вместо основного логотипа при включённой тёмной теме. Если не загружен — в тёмной теме показывается основной логотип
        </p>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginBottom: 16,
            padding: 12,
            borderRadius: 10,
            border: "1px solid var(--border-color)",
            background: "#1e1e2e",
          }}
        >
          <img
            src={branding.darkLogoUrl || branding.logoUrl || "/welans-logo.png"}
            alt="Логотип тёмной темы"
            style={{ height: 48, maxWidth: 180, objectFit: "contain", borderRadius: 8 }}
          />
          <span style={{ fontSize: 13, color: "#a0a0b0" }}>
            {branding.darkLogoUrl ? "Текущий логотип тёмной темы" : "Не задан — используется основной логотип"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setDarkLogoFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-muted)" }}
          />
          <button
            onClick={() => darkLogoFile && uploadBranding("dark-logo", darkLogoFile)}
            disabled={!darkLogoFile || uploading === "dark-logo"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: darkLogoFile && uploading !== "dark-logo" ? "pointer" : "default",
              fontSize: 14,
              opacity: !darkLogoFile || uploading === "dark-logo" ? 0.7 : 1,
            }}
          >
            {uploading === "dark-logo" ? "Загрузка..." : "Загрузить"}
          </button>
        </div>
      </div>

      {/* Цвет акцента проекта */}
      <div
        style={{
          marginBottom: 20,
          padding: 20,
          borderRadius: 12,
          border: "1px solid var(--border-color)",
          background: "var(--bg-card)",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Цвет акцента</div>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
          Основной акцентный цвет проекта: ссылки, активные элементы и выделения в интерфейсе. По умолчанию — синий (#007AFF в светлой теме, #5A9FD4 в тёмной)
        </p>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <input
            type="color"
            value={/^#[0-9a-fA-F]{6}$/.test(accentInput) ? accentInput : "#007AFF"}
            onChange={(e) => setAccentInput(e.target.value)}
            style={{
              width: 44,
              height: 38,
              padding: 2,
              borderRadius: 10,
              border: "1px solid var(--border-color)",
              background: "var(--bg-color)",
              cursor: "pointer",
            }}
          />
          <input
            type="text"
            value={accentInput}
            onChange={(e) => setAccentInput(e.target.value)}
            placeholder="#007AFF"
            style={{
              width: 120,
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid var(--border-color)",
              background: "var(--bg-color)",
              color: "var(--text-color)",
              fontSize: 14,
              outline: "none",
              boxSizing: "border-box",
            }}
          />
          <button
            onClick={() => saveAccentColor(accentInput.trim() || null)}
            disabled={accentSaving}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: accentSaving ? "default" : "pointer",
              fontSize: 14,
              opacity: accentSaving ? 0.7 : 1,
            }}
          >
            {accentSaving ? "Сохранение..." : "Сохранить"}
          </button>
          {branding.accentColor && (
            <button
              onClick={() => saveAccentColor(null)}
              disabled={accentSaving}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                background: "transparent",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-color)",
                cursor: accentSaving ? "default" : "pointer",
                fontSize: 14,
              }}
            >
              По умолчанию
            </button>
          )}
        </div>
      </div>

      {/* Обложка новости по умолчанию */}
      <div style={{ marginBottom: 20, padding: 20, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-card)" }}>
        <h4 style={{ margin: "0 0 8px 0", fontSize: 15 }}>Обложка новости по умолчанию</h4>
        <p style={{ margin: "0 0 14px 0", fontSize: 13, color: "var(--text-muted)" }}>
          Используется для новостей без своей картинки: в списке новостей, на странице новости и в слайдере на дашборде
        </p>
        <div
          style={{
            width: 160,
            height: 90,
            borderRadius: 8,
            marginBottom: 14,
            background: branding.newsCoverUrl ? `url(${branding.newsCoverUrl}) center/cover no-repeat` : "linear-gradient(135deg, #667eea, #764ba2)",
            border: "1px solid var(--border-color)",
          }}
        />
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setNewsCoverFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-secondary)" }}
          />
          <button
            onClick={() => newsCoverFile && uploadBranding("news-cover", newsCoverFile)}
            disabled={!newsCoverFile || uploading === "news-cover"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: !newsCoverFile || uploading === "news-cover" ? "default" : "pointer",
              fontSize: 14,
              opacity: !newsCoverFile || uploading === "news-cover" ? 0.7 : 1,
            }}
          >
            {uploading === "news-cover" ? "Загрузка..." : "Загрузить"}
          </button>
          {branding.newsCoverUrl && (
            <button
              onClick={resetNewsCover}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                background: "transparent",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-color)",
                cursor: "pointer",
                fontSize: 14,
              }}
            >
              Сбросить
            </button>
          )}
        </div>
      </div>

      {/* Изображение товара по умолчанию */}
      <div style={{ marginBottom: 20, padding: 20, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-card)" }}>
        <h4 style={{ margin: "0 0 8px 0", fontSize: 15 }}>Изображение товара по умолчанию</h4>
        <p style={{ margin: "0 0 14px 0", fontSize: 13, color: "var(--text-muted)" }}>
          Показывается у товаров без фото: в номенклатуре и на витрине магазина
        </p>
        <div
          style={{
            width: 90,
            height: 90,
            borderRadius: 8,
            marginBottom: 14,
            background: branding.productDefaultImageUrl ? `url(${branding.productDefaultImageUrl}) center/contain no-repeat` : "var(--bg-hover)",
            border: "1px solid var(--border-color)",
          }}
        />
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setProductDefaultImageFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-secondary)" }}
          />
          <button
            onClick={() => productDefaultImageFile && uploadBranding("product-default-image", productDefaultImageFile)}
            disabled={!productDefaultImageFile || uploading === "product-default-image"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: !productDefaultImageFile || uploading === "product-default-image" ? "default" : "pointer",
              fontSize: 14,
              opacity: !productDefaultImageFile || uploading === "product-default-image" ? 0.7 : 1,
            }}
          >
            {uploading === "product-default-image" ? "Загрузка..." : "Загрузить"}
          </button>
          {branding.productDefaultImageUrl && (
            <button
              onClick={resetProductDefaultImage}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                background: "transparent",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-color)",
                cursor: "pointer",
                fontSize: 14,
              }}
            >
              Сбросить
            </button>
          )}
        </div>
      </div>

      {/* Стиль карточек товаров на витрине */}
      <div style={{ marginBottom: 20, padding: 20, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-card)" }}>
        <h4 style={{ margin: "0 0 8px 0", fontSize: 15 }}>Стиль карточек товаров</h4>
        <p style={{ margin: "0 0 14px 0", fontSize: 13, color: "var(--text-muted)" }}>
          Оформление карточек на витрине магазина
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {([
            { key: "gloss", label: "Глянец", hint: "перспектива, блик, акцентная тень" },
            { key: "flat", label: "Классика", hint: "рамка, лёгкий подъём при наведении" },
            { key: "neomorph", label: "Неоморфизм", hint: "мягкие двойные тени" },
          ] as const).map((cs) => {
            const selected = (branding.productCardStyle || "gloss") === cs.key;
            return (
              <button
                key={cs.key}
                onClick={() => saveProductCardStyle(cs.key)}
                disabled={cardStyleSaving}
                style={{
                  textAlign: "left",
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: selected ? "2px solid var(--accent-color)" : "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  color: "var(--text-primary)",
                  cursor: cardStyleSaving ? "default" : "pointer",
                  minWidth: 150,
                  opacity: cardStyleSaving ? 0.7 : 1,
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 500 }}>{cs.label}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{cs.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Заставка при запуске: видео на весь экран при открытии приложения */}
      <div style={{ marginBottom: 20, padding: 20, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-card)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6, flexWrap: "wrap" }}>
          <h4 style={{ margin: 0, fontSize: 15, flex: 1 }}>Заставка при запуске</h4>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-muted)", cursor: splashToggling ? "default" : "pointer" }}>
            <input
              type="checkbox"
              checked={branding.splashEnabled}
              onChange={toggleSplashEnabled}
              disabled={splashToggling}
              style={{ width: 16, height: 16, cursor: "inherit" }}
            />
            Показывать заставку
          </label>
        </div>
        <p style={{ margin: "0 0 14px 0", fontSize: 13, color: "var(--text-muted)" }}>
          Видео на весь экран при запуске приложения (только мобильные устройства, один раз за сессию). Если выключено — заставка не показывается
        </p>
        <div
          style={{
            maxWidth: 280,
            borderRadius: 8,
            marginBottom: 14,
            overflow: "hidden",
            border: "1px solid var(--border-color)",
            background: "#0a0a0f",
            opacity: branding.splashEnabled ? 1 : 0.5,
          }}
        >
          <video
            src={branding.splashUrl || "/splash.mp4"}
            controls
            muted
            playsInline
            style={{ display: "block", width: "100%", maxHeight: 180, objectFit: "contain" }}
          />
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="file"
            accept="video/*"
            onChange={(e) => setSplashVideoFile(e.target.files?.[0] || null)}
            style={{ fontSize: 13, color: "var(--text-secondary)" }}
          />
          <button
            onClick={() => splashVideoFile && uploadSplash(splashVideoFile)}
            disabled={!splashVideoFile || uploading === "splash"}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: !splashVideoFile || uploading === "splash" ? "default" : "pointer",
              fontSize: 14,
              opacity: !splashVideoFile || uploading === "splash" ? 0.7 : 1,
            }}
          >
            {uploading === "splash" ? "Загрузка..." : "Загрузить"}
          </button>
          {branding.splashUrl && (
            <button
              onClick={resetSplash}
              style={{
                padding: "8px 16px",
                borderRadius: 10,
                background: "transparent",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-color)",
                cursor: "pointer",
                fontSize: 14,
              }}
            >
              По умолчанию
            </button>
          )}
        </div>
      </div>
    </div>
  );

  // === Под-вкладка «Документы»: публичная оферта и политика конфиденциальности ===
  const saveLegal = async (slug: "offer" | "privacy" | "cookies") => {
    setLegalSaving(slug);
    try { await api.legal.save(slug, slug === "offer" ? legalOffer : slug === "privacy" ? legalPrivacy : legalCookies); alert("Сохранено"); }
    catch (e: any) { alert("Ошибка: " + e.message); }
    finally { setLegalSaving(null); }
  };
  const renderLegal = () => {
    if (legalLoading) return <div style={{ padding: 20, color: "var(--text-muted)" }}>Загрузка...</div>;
    const cardStyle = { padding: 18, borderRadius: 12, border: "1px solid var(--border-color)", background: "var(--bg-color)", marginBottom: 18 };
    const editorStyle = { background: "var(--bg-card)", marginBottom: 12 };
    const btnLegal: React.CSSProperties = {
      padding: "8px 16px",
      borderRadius: 10,
      background: "#007AFF",
      color: "#fff",
      border: "none",
      cursor: "pointer",
      fontSize: 14,
      opacity: legalSaving ? 0.7 : 1,
    };
    return (
      <div>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>
          Публичные документы для интернет-эквайринга открываются по адресам <a href="/offer" target="_blank" rel="noreferrer">/offer</a> и <a href="/privacy" target="_blank" rel="noreferrer">/privacy</a>. Перед отправкой в банк замените плейсхолдеры [наименование], [ИНН], [ОГРН], [email] и проверьте текст у юриста.
        </p>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>Договор публичной оферты</h3>
          <ReactQuill theme="snow" value={legalOffer} onChange={setLegalOffer} modules={quillModules} formats={quillFormats} style={editorStyle} />
          <button onClick={() => saveLegal("offer")} disabled={legalSaving === "offer"} style={btnLegal}>{legalSaving === "offer" ? "Сохранение..." : "Сохранить оферту"}</button>
        </div>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>Политика конфиденциальности</h3>
          <ReactQuill theme="snow" value={legalPrivacy} onChange={setLegalPrivacy} modules={quillModules} formats={quillFormats} style={editorStyle} />
          <button onClick={() => saveLegal("privacy")} disabled={legalSaving === "privacy"} style={btnLegal}>{legalSaving === "privacy" ? "Сохранение..." : "Сохранить политику"}</button>
        </div>
        <div style={cardStyle}>
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>Политика использования cookies</h3>
          <ReactQuill theme="snow" value={legalCookies} onChange={setLegalCookies} modules={quillModules} formats={quillFormats} style={editorStyle} />
          <button onClick={() => saveLegal("cookies")} disabled={legalSaving === "cookies"} style={btnLegal}>{legalSaving === "cookies" ? "Сохранение..." : "Сохранить cookies-политику"}</button>
        </div>
      </div>
    );
  };

  // === Под-вкладка «Обработчик»: авто-сообщения в обсуждение задач ===
  const renderHandler = () => {
    if (handlerLoading) return <div style={{ padding: 20, color: "var(--text-muted)" }}>Загрузка...</div>;

    return (
      <div>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>
          Автоматические сообщения в обсуждение задачи. Работает только для задач из каналов «MAX», «Telegram» и «ВК сообщество» с включённой опцией «Автоматические ответы» в настройках соответствующего плагина (раздел «Интеграции»)
        </p>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 13 }}>
          В тексте можно использовать переменные: <strong>[name]</strong> — имя контакта, который обратился; <strong>[task]</strong> — номер задачи. Условные блоки <strong>[if phone]…[/if]</strong>, <strong>[if !phone]…[/if]</strong>, <strong>[if email]…[/if]</strong>, <strong>[if !email]…[/if]</strong>, <strong>[if org]…[/if]</strong>, <strong>[if !org]…[/if]</strong> — блок вырезается из сообщения, если условие не выполнено (например, телефон уже известен — вопрос не задаём)
        </p>

        {/* Приветствие */}
        <div
          style={{
            marginBottom: 20,
            padding: 20,
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Приветствие</div>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
            Автоматически добавляется в обсуждение при создании новой задачи
          </p>
          <HandlerRuleSetEditor
            title="Условия отправки"
            value={handlerRules.greeting}
            onChange={(v) => setHandlerRules({ ...handlerRules, greeting: v })}
            contactTags={handlerContactTags}
            contactTypes={handlerContactTypes}
          />
          <ReactQuill
            theme="snow"
            value={handlerGreeting}
            onChange={setHandlerGreeting}
            modules={quillModules}
            formats={quillFormats}
            placeholder="Текст приветствия..."
          />
        </div>

        {/* Завершение задачи */}
        <div
          style={{
            marginBottom: 20,
            padding: 20,
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Завершение задачи</div>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
            Автоматически добавляется в обсуждение, когда статус задачи меняется на «Выполнена»
          </p>
          <HandlerRuleSetEditor
            title="Условия отправки"
            value={handlerRules.completion}
            onChange={(v) => setHandlerRules({ ...handlerRules, completion: v })}
            contactTags={handlerContactTags}
            contactTypes={handlerContactTypes}
          />
          <ReactQuill
            theme="snow"
            value={handlerCompletion}
            onChange={setHandlerCompletion}
            modules={quillModules}
            formats={quillFormats}
            placeholder="Текст сообщения о завершении..."
          />
        </div>

        {/* Пользователь, от имени которого публикуются сообщения */}
        <div
          style={{
            marginBottom: 20,
            padding: 20,
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Публикация от имени</div>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
            Автоматические сообщения будут добавлены в обсуждение от имени выбранного пользователя
          </p>
          <select
            value={handlerUserId || ""}
            onChange={(e) => setHandlerUserId(e.target.value || null)}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid var(--border-color)",
              background: "var(--bg-color)",
              color: "var(--text-color)",
              fontSize: 14,
              outline: "none",
              boxSizing: "border-box",
            }}
          >
            <option value="">— Не выбран (сообщения отключены) —</option>
            {handlerUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={saveHandler}
            disabled={handlerSaving}
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "#007AFF",
              color: "#fff",
              border: "none",
              cursor: "pointer",
              fontSize: 14,
              opacity: handlerSaving ? 0.7 : 1,
            }}
          >
            {handlerSaving ? "Сохранение..." : "Сохранить"}
          </button>
          <button
            onClick={() => {
              setHandlerGreeting(HANDLER_DEFAULT_GREETING);
              setHandlerCompletion(HANDLER_DEFAULT_COMPLETION);
            }}
            title="Подставить тексты-шаблоны в поля «Приветствие» и «Завершение задачи» (в базу запишется после «Сохранить»)"
            style={{
              padding: "8px 16px",
              borderRadius: 10,
              background: "transparent",
              color: "var(--text-secondary)",
              border: "1px solid var(--border-color)",
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            По умолчанию
          </button>
        </div>
      </div>
    );
  };

  // === Под-вкладка «Автоответчик»: триггеры и ответы в обсуждениях задач ===
  const renderAutoReply = () => {
    if (arLoading) return <div style={{ padding: 20, color: "var(--text-muted)" }}>Загрузка...</div>;

    const cardStyle: React.CSSProperties = {
      marginBottom: 20,
      padding: 20,
      borderRadius: 12,
      border: "1px solid var(--border-color)",
      background: "var(--bg-card)",
    };
    const inputStyle: React.CSSProperties = {
      width: "100%",
      padding: "10px 14px",
      borderRadius: 10,
      border: "1px solid var(--border-color)",
      background: "var(--bg-color)",
      color: "var(--text-color)",
      fontSize: 14,
      outline: "none",
      boxSizing: "border-box",
    };
    const btnPrimary: React.CSSProperties = {
      padding: "8px 16px",
      borderRadius: 10,
      background: "#007AFF",
      color: "#fff",
      border: "none",
      cursor: "pointer",
      fontSize: 14,
      opacity: arSaving ? 0.7 : 1,
    };
    const btnGhost: React.CSSProperties = {
      padding: "8px 16px",
      borderRadius: 10,
      background: "transparent",
      color: "var(--text-secondary)",
      border: "1px solid var(--border-color)",
      cursor: "pointer",
      fontSize: 14,
    };

    return (
      <div>
        <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 14 }}>
          Автоматические ответы в обсуждениях задач. Если слово-триггер совпадает с текстом комментария (без учёта регистра), в обсуждение задачи добавляется указанный ответ от имени выбранного пользователя
        </p>

        {/* Пользователь, от имени которого публикуются ответы */}
        <div style={cardStyle}>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Публикация от имени</div>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
            Ответы по триггерам будут добавлены в обсуждение от имени выбранного пользователя
          </p>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <select
              value={arUserId || ""}
              onChange={(e) => setArUserId(e.target.value || null)}
              style={{ ...inputStyle, width: "auto", minWidth: 280, flex: 1 }}
            >
              <option value="">— Не выбран (автоответы отключены) —</option>
              {arUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <button onClick={saveArUser} disabled={arSaving} style={btnPrimary}>
              {arSaving ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        </div>

        {/* Добавление триггера */}
        <div style={cardStyle}>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Добавить триггер</div>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--text-muted)" }}>
            Слово-триггер — часть текста комментария, при совпадении с которой отправляется ответ
          </p>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: "block", marginBottom: 6, fontSize: 13, color: "var(--text-muted)" }}>
              Слово-триггер
            </label>
            <input
              type="text"
              value={arNewWord}
              onChange={(e) => setArNewWord(e.target.value)}
              placeholder="например: срочно"
              style={inputStyle}
            />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ display: "block", marginBottom: 6, fontSize: 13, color: "var(--text-muted)" }}>
              Ответ
            </label>
            <ReactQuill
              theme="snow"
              value={arNewAnswer}
              onChange={setArNewAnswer}
              modules={quillModules}
              formats={quillFormats}
              placeholder="Текст ответа..."
            />
          </div>
          <button onClick={addArTrigger} disabled={arSaving} style={btnPrimary}>
            {arSaving ? "Сохранение..." : "Добавить"}
          </button>
        </div>

        {/* Список триггеров */}
        <div style={cardStyle}>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
            Триггеры ({arTriggers.length})
          </div>
          {arTriggers.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
              Триггеры не добавлены
            </p>
          ) : (
            arTriggers.map((t) => {
              const edit = arEditing[t.id];
              const isEditing = !!edit;
              return (
                <div
                  key={t.id}
                  style={{
                    marginBottom: 12,
                    padding: 16,
                    borderRadius: 10,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-color)",
                    opacity: t.isActive ? 1 : 0.6,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
                    {isEditing ? (
                      <input
                        type="text"
                        value={edit.word}
                        onChange={(e) => setArEditing((prev) => ({ ...prev, [t.id]: { ...edit, word: e.target.value } }))}
                        style={{ ...inputStyle, width: "auto", flex: 1, minWidth: 180 }}
                      />
                    ) : (
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{t.word}</span>
                    )}
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={t.isActive}
                        onChange={() => toggleArTrigger(t)}
                      />
                      Активен
                    </label>
                    <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                      {isEditing ? (
                        <>
                          <button onClick={() => saveArTrigger(t)} disabled={arSaving} style={btnPrimary}>
                            Сохранить
                          </button>
                          <button
                            onClick={() =>
                              setArEditing((prev) => {
                                const next = { ...prev };
                                delete next[t.id];
                                return next;
                              })
                            }
                            style={btnGhost}
                          >
                            Отмена
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => setArEditing((prev) => ({ ...prev, [t.id]: { word: t.word, answer: t.answer } }))}
                          style={btnGhost}
                        >
                          Изменить
                        </button>
                      )}
                      <button onClick={() => deleteArTrigger(t)} style={{ ...btnGhost, color: "#FF3B30" }}>
                        Удалить
                      </button>
                    </div>
                  </div>
                  {isEditing ? (
                    <ReactQuill
                      theme="snow"
                      value={edit.answer}
                      onChange={(val) => setArEditing((prev) => ({ ...prev, [t.id]: { ...edit, answer: val } }))}
                      modules={quillModules}
                      formats={quillFormats}
                      placeholder="Текст ответа..."
                    />
                  ) : (
                    <div
                      style={{ fontSize: 13, color: "var(--text-secondary)" }}
                      dangerouslySetInnerHTML={{ __html: safeHtml(t.answer) }}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  // Раздел «Меню»: вложенные вкладки «Авторизация» (футер входа) и «Шапка» (публичные страницы)
  const renderMenuSection = () => (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button style={subTabStyle(menuSection === "auth")} onClick={() => setMenuSection("auth")}>Авторизация</button>
        <button style={subTabStyle(menuSection === "header")} onClick={() => setMenuSection("header")}>Шапка</button>
      </div>
      {menuSection === "auth" ? <MenuLinksSettings /> : <HeaderMenuSettings />}
    </div>
  );

  return (
    <div>
      <h3 style={{ margin: "0 0 20px", fontSize: 18, fontWeight: 600 }}>Системные настройки</h3>

      <div style={{ display: "flex", gap: 8, marginBottom: 24, flexWrap: "wrap" }}>
        <button style={subTabStyle(subTab === "design")} onClick={() => setSubTab("design")}>
          Дизайн
        </button>
        <button style={subTabStyle(subTab === "themes")} onClick={() => setSubTab("themes")}>
          Темы
        </button>
        <button style={subTabStyle(subTab === "storage")} onClick={() => setSubTab("storage")}>
          Хранение
        </button>
        {catalogAllowed && (<button style={subTabStyle(subTab === "promo")} onClick={() => setSubTab("promo")}>
          Промо-блоки
        </button>)}
        {catalogAllowed && (<button style={subTabStyle(subTab === "ads")} onClick={() => setSubTab("ads")}>
          Рекламные блоки
        </button>)}
        <button style={subTabStyle(subTab === "slides")} onClick={() => setSubTab("slides")}>
          Слайдер авторизации
        </button>
        {callsAllowed && (<button style={subTabStyle(subTab === "calls")} onClick={() => setSubTab("calls")}>
          Звонки
        </button>)}
        <button style={subTabStyle(subTab === "handler")} onClick={() => setSubTab("handler")}>
          Обработчик
        </button>
        {tasksAllowedSS && (<button style={subTabStyle(subTab === "autoreply")} onClick={() => setSubTab("autoreply")}>
          Автоответчик
        </button>)}
        {catalogAllowed && (<button style={subTabStyle(subTab === "legal")} onClick={() => setSubTab("legal")}>
          Документы
        </button>)}
        <button style={subTabStyle(subTab === "requisites")} onClick={() => setSubTab("requisites")}>
          Реквизиты
        </button>
        <button style={subTabStyle(subTab === "seo")} onClick={() => setSubTab("seo")}>
          SEO
        </button>
        <button style={subTabStyle(subTab === "menu")} onClick={() => setSubTab("menu")}>
          Меню
        </button>
      </div>

      {subTab === "design" ? renderDesign() : subTab === "themes" ? renderThemes() : subTab === "storage" ? renderStorage() : subTab === "promo" ? <PromoBlocks /> : subTab === "ads" ? <AdBlocks /> : subTab === "slides" ? <LoginSlides /> : subTab === "calls" ? <CallHistory /> : subTab === "handler" ? renderHandler() : subTab === "autoreply" ? renderAutoReply() : subTab === "seo" ? <SeoSettings /> : subTab === "requisites" ? <RequisitesSettings /> : subTab === "menu" ? renderMenuSection() : renderLegal()}
    </div>
  );
}
