export interface Role { id: string; name: string; label: string; color: string; textColor: string; sortOrder: number; allowedPages: string[]; isAssignable: boolean; canAccessChat?: boolean; canAccessTelegramClient?: boolean; canAccessSupportChat?: boolean; canSeeAllSupportTickets?: boolean; showFinancesTab?: boolean;
  stockAccess?: boolean; canChangeTaskStatus?: boolean; allowedTaskStatuses?: string[]; notifyOnNewTask?: boolean; notifyOnNewDeal?: boolean; notifyOnNewComment?: boolean; notifyOnNewChat?: boolean; notifyOnNewCall?: boolean; notifyOnNewNews?: boolean; canCreateNews?: boolean; canEditNews?: boolean; canHandleSpam?: boolean; canAccessProjects?: boolean; showCalendarMetric?: boolean; isSystemHandler?: boolean; isEmployee?: boolean; isDefault?: boolean; canReadContactAccesses?: boolean; canEditContactAccesses?: boolean; canDeleteContactAccesses?: boolean; } export interface Status { id: string; entityType: 'task' | 'project' | 'deal' | 'reminder'; name: string; label: string; color: string; textColor: string; sortOrder: number; isDefault: boolean; isActive: boolean; autoChangeEnabled?: boolean; autoChangeMinutes?: number | null; autoChangeToStatusId?: string | null; autoChangeToStatus?: { id: string; name: string; label: string } | null; } export interface User { id: string; email: string; isExternalGuest?: boolean; chatEnterSendMobile?: boolean; chatEnterSendDesktop?: boolean; username?: string | null; avatar?: string | null; name: string; emails?: string[]; roleId?: string; role?: Role | string; hideCompletedTasks?: boolean; darkTheme?: boolean; pushEnabled?: boolean; notifyTask?: boolean; notifyComment?: boolean; notifyChat?: boolean; notifyCall?: boolean; notifyDeal?: boolean; notifyNews?: boolean; soundEnabled?: boolean; allowedPages?: string[]; mobileNav?: string[]; timezone?: string | null; showFinancesTab?: boolean; canChangeTaskStatus?: boolean; allowedTaskStatuses?: string[]; lastActiveAt?: string; impersonatorId?: string | null; impersonatorName?: string | null; canHandleSpam?: boolean; canAccessTelegramClient?: boolean; canAccessSupportChat?: boolean; canSeeAllSupportTickets?: boolean; showCalendarMetric?: boolean; calendarTimelinePos?: 'bottom' | 'right' | 'left'; calendarTimelineSize?: number; calendarTheme?: 'classic' | 'ocean' | 'amethyst'; isGuest?: boolean;
  canBeCurator?: boolean; defaultTaskAssignee?: boolean; defaultTaskCurator?: boolean; stockAccess?: boolean; crmCameras?: boolean; crmBilling?: boolean; crmAccounting?: boolean; crmVideoNotes?: boolean; crmCalls?: boolean; novofonExtension?: string | null; canReadContactAccesses?: boolean; canEditContactAccesses?: boolean; canDeleteContactAccesses?: boolean; phone?: string | null; linkedContact?: { id: string; name: string } | null; } export interface FileAttachment { id: string; filename: string; originalName: string; mimeType: string; size: number; path: string; entityType: string; entityId: string; authorId: string; author?: { id: string; name: string; avatar?: string }; createdAt: string; } export interface Task { id: string; title: string; description?: string; address?: string | null; status: string; priority: string; dueDate?: string; startDate?: string; createdAt: string; assigneeId?: string | null; assignee?: { id: string; name: string; avatar?: string } | null; assignees?: { user: { id: string; name: string; avatar?: string } }[]; assigneeIds?: string[]; curatorIds?: string[]; curators?: { id: string; name: string; avatar?: string }[]; creatorId?: string; creator?: { id: string; name: string; avatar?: string }; projectId?: string; project?: { id: string; name: string }; contactId?: string; contact?: { id: string; name: string; }; dealId?: string; deal?: { id: string; title: string; value: number }; parentId?: string | null; parent?: { id: string; title: string; status: string } | null; children?: Task[]; comments?: Comment[]; attachments?: FileAttachment[]; sourceEmail?: string; emailMessageId?: string; _count?: { comments: number; children: number }; history?: TaskHistory[]; ticketNumber?: number; isFavorite?: boolean; unreadCommentsCount?: number; lastCommentAt?: string | null; } export interface TaskHistory { id: string; taskId: string; field: string; oldValue?: string | null; newValue?: string | null; userId?: string | null; user?: { id: string; name: string; avatar?: string } | null; createdAt: string; } export interface Contact { id: string; name: string; email?: string; phone?: string; emails: string[]; phones: string[]; type: string; kind: 'contact' | 'organization'; tags: string[]; notes?: string; avatarUrl?: string; vkProfileUrl?: string; vkUserId?: string | number | null; maxUserId?: string; maxChatId?: string | null; telegramChatId?: string | null; telegramUserId?: string | null; description?: string; isSpam?: boolean; lastActivityTime?: string; inn?: string; kpp?: string; ogrn?: string; legalAddress?: string; account?: string; bik?: string; corrAccount?: string; bankName?: string;
  /** «updated» — из документа пришли новые реквизиты, ждут кнопку «Подтвердить реквизиты»; «actual» — актуальны */
  requisitesStatus?: string | null;
  position?: string; birthDate?: string | null;
  address?: string | null;
  telegramUsername?: string | null; organizationId?: string | null; clientKey?: string | null; organization?: { id: string; name: string; inn?: string; phone?: string } | null; employees?: { id: string; name: string; position?: string; phone?: string; email?: string }[]; projects?: { project: { id: string; name: string; status: string } }[]; createdAt: string; _count?: { deals: number; tasks: number; employees?: number; accesses?: number; devices?: number }; } export interface ContactAccess { id: string; contactId: string; direction: ContactAccessDirection; description?: string | null; comment?: string | null; url?: string | null; login?: string | null; password?: string | null; extra?: string; createdAt: string; updatedAt: string; } export type ContactAccessDirection = string; export interface Project { id: string; name: string; description?: string; status: string; startDate?: string; endDate?: string; progress: number; createdAt: string; parentId?: string | null; parent?: { id: string; name: string } | null; children?: Project[]; _count?: { tasks: number; deals: number }; isLocked?: boolean; contacts?: { contact: { id: string; name: string; kind: string; } }[]; users?: { id: string; userId: string; projectId: string; createdAt: string; user: { id: string; name: string; avatar?: string; role?: { label?: string } } }[]; } export interface Deal { id: string; title: string; value: number; currency: string; stage: string; probability: number; expectedClose?: string; createdAt: string; updatedAt: string; contactId?: string | null; contact?: { id: string; name: string; }; projectId?: string | null; project?: { id: string; name: string }; } export interface Comment { id: string; content: string; createdAt: string; authorId: string; author?: { id: string; name: string; avatar?: string }; taskId: string; attachments?: FileAttachment[]; isInternal?: boolean; pinnedAt?: string | null; editedAt?: string | null; } export interface Activity { id: string; action: string; entity: string; entityId: string; entityName?: string | null; details?: string; createdAt: string; userId?: string; user?: { id: string; name: string }; taskId?: string; task?: { id: string; title: string }; } export interface DashboardStats { totalTasks: number; totalContacts: number; totalDeals: number; totalProjects: number; tochkaBalances?: Array<{ id: string; name: string; balance: number }>; tasksByStatus: { open: number; in_progress: number; done: number; cancelled: number }; dealsByStage: { lead: number; negotiation: number; proposal: number; closed_won: number; closed_lost: number }; recentActivities: Activity[]; metrics: { activeTasks: number; myActiveTasks: number; totalDealValue: number; overdueTasks: number; users: number; onlineUsers: number; }; onlineUsersList: Array<{ id: string; name: string; avatar?: string | null }>; pipeline: Array<{ stage: string; _count: { id: number } }>; } export interface EmailSettings { id: string; imapHost: string; imapPort: number; imapUser: string; imapPass: string; checkIntervalMs: number; processedFolder?: string; defaultCreatorId?: string; isActive: boolean; secure: boolean; rejectUnauthorized: boolean; requireTLS: boolean; markAsRead: boolean; createdAt: string; updatedAt: string; hasPassword?: boolean; } export interface ChatMessage { id: string; content: string; createdAt: string; authorId: string; author?: { id: string; name: string; avatar?: string }; readBy?: Array<{ userId: string; user?: { name: string } }>; attachments?: FileAttachment[]; deletedAt?: string; editedAt?: string; mentions?: string[]; chatId?: string | null; reactions?: Array<{ emoji: string; users: string[] }>; recipients?: Array<{ userId: string; user?: { id: string; name: string; avatar?: string } }>; replyTo?: ChatMessage | null; replyToId?: string; poll?: ChatPoll | null; kind?: string | null; callType?: string | null; callStatus?: string | null; callDurationSec?: number | null; }

export interface ChatPoll { id: string; question: string; multiple: boolean; options: Array<{ id: string; text: string; votes: Array<{ userId: string }> }>; }

export interface ChatRead { userId: string; lastReadAt: string; }

export interface ChatSummary { id: string; type: 'global' | 'direct' | 'group' | 'support'; title: string | null; avatar?: string | null; createdAt: string; createdById?: string | null; members: Array<{ user: { id: string; name: string; avatar?: string; lastActiveAt?: string | null }; roleName?: string; lastReadAt?: string; mutedUntil?: string | null; clearedAt?: string | null }>; lastMessage?: ChatMessage | null; unreadCount: number; myMutedUntil?: string | null; pinnedMessage?: { id: string; content: string; createdAt: string; author?: { id: string; name: string } } | null; peerIsStaff?: boolean; } export interface PushSubscription { endpoint: string; p256dh: string; auth: string; } export interface YandexSettings { apiKey: string; } export interface DgisSettings { apiKey: string; isActive?: boolean; } export interface Notification { id: string; title: string; body: string; url?: string; readAt?: Date; createdAt: Date; } export interface TelephonySettings { id: string; isActive: boolean; apiKey: string; apiSecret?: string; virtualNumber?: string; webhookSecret?: string; autoCreateContact: boolean; autoCreateTask: boolean; autoCreateTaskOnIncoming: boolean; autoCreateTaskOnOutgoing: boolean; autoCreateTaskOnSms: boolean; autoAttachRecord: boolean; notifyAdminsOnSms: boolean; webRtcEnabled: boolean; defaultUserId?: string | null; defaultIovEmployeeId?: number | null; defaultIovEmployeeName?: string | null; hasSecret?: boolean; createdAt: string; updatedAt: string; } export interface Call { id: string; pbxCallId: string; callIdWithRec?: string; direction: 'incoming' | 'outgoing'; callerId: string; calledDid: string; internal?: string; employeeName?: string; duration: number; disposition: 'answered' | 'missed' | 'busy' | 'failed' | 'unknown' | 'in_progress'; statusCode?: string; isRecorded: boolean; recordUrl?: string; callStart: string; callEnd?: string; contactId?: string; contact?: { id: string; name: string; }; taskId?: string; task?: { id: string; title: string }; notes?: string; tags: string[]; createdAt: string; } export interface NovofonEmployee { id: number; name: string; email: string; phone_numbers: { number: string; status: string; sip_login?: string }[]; virtual_phone_number?: string; }

export interface ClientDeviceDisk { model: string; sizeGb: number; freeGb: number; serial?: string; }
export interface ClientDevicePnp { class: string; name: string; manufacturer: string; status: string; deviceId: string; }
export interface ClientDevice {
  id: string;
  contactId: string;
  contact?: { id: string; name: string };
  hostname: string;
  username?: string;
  workgroup?: string;
  osCaption?: string;
  osVersion?: string;
  osBuild?: string;
  osArch?: string;
  osInstallDate?: string | null;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  cpu?: string;
  cpuCores?: number;
  cpuThreads?: number;
  ramTotalMb?: number;
  disks?: ClientDeviceDisk[];
  pnpDevices?: ClientDevicePnp[];
  ipAddress?: string;
  macAddress?: string;
  gpu?: string;
  lastBootAt?: string | null;
  agentVersion?: string;
  typeKey?: string;
  comment?: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  createdAt: string;
  updatedAt?: string;
  isOnline?: boolean;
}
// News System Types
export interface Note {
  id: string;
  title: string;
  content: string;
  color: string;
  tags: string[];
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export interface NewsCategory { id: string; name: string; slug: string; color: string; sortOrder: number; subcategories?: NewsSubcategory[]; }
export interface NewsSubcategory { id: string; name: string; slug: string; categoryId: string; }
export interface NewsTag { id: string; name: string; slug: string; color: string; }
export interface NewsHistory { id: string; newsId: string; title: string; summary?: string; content: string; labels: string[]; categoryId?: string; subcategoryId?: string; tagIds: string[]; coverImage?: string; isPublished: boolean; pinnedToHome?: boolean; editorName: string; createdAt: string; }
export interface NewsComment { id: string; newsId: string; authorId?: string; authorName?: string; author?: { id: string; name: string; avatar?: string }; content: string; createdAt: string; updatedAt: string; }
export interface News { id: string; title: string; slug: string; summary?: string; content: string; coverImage?: string; sourceUrl?: string; externalId?: number; isPublished: boolean; pinnedToHome?: boolean; publishedAt?: string; views: number; vkPostId?: number | null; vkPublishedAt?: string | null; vkPublishError?: string | null; labels: string[]; authorId: string; author?: { id: string; name: string; avatar?: string }; categoryId?: string; category?: NewsCategory; subcategoryId?: string; subcategory?: NewsSubcategory; tags: NewsTag[]; history: NewsHistory[]; likes?: number; dislikes?: number; myReaction?: 'like' | 'dislike' | null; commentsCount?: number; createdAt: string; updatedAt: string; }

export interface TaskTransaction {
  id: string;
  taskId: string;
  type: 'income' | 'expense';
  amount: number;
  description?: string;
  date: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskFinances {
  budget: number;
  price: number;
  totalIncome: number;
  totalExpense: number;
  profit: number;
  deal?: { id: string; title: string; value: number } | null;
  transactions: TaskTransaction[];
}
export interface VkAuthSettings { id: string; appId: number | null; clientSecret?: string | null; redirectUri?: string | null; isActive: boolean; createdAt: string; updatedAt: string; }
export interface VkMarketSettings { id: string; groupId: number; marketToken?: string | null; marketAppId?: number | null; marketAppSecret?: string | null; isActive: boolean; createdAt: string; updatedAt: string; }
export interface VkCommunitySettings { id: string; groupId: number; accessToken: string; defaultCreatorId?: string | null; assigneeIds: string[]; autoCreateContact: boolean; autoReply: boolean; isActive: boolean; lastTs?: number | null; callbackSecret?: string | null; confirmationString?: string | null; createdAt: string; updatedAt: string; }

export interface SmsMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  contactId?: string | null;
  contact?: { id: string; name: string } | null;
  receivedAt: string;
  createdAt: string;
}
export interface ReminderRecipient {
  id: string;
  userId: string;
  user: { id: string; name: string };
}

export interface Reminder {
  id: string;
  title: string;
  content: string;
  userId?: string;
  user?: { id: string; name: string } | null;
  statusId?: string | null;
  status?: Status | null;
  remindAt: string;
  notifyBeforeMin: number;
  repeat: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
  repeatEndAt?: string | null;
  completedAt?: string | null;
  taskId?: string | null;
  sharedWith?: ReminderRecipient[];
  createdAt: string;
  updatedAt: string;
}

// Products (Товары)
export interface Warehouse {
  division?: 'sale' | 'production'; id: string; name: string; location?: string | null; address?: string | null; workSchedule?: string | null; phone?: string | null; isActive: boolean; sortOrder: number; createdAt: string; }
export interface PriceType {
  division?: 'sale' | 'production'; id: string; name: string; label: string; color: string; sortOrder: number; isActive: boolean; createdAt: string;   forVitrine?: boolean;
  forVk?: boolean;
  forOzon?: boolean;
  forWb?: boolean;
  forAvito?: boolean;
  forWordpress?: boolean;
  kind?: string;
  basePriceTypeId?: string | null;
  markupPercent?: number | null;
  roundEnabled?: boolean;
  roundTo?: number | null;
  isRetail?: boolean;
  forCashless?: boolean;
}
export interface StockBalance { id: string; productId: string; warehouseId: string; quantity: number; reserved: number; updatedAt: string; }
export interface ProductPrice { id: string; productId: string; priceTypeId: string; price: number; currency: string; updatedAt: string; priceFrom?: boolean; }

// Промо-блок витрины (раздел «Каталог»): картинка + заголовок + кнопка-ссылка на категорию
export interface PromoBlock { id: string; title: string; subtitle?: string | null; imageUrl?: string | null; buttonText: string; buttonStyle: 'green' | 'blue'; categoryId?: string | null; format: 'big' | 'wide' | 'square'; sortOrder: number; isActive: boolean; createdAt: string; updatedAt: string; }
export interface LoginBrandText { title?: string | null; accent?: string | null; subtitle?: string | null; }
// Рекламный блок на публичной странице новостей: колонка слева/справа от ленты, маленький/большой
export interface AdBlock { id: string; title: string; imageUrl?: string | null; images?: string | null; intervalSec?: number; isSticky?: boolean; type?: 'banner' | 'script'; script?: string | null; headScript?: string | null; linkUrl?: string | null; position: 'left' | 'right'; size: 'small' | 'medium' | 'big'; sortOrder: number; isActive: boolean; createdAt: string; updatedAt: string; }
export interface LoginSlide { id: string; title: string; description?: string | null; imageUrl?: string | null; sortOrder: number; isActive: boolean; createdAt: string; updatedAt: string; }
export interface StockMovement { id: string; productId: string; warehouseId: string; type: 'income' | 'outcome' | 'adjust'; quantity: number; price?: number | null; comment?: string | null; date: string; userId?: string | null; createdAt: string; product?: { name: string; sku?: string | null; unit: string }; warehouse?: { name: string }; user?: { name: string } | null; }
// Элемент виджета «Самые продаваемые»: расход склада + заказы OZON
export interface TopSellerItem { key: string; name: string; unit: string; qty: number; ops: number; sources: string[]; }
// Элемент виджета «Самые активные»: частота изменения остатка
export interface MostActiveItem { key: string; name: string; unit: string; ops: number; volume: number; }
// Страница журнала складских движений (пагинация «Показать ещё»)
export interface StockMovementsPage { items: StockMovement[]; total: number; }

// Операция сборки/разборки (контур «Производство»)
export interface AssemblyOperation {
  id: string;
  kind: 'assemble' | 'disassemble';
  productId: string;
  productName: string;
  quantity: number;
  warehouseId: string;
  warehouseName: string;
  warehouseToId?: string;
  warehouseToName?: string;
  cost: number;
  unit: string;
  components: { name: string; unit: string; qty: number; price: number }[];
  // Способ расчёта цены получаемых позиций у разборки (quantity | area) + доп. расходы
  pricingMode?: string;
  expenses?: { name: string; amount: number }[];
  createdAt: string;
}

// Группа аналогов: карточки с единым складским остатком
export interface AnalogGroupInfo {
  groupId: string | null;
  stockProductId: string | null;
  sharedQty: number;
  members: { id: string; name: string; sku?: string | null; article?: string | null; brand?: string | null }[];
}

// Строка инвентаризации за период (контур: реализация / производство)
export interface InventoryItem {
  productId: string;
  name: string;
  unit: string;
  division: 'sale' | 'production';
  incomeQty: number;
  outcomeQty: number;
  remainderQty: number;
  purchasePrice: number;
  sum: number;
  currentQty: number;
}

export interface PriceHistory { id: string; productId: string; priceTypeId: string; oldPrice: number; newPrice: number; createdAt: string; source?: string | null; priceType?: { label: string }; user?: { name: string } | null; }
export interface ProductImage { id: string; productId: string; attachmentId: string; url: string; sortOrder: number; createdAt: string; }
export interface Product { id: string; sku?: string | null; article?: string | null; name: string; division?: 'sale' | 'production'; ownProduction?: boolean; analogGroupId?: string | null; sharedStock?: boolean; analogCount?: number; kind: 'product' | 'service' | 'crm_subscription'; crmAllowedPages?: string[] | null; crmRenewMonths?: number | null; crmCameras?: boolean; crmSubscriptions?: boolean; crmAccounting?: boolean; crmVideoNotes?: boolean; description?: string | null; category?: string | null; subcategory?: string | null; categoryId?: string | null; unit: string; barcode?: string | null; weight?: number | null; width?: number | null; height?: number | null; depth?: number | null; brand?: string | null; tnved?: string | null; syncToVk: boolean; vkItemId?: number | null; syncToOzon: boolean; ozonProductId?: string | null; ozonSyncedAt?: string | null; syncToWb: boolean; wbProductId?: string | null; wbSyncedAt?: string | null; isActive: boolean; onVitrine: boolean; isSubscription: boolean; tags?: string[]; createdAt: string; updatedAt: string; stocks?: StockBalance[]; prices?: ProductPrice[]; images?: ProductImage[]; }

// Категория товара: группа/вид номенклатуры из 1С (дерево, как в «Виды и свойства»)
export interface ProductCategory {
  division?: 'sale' | 'production'; id: string; onecId?: string | null; name: string; isGroup: boolean; parentId?: string | null; ozonTypeId?: number | null; isCrmTariff?: boolean; }

// «Автоответчик»: триггеры и ответы в обсуждениях задач
export interface AutoReplyTrigger {
  id: string;
  settingsId?: string;
  word: string;
  answer: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}
export type EmailParseMode = 'regex' | 'toEol' | 'toWord';
export interface EmailParseRule {
  pattern: string;
  pattern2?: string | null;
  mode?: EmailParseMode;
  field: 'title' | 'description' | 'address' | 'priority' | 'status' | 'discussion';
  group?: number;
  prefix?: string | null; // «свой текст», выводится перед найденным значением в обсуждении
}
export interface EmailFilter {
  id: string; name: string; isActive: boolean; sortOrder: number;
  fromContains?: string | null; toContains?: string | null;
  subjectContains?: string | null; bodyContains?: string | null;
  hasAttachments?: boolean | null;
  createTask: boolean; projectId?: string | null;
  project?: { id: string; name: string } | null;
  assigneeIds: string[]; priority?: string | null; status?: string | null;
  markRead?: boolean | null; moveToFolder?: string | null;
  parseRules?: EmailParseRule[] | null;
  isSpam?: boolean;
  stopProcessing: boolean; createdAt: string; updatedAt: string;
}
export interface EmailFilterLog {
  id: string; filterId?: string | null;
  filter?: { name: string } | null;
  emailFrom?: string | null; emailTo?: string | null; subject?: string | null;
  action: string; taskId?: string | null; createdAt: string;
}
export interface WebCall {
  id: string;
  callerId: string;
  calleeId: string;
  type: 'audio' | 'video';
  status: 'ringing' | 'ongoing' | 'ended' | 'rejected' | 'missed' | 'cancelled' | 'busy';
  answeredAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
  duration?: number;
  caller?: { id: string; name: string; avatar?: string | null };
  callee?: { id: string; name: string; avatar?: string | null };
}
export interface DashboardMetricSetting { metricKey: string; sortOrder: number; visible: boolean; }

// Видеоконференция группового чата (mesh WebRTC)
export type ConferenceParticipantStatus = 'invited' | 'joined' | 'declined' | 'left' | 'missed';
export interface ConferenceParticipant {
  userId: string;
  status: ConferenceParticipantStatus;
  joinedAt?: string | null;
  leftAt?: string | null;
  user?: { id: string; name: string; avatar?: string | null };
}
export interface CallConference {
  id: string;
  chatId: string;
  type: 'audio' | 'video';
  status: 'ringing' | 'ongoing' | 'ended' | 'cancelled' | 'missed';
  createdAt: string;
  startedAt?: string | null;
  endedAt?: string | null;
  host?: { id: string; name: string; avatar?: string | null } | null;
  chatName?: string | null;
  participants: ConferenceParticipant[];
}

// === Модуль «Бухгалтерия по почте» ===
export type FinanceDocType = 'receipt' | 'invoice' | 'act' | 'upd' | 'bank_notice' | 'other';
export type FinanceDocDirection = 'incoming' | 'outgoing';
export type FinanceDocStatus = 'new' | 'confirmed' | 'archived';
export type FinanceMatchStatus = 'unmatched' | 'auto' | 'manual' | 'ignored';

export interface BankPayment {
  id: string;
  accountId: string;
  paymentId?: string | null;
  date: string;
  amount: number;
  direction: 'credit' | 'debit';
  counterpartyName?: string | null;
  counterpartyInn?: string | null;
  purpose?: string | null;
  raw?: any;
  matchedDocumentId?: string | null;
  matchedDocument?: { id: string; number?: string | null; amount: number } | null;
  createdAt: string;
}

export interface FinanceDocument {
  id: string;
  type: FinanceDocType | string;
  direction: FinanceDocDirection | string;
  number?: string | null;
  date: string;
  amount: number;
  vat?: number | null;
  currency: string;
  counterpartyName?: string | null;
  counterpartyInn?: string | null;
  contactId?: string | null;
  contact?: { id: string; name: string } | null;
  taskId?: string | null;
  task?: { id: string; title: string; ticketNumber?: number } | null;
  dealId?: string | null;
  deal?: { id: string; title: string } | null;
  status: FinanceDocStatus | string;
  source: 'email' | 'manual' | string;
  emailMessageId?: string | null;
  emailFrom?: string | null;
  emailSubject?: string | null;
  notes?: string | null;
  matchStatus: FinanceMatchStatus | string;
  matchedPaymentId?: string | null;
  matchedPayment?: BankPayment | null;
  fiscalFn?: string | null;
  fiscalFd?: string | null;
  fiscalFp?: string | null;
  attachments?: FileAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountingRule {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  fromContains?: string | null;
  subjectContains?: string | null;
  bodyContains?: string | null;
  hasAttachments?: boolean | null;
  docType: string;
  direction: string;
  contactId?: string | null;
  contact?: { id: string; name: string } | null;
  stopProcessing: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountingEmailSettings {
  id: string;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  imapPass: string;
  checkIntervalMs: number;
  processedFolder?: string | null;
  isActive: boolean;
  secure: boolean;
  rejectUnauthorized: boolean;
  requireTLS: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountingAnalytics {
  totals: {
    incoming: number;
    outgoing: number;
    byType: { type: string; direction: string; sum: number; count: number }[];
    byMonth: { month: string; incoming: number; outgoing: number }[];
    byCounterparty: { name: string; sum: number; count: number }[];
    unmatchedCount: number;
    unmatchedSum: number;
  };
  // Финансы задач (транзакции TaskTransaction) за тот же период; может отсутствовать в старых ответах API
  taskFinances?: {
    totalIncome: number;
    totalExpense: number;
    profit: number;
    count: number;
    byMonth: { month: string; income: number; expense: number }[];
    topTasks: { taskId: string; title: string; ticketNumber: number; income: number; expense: number; profit: number }[];
  };
}

export interface ReconciliationDocument extends FinanceDocument {
  suggestions?: BankPayment[];
}

export interface ReconciliationResponse {
  unmatchedDocuments: ReconciliationDocument[];
  unmatchedPayments: BankPayment[];
}

// Подписочная заявка на услугу (кнопка «Подписаться» на витрине)
export interface ProductSubscription {
  id: string;
  number: number;
  productId: string;
  product?: { id: string; name: string; unit: string };
  contactId?: string | null;
  contact?: { id: string; name: string } | null;
  userId?: string | null;
  user?: { id: string; name: string } | null;
  price: number;
  period: 'month' | 'quarter' | 'year' | string;
  status: 'new' | 'active' | 'paused' | 'cancelled' | string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserDeletePreviewLink {
  key: string;
  label: string;
  count: number;
}

export interface UserDeletePreviewCandidate {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  role?: { label: string } | null;
}

export interface UserDeletePreview {
  user: { id: string; name: string };
  reassign: UserDeletePreviewLink[];
  remove: UserDeletePreviewLink[];
  candidates: UserDeletePreviewCandidate[];
}

// Плагин «CDEK»: отправление (заказ на доставку)
export interface CdekShipment {
  id: string;
  uuid?: string | null;
  cdekNumber?: string | null;
  dealId?: string | null;
  contactId?: string | null;
  deal?: { id: string; name: string } | null;
  contact?: { id: string; name: string; phone?: string } | null;
  imNumber: string;
  tariffCode: number;
  deliveryMode: 'door' | 'warehouse';
  deliverySum?: number | null;
  currency: string;
  fromCity: string;
  toCity: string;
  toAddress: string;
  deliveryPointCode?: string | null;
  recipientName: string;
  recipientPhone: string;
  recipientEmail?: string;
  weightGrams: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  codAmount: number;
  declaredValue: number;
  itemName?: string;
  comment?: string;
  statusCode?: string | null;
  statusName?: string | null;
  statusAt?: string | null;
  requestState?: string | null;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

// Этикетки/ценники: блок макета шаблона (координаты в миллиметрах)
export type LabelBlockType = 'name' | 'article' | 'barcode' | 'price' | 'text' | 'logo' | 'image' | 'qrcode';
export interface LabelBlock {
  id: string;
  type: LabelBlockType;
  x: number; y: number; w: number; h: number;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  html?: string; // только для type: 'text' (WYSIWYG)
}
export type LabelOrientation = 'auto' | 'landscape' | 'portrait';

export interface LabelTemplate {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  /** Ориентация листа при печати: auto | landscape | portrait */
  orientation?: LabelOrientation;
  layout: LabelBlock[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}
// Позиция для печати этикетки (ответ /api/labels/print-data)
export interface LabelPrintItem {
  id: string;
  name: string;
  article?: string | null;
  barcode?: string | null;
  unit: string;
  sku?: string | null;
  price: number | null;
  priceTypeName?: string | null;
  imageUrl?: string | null;
  /** Публичная ссылка на карточку товара витрины (для QR-кода) */
  productUrl?: string | null;
}
