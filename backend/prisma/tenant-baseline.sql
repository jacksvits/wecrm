--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15
-- Dumped by pg_dump version 16.15

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: _NewsToNewsTag; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."_NewsToNewsTag" (
    "A" text NOT NULL,
    "B" text NOT NULL
);


--
-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


--
-- Name: access_direction_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_direction_fields (
    id text NOT NULL,
    direction_id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    type text DEFAULT 'text'::text NOT NULL,
    options text DEFAULT '[]'::text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    placeholder text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: accounting_email_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_email_settings (
    id text NOT NULL,
    imap_host text NOT NULL,
    imap_port integer DEFAULT 993 NOT NULL,
    imap_user text NOT NULL,
    imap_pass text NOT NULL,
    check_interval_ms integer DEFAULT 60000 NOT NULL,
    processed_folder text,
    is_active boolean DEFAULT true NOT NULL,
    secure boolean DEFAULT true NOT NULL,
    reject_unauthorized boolean DEFAULT false NOT NULL,
    require_tls boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: accounting_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_rules (
    id text NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    from_contains text,
    subject_contains text,
    body_contains text,
    has_attachments boolean,
    doc_type text DEFAULT 'other'::text NOT NULL,
    direction text DEFAULT 'incoming'::text NOT NULL,
    contact_id text,
    stop_processing boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: activities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.activities (
    id text NOT NULL,
    action text NOT NULL,
    entity text NOT NULL,
    "entityId" text NOT NULL,
    details text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "userId" text,
    "taskId" text
);


--
-- Name: ad_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ad_blocks (
    id text NOT NULL,
    title text NOT NULL,
    image_url text,
    link_url text,
    "position" text DEFAULT 'left'::text NOT NULL,
    size text DEFAULT 'small'::text NOT NULL,
    images text,
    interval_sec integer DEFAULT 4 NOT NULL,
    is_sticky boolean DEFAULT false NOT NULL,
    type text DEFAULT 'banner'::text NOT NULL,
    script text,
    head_script text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: assembly_expense_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assembly_expense_types (
    id text NOT NULL,
    name text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: assembly_operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assembly_operations (
    id text NOT NULL,
    kind text NOT NULL,
    product_id text NOT NULL,
    product_name text NOT NULL,
    quantity integer NOT NULL,
    warehouse_id text NOT NULL,
    warehouse_name text NOT NULL,
    warehouse_to_id text DEFAULT ''::text NOT NULL,
    warehouse_to_name text DEFAULT ''::text NOT NULL,
    cost double precision DEFAULT 0 NOT NULL,
    unit text DEFAULT 'шт.'::text NOT NULL,
    pricing_mode text DEFAULT 'quantity'::text NOT NULL,
    expenses jsonb DEFAULT '[]'::jsonb NOT NULL,
    components jsonb DEFAULT '[]'::jsonb NOT NULL,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: auth_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_events (
    id text NOT NULL,
    tenant_id text,
    tenant_slug text NOT NULL,
    tenant_name text NOT NULL,
    user_id text,
    login text NOT NULL,
    ip_address text NOT NULL,
    user_agent text NOT NULL,
    device text NOT NULL,
    client_type text NOT NULL,
    auth_method text NOT NULL,
    success boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: auto_reply_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auto_reply_settings (
    id text NOT NULL,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: auto_reply_triggers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auto_reply_triggers (
    id text NOT NULL,
    settings_id text NOT NULL,
    word text NOT NULL,
    answer text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: avito_messages_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.avito_messages_settings (
    id text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    default_assignee_id text,
    client_id text,
    client_secret text,
    user_access_token text,
    user_refresh_token text,
    user_token_expires_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: avito_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.avito_settings (
    id text NOT NULL,
    client_id text NOT NULL,
    client_secret text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    products_mode text DEFAULT 'to_avito'::text NOT NULL,
    prices_mode text DEFAULT 'to_avito'::text NOT NULL,
    stocks_mode text DEFAULT 'to_avito'::text NOT NULL,
    products_interval_minutes integer DEFAULT 60 NOT NULL,
    prices_interval_minutes integer DEFAULT 60 NOT NULL,
    stocks_interval_minutes integer DEFAULT 60 NOT NULL,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    feed_token text,
    feed_category text,
    feed_city text,
    feed_goods_type text,
    user_access_token text,
    user_refresh_token text,
    user_token_expires_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: bank_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_payments (
    id text NOT NULL,
    account_id text NOT NULL,
    payment_id text,
    date timestamp(3) without time zone NOT NULL,
    amount double precision NOT NULL,
    direction text DEFAULT 'debit'::text NOT NULL,
    counterparty_name text,
    counterparty_inn text,
    purpose text,
    raw jsonb,
    matched_document_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: beget_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.beget_settings (
    id integer DEFAULT 1 NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    is_partner boolean DEFAULT false NOT NULL,
    update_time text DEFAULT '10:00'::text NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: branding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.branding (
    id integer DEFAULT 1 NOT NULL,
    icon_path text,
    logo_path text,
    dark_logo_path text,
    accent_color text,
    news_cover_path text,
    product_default_image_path text,
    product_card_style text,
    splash_enabled boolean DEFAULT true NOT NULL,
    splash_path text,
    default_theme text,
    timezone text DEFAULT 'Europe/Moscow'::text NOT NULL,
    login_title text,
    login_accent text,
    login_subtitle text,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: call_conference_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.call_conference_participants (
    id text NOT NULL,
    conference_id text NOT NULL,
    user_id text NOT NULL,
    status text DEFAULT 'invited'::text NOT NULL,
    joined_at timestamp(3) without time zone,
    left_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: call_conferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.call_conferences (
    id text NOT NULL,
    chat_id text NOT NULL,
    host_id text NOT NULL,
    type text DEFAULT 'video'::text NOT NULL,
    status text DEFAULT 'ringing'::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    started_at timestamp(3) without time zone,
    ended_at timestamp(3) without time zone
);


--
-- Name: call_transcriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.call_transcriptions (
    id text NOT NULL,
    call_id text NOT NULL,
    text text NOT NULL,
    highlights jsonb,
    model text DEFAULT 'faster-whisper-small'::text NOT NULL,
    duration_ms integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: calls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calls (
    id text NOT NULL,
    pbx_call_id text NOT NULL,
    call_id_with_rec text,
    direction text NOT NULL,
    caller_id text NOT NULL,
    called_did text NOT NULL,
    internal text,
    employee_name text,
    duration integer DEFAULT 0 NOT NULL,
    disposition text DEFAULT 'unknown'::text NOT NULL,
    status_code text,
    is_recorded boolean DEFAULT false NOT NULL,
    record_url text,
    record_local_path text,
    record_downloaded_at timestamp(3) without time zone,
    call_start timestamp(3) without time zone NOT NULL,
    call_end timestamp(3) without time zone,
    contact_id text,
    task_id text,
    notes text,
    tags text[] DEFAULT ARRAY[]::text[],
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: camera_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.camera_settings (
    id text NOT NULL,
    label text DEFAULT 'Видеокамера'::text NOT NULL,
    ip text DEFAULT '192.168.8.10'::text NOT NULL,
    port integer DEFAULT 554 NOT NULL,
    channel text DEFAULT '102'::text NOT NULL,
    username text DEFAULT 'admin'::text NOT NULL,
    password text DEFAULT 'W22665588e'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: cdek_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cdek_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    environment text DEFAULT 'test'::text NOT NULL,
    account text DEFAULT ''::text NOT NULL,
    secure_password text DEFAULT ''::text NOT NULL,
    access_token text DEFAULT ''::text NOT NULL,
    token_expires_at timestamp(3) without time zone,
    webhook_token text DEFAULT ''::text NOT NULL,
    sender_city_code integer,
    sender_company text DEFAULT ''::text NOT NULL,
    sender_name text DEFAULT ''::text NOT NULL,
    sender_phone text DEFAULT ''::text NOT NULL,
    sender_address text DEFAULT ''::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: cdek_shipments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cdek_shipments (
    id text NOT NULL,
    uuid text,
    cdek_number text,
    deal_id text,
    contact_id text,
    im_number text NOT NULL,
    tariff_code integer NOT NULL,
    delivery_mode text DEFAULT 'door'::text NOT NULL,
    delivery_sum double precision,
    currency text DEFAULT 'RUB'::text NOT NULL,
    from_city text DEFAULT ''::text NOT NULL,
    to_city text NOT NULL,
    to_address text DEFAULT ''::text NOT NULL,
    delivery_point_code text,
    recipient_name text NOT NULL,
    recipient_phone text NOT NULL,
    recipient_email text DEFAULT ''::text NOT NULL,
    weight_grams integer NOT NULL,
    length_cm integer,
    width_cm integer,
    height_cm integer,
    cod_amount integer DEFAULT 0 NOT NULL,
    declared_value integer DEFAULT 0 NOT NULL,
    item_name text DEFAULT ''::text NOT NULL,
    comment text DEFAULT ''::text NOT NULL,
    status_code text,
    status_name text,
    status_at timestamp(3) without time zone,
    status_history text,
    request_state text,
    last_error text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: chat_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_members (
    id text NOT NULL,
    chat_id text NOT NULL,
    user_id text NOT NULL,
    last_read_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    muted_until timestamp(3) without time zone,
    cleared_at timestamp(3) without time zone,
    joined_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: chat_message_recipients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_message_recipients (
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    id text NOT NULL,
    message_id text NOT NULL,
    user_id text NOT NULL
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id text NOT NULL,
    content text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    deleted_at timestamp(3) without time zone,
    edited_at timestamp(3) without time zone,
    forwarded_from_name text,
    kind text,
    call_type text,
    call_status text,
    call_duration_sec integer DEFAULT 0,
    "authorId" text NOT NULL,
    chat_id text,
    mentions text[] DEFAULT ARRAY[]::text[],
    reply_to_id text
);


--
-- Name: chat_poll_options; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_poll_options (
    id text NOT NULL,
    poll_id text NOT NULL,
    text text NOT NULL
);


--
-- Name: chat_poll_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_poll_votes (
    id text NOT NULL,
    option_id text NOT NULL,
    user_id text NOT NULL
);


--
-- Name: chat_polls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_polls (
    id text NOT NULL,
    message_id text NOT NULL,
    question text NOT NULL,
    multiple boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: chat_reactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_reactions (
    id text NOT NULL,
    emoji text DEFAULT '👍'::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    message_id text NOT NULL,
    user_id text NOT NULL
);


--
-- Name: chats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chats (
    id text NOT NULL,
    type text DEFAULT 'direct'::text NOT NULL,
    title text,
    avatar text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_by_id text,
    pinned_message_id text
);


--
-- Name: client_devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_devices (
    id text NOT NULL,
    contact_id text NOT NULL,
    device_key text NOT NULL,
    token text NOT NULL,
    hostname text NOT NULL,
    username text DEFAULT ''::text NOT NULL,
    workgroup text DEFAULT ''::text NOT NULL,
    os_caption text DEFAULT ''::text NOT NULL,
    os_version text DEFAULT ''::text NOT NULL,
    os_build text DEFAULT ''::text NOT NULL,
    os_arch text DEFAULT ''::text NOT NULL,
    os_install_date timestamp(3) without time zone,
    manufacturer text DEFAULT ''::text NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    serial_number text DEFAULT ''::text NOT NULL,
    cpu text DEFAULT ''::text NOT NULL,
    cpu_cores integer DEFAULT 0 NOT NULL,
    cpu_threads integer DEFAULT 0 NOT NULL,
    ram_total_mb integer DEFAULT 0 NOT NULL,
    disks jsonb DEFAULT '[]'::jsonb NOT NULL,
    pnp_devices jsonb DEFAULT '[]'::jsonb NOT NULL,
    ip_address text DEFAULT ''::text NOT NULL,
    mac_address text DEFAULT ''::text NOT NULL,
    gpu text DEFAULT ''::text NOT NULL,
    last_boot_at timestamp(3) without time zone,
    agent_version text DEFAULT ''::text NOT NULL,
    type_key text DEFAULT ''::text NOT NULL,
    comment text DEFAULT ''::text NOT NULL,
    first_seen_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    last_seen_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comments (
    telegram_message_id text,
    id text NOT NULL,
    content text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "authorId" text NOT NULL,
    "taskId" text NOT NULL,
    vk_message_id integer,
    max_message_id text,
    avito_message_id text,
    is_internal boolean DEFAULT false NOT NULL,
    pinned_at timestamp(3) without time zone,
    edited_at timestamp(3) without time zone
);


--
-- Name: computer_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.computer_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: contact_access_directions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_access_directions (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#e3f2fd'::text NOT NULL,
    text_color text DEFAULT '#1565c0'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    show_tab boolean DEFAULT false NOT NULL,
    group_id text DEFAULT 'cdg_accesses'::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: contact_accesses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_accesses (
    id text NOT NULL,
    contact_id text NOT NULL,
    direction text NOT NULL,
    description text,
    comment text,
    url text,
    login text,
    password text,
    extra text DEFAULT '{}'::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: contact_custom_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_custom_fields (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    type text DEFAULT 'text'::text NOT NULL,
    options text DEFAULT '[]'::text NOT NULL,
    currency text DEFAULT '₽'::text NOT NULL,
    required boolean DEFAULT false NOT NULL,
    placeholder text DEFAULT ''::text NOT NULL,
    contact_types text[] DEFAULT ARRAY[]::text[],
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: contact_custom_values; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_custom_values (
    id text NOT NULL,
    contact_id text NOT NULL,
    field_id text NOT NULL,
    value text DEFAULT ''::text NOT NULL
);


--
-- Name: contact_data_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_data_groups (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    show_in_contact boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: contact_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_projects (
    id text NOT NULL,
    contact_id text NOT NULL,
    project_id text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: contact_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_types (
    id text NOT NULL,
    name text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#f0f0f0'::text NOT NULL,
    text_color text DEFAULT '#666'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    for_vitrine boolean DEFAULT false NOT NULL,
    for_vk boolean DEFAULT false NOT NULL,
    is_visible boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: contact_wallets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_wallets (
    id text NOT NULL,
    contact_id text NOT NULL,
    balance double precision DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contacts (
    telegram_chat_id text,
    telegram_user_id text,
    id text NOT NULL,
    name text NOT NULL,
    email text,
    phone text,
    emails text[] DEFAULT ARRAY[]::text[],
    phones text[] DEFAULT ARRAY[]::text[],
    type text DEFAULT 'client'::text NOT NULL,
    kind text DEFAULT 'contact'::text NOT NULL,
    tags text[] DEFAULT ARRAY[]::text[],
    notes text,
    vk_user_id bigint,
    vk_profile_url text,
    max_chat_id text,
    max_user_id text,
    onec_id text,
    avatar_url text,
    description text,
    is_spam boolean DEFAULT false NOT NULL,
    last_activity_time timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    inn text,
    kpp text,
    ogrn text,
    legal_address text,
    account text,
    bik text,
    "corrAccount" text,
    "bankName" text,
    requisites_status text,
    "position" text,
    birth_date timestamp(3) without time zone,
    address text,
    telegram_username text,
    organization_id text,
    client_key text,
    user_id text
);


--
-- Name: dashboard_metric_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dashboard_metric_settings (
    id text NOT NULL,
    user_id text NOT NULL,
    metric_key text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    visible boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: deals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deals (
    id text NOT NULL,
    title text NOT NULL,
    value integer DEFAULT 0 NOT NULL,
    currency text DEFAULT 'RUB'::text NOT NULL,
    stage text DEFAULT 'lead'::text NOT NULL,
    status_changed_at timestamp(3) without time zone,
    probability integer DEFAULT 10 NOT NULL,
    "expectedClose" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "contactId" text,
    "projectId" text
);


--
-- Name: device_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.device_types (
    id text NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#e3f2fd'::text NOT NULL,
    text_color text DEFAULT '#1565c0'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: dgis_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dgis_settings (
    id text NOT NULL,
    api_key text,
    is_active boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: diadoc_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diadoc_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    api_key text DEFAULT ''::text NOT NULL,
    box_id text DEFAULT ''::text NOT NULL,
    box_name text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    update_interval_minutes integer DEFAULT 15 NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: discount_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.discount_campaigns (
    id text NOT NULL,
    title text NOT NULL,
    kind text DEFAULT 'products'::text NOT NULL,
    value_type text DEFAULT 'percent'::text NOT NULL,
    value double precision DEFAULT 0 NOT NULL,
    promo_code text,
    product_ids text[] DEFAULT ARRAY[]::text[],
    category_id text,
    category_ids text[] DEFAULT ARRAY[]::text[],
    min_order_sum double precision,
    limit_uses integer,
    used_count integer DEFAULT 0 NOT NULL,
    cashback_percent double precision DEFAULT 0 NOT NULL,
    start_at timestamp(3) without time zone,
    end_at timestamp(3) without time zone,
    is_active boolean DEFAULT true NOT NULL,
    description text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: drom_baza_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.drom_baza_settings (
    id text NOT NULL,
    packet_id text DEFAULT ''::text NOT NULL,
    api_key text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    price_view text DEFAULT 'base'::text NOT NULL,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text DEFAULT ''::text NOT NULL
);


--
-- Name: email_filter_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_filter_logs (
    id text NOT NULL,
    filter_id text,
    email_from text,
    email_to text,
    subject text,
    action text NOT NULL,
    task_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: email_filters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_filters (
    id text NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    from_contains text,
    to_contains text,
    subject_contains text,
    body_contains text,
    has_attachments boolean,
    create_task boolean DEFAULT true NOT NULL,
    project_id text,
    assignee_ids text[] DEFAULT ARRAY[]::text[],
    priority text,
    status text,
    mark_read boolean,
    move_to_folder text,
    is_spam boolean DEFAULT false NOT NULL,
    parse_rules jsonb,
    stop_processing boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: email_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_settings (
    id text NOT NULL,
    "imapHost" text NOT NULL,
    "imapPort" integer DEFAULT 993 NOT NULL,
    "imapUser" text NOT NULL,
    "imapPass" text NOT NULL,
    "checkIntervalMs" integer DEFAULT 60000 NOT NULL,
    "processedFolder" text,
    "defaultCreatorId" text,
    "isActive" boolean DEFAULT true NOT NULL,
    secure boolean DEFAULT true NOT NULL,
    "rejectUnauthorized" boolean DEFAULT false NOT NULL,
    "requireTLS" boolean DEFAULT true NOT NULL,
    "markAsRead" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: file_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_attachments (
    id text NOT NULL,
    filename text NOT NULL,
    "originalName" text NOT NULL,
    "mimeType" text NOT NULL,
    size integer NOT NULL,
    path text NOT NULL,
    "entityType" text NOT NULL,
    "entityId" text NOT NULL,
    "authorId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: file_download_counts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_download_counts (
    id text NOT NULL,
    tab_key text NOT NULL,
    file_path text NOT NULL,
    count integer DEFAULT 0 NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: file_hide_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_hide_settings (
    id text NOT NULL,
    names text DEFAULT ''::text NOT NULL,
    theme text DEFAULT 'win7'::text NOT NULL,
    view_mode text DEFAULT 'icons'::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: file_share_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_share_links (
    id text NOT NULL,
    token text NOT NULL,
    name text NOT NULL,
    disk_path text NOT NULL,
    tab_key text NOT NULL,
    file_path text NOT NULL,
    is_folder boolean DEFAULT false NOT NULL,
    expires_at timestamp(3) without time zone,
    created_by_id text,
    created_by_name text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: file_tab_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_tab_settings (
    id text NOT NULL,
    tab_key text NOT NULL,
    label text DEFAULT ''::text NOT NULL,
    host text DEFAULT ''::text NOT NULL,
    nfs_export text DEFAULT ''::text NOT NULL,
    read_only boolean DEFAULT false NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    allowed_roles text[] DEFAULT ARRAY[]::text[],
    path text DEFAULT ''::text NOT NULL,
    url text DEFAULT ''::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: finance_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finance_documents (
    id text NOT NULL,
    type text DEFAULT 'other'::text NOT NULL,
    direction text DEFAULT 'incoming'::text NOT NULL,
    number text,
    date timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    amount double precision DEFAULT 0 NOT NULL,
    vat double precision,
    currency text DEFAULT 'RUB'::text NOT NULL,
    counterparty_name text,
    counterparty_inn text,
    contact_id text,
    task_id text,
    deal_id text,
    status text DEFAULT 'new'::text NOT NULL,
    source text DEFAULT 'email'::text NOT NULL,
    email_message_id text,
    email_from text,
    email_subject text,
    notes text,
    match_status text DEFAULT 'unmatched'::text NOT NULL,
    matched_payment_id text,
    fiscal_fn text,
    fiscal_fd text,
    fiscal_fp text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: handler_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.handler_settings (
    id text NOT NULL,
    greeting text DEFAULT ''::text NOT NULL,
    completion text DEFAULT ''::text NOT NULL,
    rules text DEFAULT ''::text NOT NULL,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: header_menu_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.header_menu_links (
    id integer NOT NULL,
    key text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    url text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: header_menu_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.header_menu_links_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: header_menu_links_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.header_menu_links_id_seq OWNED BY public.header_menu_links.id;


--
-- Name: help_articles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.help_articles (
    id text NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    section text NOT NULL,
    descr text DEFAULT ''::text NOT NULL,
    mascot text,
    blocks jsonb NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: hikvision_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hikvision_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    validate_code text DEFAULT ''::text NOT NULL,
    api_base_url text DEFAULT 'https://api.hik-connect.com'::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ip_access_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ip_access_rules (
    id text NOT NULL,
    ip_address text NOT NULL,
    list_type text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ip_security_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ip_security_settings (
    id integer DEFAULT 1 NOT NULL,
    failure_threshold integer DEFAULT 5 NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: label_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.label_templates (
    id text NOT NULL,
    name text NOT NULL,
    width_mm double precision DEFAULT 58 NOT NULL,
    height_mm double precision DEFAULT 40 NOT NULL,
    gap_mm double precision DEFAULT 2 NOT NULL,
    orientation text DEFAULT 'auto'::text NOT NULL,
    layout jsonb NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: legal_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legal_documents (
    id integer DEFAULT 1 NOT NULL,
    offer text DEFAULT ''::text NOT NULL,
    privacy text DEFAULT ''::text NOT NULL,
    cookies text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: login_slides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_slides (
    id text NOT NULL,
    title text NOT NULL,
    description text,
    image_url text,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: mail_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_accounts (
    id text NOT NULL,
    user_id text NOT NULL,
    label text DEFAULT ''::text NOT NULL,
    email text NOT NULL,
    imap_host text NOT NULL,
    imap_port integer DEFAULT 993 NOT NULL,
    imap_user text NOT NULL,
    imap_pass text NOT NULL,
    smtp_host text NOT NULL,
    smtp_port integer DEFAULT 465 NOT NULL,
    smtp_user text NOT NULL,
    smtp_pass text NOT NULL,
    secure boolean DEFAULT true NOT NULL,
    reject_unauthorized boolean DEFAULT false NOT NULL,
    signature text DEFAULT ''::text NOT NULL,
    sig_on_new boolean DEFAULT true NOT NULL,
    sig_on_reply boolean DEFAULT true NOT NULL,
    sig_on_forward boolean DEFAULT true NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: max_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.max_settings (
    id text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    api_token text NOT NULL,
    chat_id text,
    bot_username text,
    webhook_url text,
    auto_notify boolean DEFAULT true NOT NULL,
    notify_on text[] DEFAULT ARRAY['task'::text, 'comment'::text],
    default_creator_id text,
    assignee_ids text[] DEFAULT ARRAY[]::text[],
    auto_create_contact boolean DEFAULT true NOT NULL,
    auto_reply boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: max_user_chats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.max_user_chats (
    id text NOT NULL,
    chat_id text NOT NULL,
    user_id text,
    username text,
    first_name text,
    last_name text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: menu_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_links (
    id integer NOT NULL,
    key text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    url text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: menu_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.menu_links_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: menu_links_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.menu_links_id_seq OWNED BY public.menu_links.id;


--
-- Name: news; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news (
    id text NOT NULL,
    title text NOT NULL,
    slug text NOT NULL,
    summary text,
    content text NOT NULL,
    cover_image text,
    source_url text,
    external_id integer,
    is_published boolean DEFAULT false NOT NULL,
    pinned_to_home boolean DEFAULT false NOT NULL,
    published_at timestamp(3) without time zone,
    views integer DEFAULT 0 NOT NULL,
    vk_post_id integer,
    vk_published_at timestamp(3) without time zone,
    vk_publish_error text,
    labels text[] DEFAULT ARRAY[]::text[],
    "authorId" text NOT NULL,
    "categoryId" text,
    "subcategoryId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: news_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_categories (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    color text DEFAULT '#10b981'::text NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL
);


--
-- Name: news_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_comments (
    id text NOT NULL,
    news_id text NOT NULL,
    author_id text,
    author_name text DEFAULT ''::text NOT NULL,
    content text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: news_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_history (
    id text NOT NULL,
    news_id text NOT NULL,
    title text NOT NULL,
    summary text,
    content text NOT NULL,
    labels text[] DEFAULT ARRAY[]::text[],
    "categoryId" text,
    "subcategoryId" text,
    "tagIds" text[] DEFAULT ARRAY[]::text[],
    cover_image text,
    is_published boolean DEFAULT false NOT NULL,
    pinned_to_home boolean DEFAULT false NOT NULL,
    "editorId" text NOT NULL,
    "editorName" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: news_reactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_reactions (
    id text NOT NULL,
    news_id text NOT NULL,
    user_id text NOT NULL,
    type text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: news_subcategories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_subcategories (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    "categoryId" text NOT NULL
);


--
-- Name: news_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_tags (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    color text DEFAULT '#10b981'::text NOT NULL
);


--
-- Name: news_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.news_views (
    id text NOT NULL,
    news_id text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notes (
    id text NOT NULL,
    title text NOT NULL,
    content text NOT NULL,
    color text DEFAULT '#f0f0f0'::text NOT NULL,
    tags text[] DEFAULT ARRAY[]::text[],
    user_id text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id text NOT NULL,
    user_id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    entity_type text,
    entity_id text,
    url text,
    read_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: number_prefix_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.number_prefix_settings (
    id integer DEFAULT 1 NOT NULL,
    reserve_prefix text DEFAULT ''::text NOT NULL,
    sale_prefix text DEFAULT ''::text NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: onec_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.onec_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    service_url text DEFAULT ''::text NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    sync_interval_minutes integer DEFAULT 15 NOT NULL,
    last_sync_at timestamp(3) without time zone,
    last_sync_result jsonb,
    entity_sync jsonb,
    kind_folder text DEFAULT ''::text NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: organization_requisites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organization_requisites (
    id integer DEFAULT 1 NOT NULL,
    "fullName" text DEFAULT ''::text NOT NULL,
    inn text DEFAULT ''::text NOT NULL,
    kpp text DEFAULT ''::text NOT NULL,
    ogrn text DEFAULT ''::text NOT NULL,
    "bankName" text DEFAULT ''::text NOT NULL,
    bik text DEFAULT ''::text NOT NULL,
    account text DEFAULT ''::text NOT NULL,
    "corrAccount" text DEFAULT ''::text NOT NULL,
    "legalAddress" text DEFAULT ''::text NOT NULL,
    "actualAddress" text DEFAULT ''::text NOT NULL,
    "taxSystem" text DEFAULT 'osno'::text NOT NULL,
    "vatRate" text DEFAULT 'none'::text NOT NULL,
    "directorName" text DEFAULT ''::text NOT NULL,
    "directorPosition" text DEFAULT ''::text NOT NULL,
    phone text DEFAULT ''::text NOT NULL,
    "stampPath" text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: ozon_posting_stock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ozon_posting_stock (
    id text NOT NULL,
    posting_number text NOT NULL,
    action text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ozon_seller_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ozon_seller_settings (
    id integer DEFAULT 1 NOT NULL,
    client_id text DEFAULT ''::text NOT NULL,
    api_key text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    products_mode text DEFAULT 'to_ozon'::text NOT NULL,
    prices_mode text DEFAULT 'to_ozon'::text NOT NULL,
    stocks_mode text DEFAULT 'to_ozon'::text NOT NULL,
    products_interval_minutes integer DEFAULT 60 NOT NULL,
    prices_interval_minutes integer DEFAULT 60 NOT NULL,
    stocks_interval_minutes integer DEFAULT 60 NOT NULL,
    stock_warehouse_id text,
    default_type_id integer,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: price_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.price_history (
    id text NOT NULL,
    product_id text NOT NULL,
    price_type_id text NOT NULL,
    old_price double precision NOT NULL,
    new_price double precision NOT NULL,
    source text,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: price_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.price_types (
    id text NOT NULL,
    division text DEFAULT 'sale'::text NOT NULL,
    name text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#f0f0f0'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    is_retail boolean DEFAULT false NOT NULL,
    for_cashless boolean DEFAULT false NOT NULL,
    for_ozon boolean DEFAULT false NOT NULL,
    for_wb boolean DEFAULT false NOT NULL,
    for_drom boolean DEFAULT false NOT NULL,
    for_avito boolean DEFAULT false NOT NULL,
    for_wordpress boolean DEFAULT false NOT NULL,
    kind text DEFAULT 'fixed'::text NOT NULL,
    base_price_type_id text,
    markup_percent numeric(65,30),
    round_enabled boolean DEFAULT false NOT NULL,
    round_to numeric(65,30) DEFAULT 100 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: product_analog_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_analog_groups (
    id text NOT NULL,
    stock_product_id text NOT NULL
);


--
-- Name: product_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_categories (
    id text NOT NULL,
    onec_id text,
    name text NOT NULL,
    is_group boolean DEFAULT true NOT NULL,
    ozon_type_id integer,
    is_crm_tariff boolean DEFAULT false NOT NULL,
    division text DEFAULT 'sale'::text NOT NULL,
    parent_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: product_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_images (
    id text NOT NULL,
    product_id text NOT NULL,
    attachment_id text NOT NULL,
    url text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: product_name_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_name_templates (
    id text NOT NULL,
    name text NOT NULL,
    pattern text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: product_prices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_prices (
    id text NOT NULL,
    product_id text NOT NULL,
    price_type_id text NOT NULL,
    price double precision DEFAULT 0 NOT NULL,
    currency text DEFAULT 'RUB'::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: product_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_subscriptions (
    id text NOT NULL,
    number integer NOT NULL,
    product_id text NOT NULL,
    contact_id text,
    user_id text,
    price numeric(65,30) DEFAULT 0 NOT NULL,
    period text DEFAULT 'month'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    ends_at timestamp(3) without time zone,
    comment text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id text NOT NULL,
    sku text,
    article text,
    name text NOT NULL,
    kind text DEFAULT 'product'::text NOT NULL,
    description text,
    category text,
    subcategory text,
    unit text DEFAULT 'шт'::text NOT NULL,
    barcode text,
    weight double precision,
    width double precision,
    height double precision,
    depth double precision,
    brand text,
    tnved text,
    source text DEFAULT 'system'::text NOT NULL,
    division text DEFAULT 'sale'::text NOT NULL,
    own_production boolean DEFAULT false NOT NULL,
    analog_group_id text,
    variant_group_id text,
    sync_to_vk boolean DEFAULT false NOT NULL,
    vk_item_id integer,
    sync_to_ozon boolean DEFAULT false NOT NULL,
    ozon_product_id bigint,
    ozon_synced_at timestamp(3) without time zone,
    sync_to_wb boolean DEFAULT false NOT NULL,
    wb_product_id bigint,
    wb_synced_at timestamp(3) without time zone,
    sync_to_avito boolean DEFAULT false NOT NULL,
    sync_to_drom_baza boolean DEFAULT false NOT NULL,
    avito_item_id text,
    sync_to_yandex_market boolean DEFAULT false NOT NULL,
    yandex_market_offer_id text,
    yandex_market_synced_at timestamp(3) without time zone,
    onec_id text,
    onec_synced_at timestamp(3) without time zone,
    sync_to_wordpress boolean DEFAULT false NOT NULL,
    woo_product_id integer,
    woo_synced_at timestamp(3) without time zone,
    is_active boolean DEFAULT true NOT NULL,
    on_vitrine boolean DEFAULT false NOT NULL,
    is_subscription boolean DEFAULT false NOT NULL,
    tags text[] DEFAULT ARRAY[]::text[],
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    category_id text,
    crm_allowed_pages jsonb,
    pay_link text,
    pay_link_year text,
    crm_renew_months integer,
    crm_cameras boolean DEFAULT false NOT NULL,
    crm_subscriptions boolean DEFAULT false NOT NULL,
    crm_accounting boolean DEFAULT false NOT NULL,
    crm_video_notes boolean DEFAULT false NOT NULL,
    crm_calls boolean DEFAULT false NOT NULL,
    crm_integrations jsonb
);


--
-- Name: project_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_users (
    id text NOT NULL,
    user_id text NOT NULL,
    project_id text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id text NOT NULL,
    name text NOT NULL,
    description text,
    status text DEFAULT 'active'::text NOT NULL,
    status_changed_at timestamp(3) without time zone,
    "startDate" timestamp(3) without time zone,
    "endDate" timestamp(3) without time zone,
    progress integer DEFAULT 0 NOT NULL,
    is_locked boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    parent_id text
);


--
-- Name: promo_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promo_blocks (
    id text NOT NULL,
    title text NOT NULL,
    subtitle text,
    image_url text,
    button_text text DEFAULT 'Подробнее'::text NOT NULL,
    category_id text,
    format text DEFAULT 'square'::text NOT NULL,
    button_style text DEFAULT 'blue'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: pskovline_balances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pskovline_balances (
    id text NOT NULL,
    balance double precision,
    period text,
    status text DEFAULT 'ok'::text NOT NULL,
    error text,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: pskovline_plugin_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pskovline_plugin_accounts (
    id integer NOT NULL,
    label text DEFAULT ''::text NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: pskovline_plugin_accounts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.pskovline_plugin_accounts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pskovline_plugin_accounts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.pskovline_plugin_accounts_id_seq OWNED BY public.pskovline_plugin_accounts.id;


--
-- Name: pskovline_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pskovline_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    update_time text DEFAULT '08:00'::text NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: pskovline_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pskovline_settings (
    id text NOT NULL,
    label text DEFAULT 'Псковлайн'::text NOT NULL,
    login text DEFAULT '91868'::text NOT NULL,
    password text DEFAULT 'e5yvku2a'::text NOT NULL,
    label2 text DEFAULT 'Псковлайн телефон'::text NOT NULL,
    login2 text DEFAULT 'upl69777'::text NOT NULL,
    password2 text DEFAULT 'i9rmh2s9'::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id text NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    "userAgent" text,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: reminder_recipients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reminder_recipients (
    id text NOT NULL,
    reminder_id text NOT NULL,
    user_id text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reminders (
    id text NOT NULL,
    title text NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    user_id text NOT NULL,
    status_id text,
    status_changed_at timestamp(3) without time zone,
    remind_at timestamp(3) without time zone NOT NULL,
    notify_before_min integer DEFAULT 0 NOT NULL,
    repeat text DEFAULT 'none'::text NOT NULL,
    repeat_end_at timestamp(3) without time zone,
    last_notified_at timestamp(3) without time zone,
    completed_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    task_id text
);


--
-- Name: reservation_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservation_items (
    id text NOT NULL,
    reservation_id text NOT NULL,
    product_id text NOT NULL,
    quantity double precision NOT NULL,
    price double precision NOT NULL,
    sum double precision NOT NULL
);


--
-- Name: reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservations (
    id text NOT NULL,
    number integer NOT NULL,
    contact_id text NOT NULL,
    status text DEFAULT 'held'::text NOT NULL,
    total double precision DEFAULT 0 NOT NULL,
    warehouse_id text NOT NULL,
    user_id text,
    comment text,
    payment_method text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    issued_at timestamp(3) without time zone
);


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id text NOT NULL,
    name text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#f0f0f0'::text NOT NULL,
    "textColor" text DEFAULT '#666'::text NOT NULL,
    "sortOrder" integer DEFAULT 0 NOT NULL,
    allowedpages text[] DEFAULT ARRAY[]::text[],
    isassignable boolean DEFAULT true NOT NULL,
    can_access_chat boolean DEFAULT true NOT NULL,
    can_access_telegram_client boolean DEFAULT true NOT NULL,
    show_finances_tab boolean DEFAULT false NOT NULL,
    stock_access boolean DEFAULT true NOT NULL,
    can_change_task_status boolean DEFAULT true NOT NULL,
    allowed_task_statuses text[] DEFAULT ARRAY[]::text[],
    can_create_news boolean DEFAULT true NOT NULL,
    can_edit_news boolean DEFAULT true NOT NULL,
    can_handle_spam boolean DEFAULT false NOT NULL,
    can_access_projects boolean DEFAULT false NOT NULL,
    can_access_support_chat boolean DEFAULT false NOT NULL,
    can_see_all_support_tickets boolean DEFAULT false NOT NULL,
    show_calendar_metric boolean DEFAULT true NOT NULL,
    is_system_handler boolean DEFAULT false NOT NULL,
    is_employee boolean DEFAULT false NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    notify_on_new_task boolean DEFAULT true NOT NULL,
    notify_on_new_deal boolean DEFAULT false NOT NULL,
    notify_on_new_comment boolean DEFAULT false NOT NULL,
    notify_on_new_chat boolean DEFAULT false NOT NULL,
    notify_on_new_call boolean DEFAULT false NOT NULL,
    notify_on_new_news boolean DEFAULT false NOT NULL,
    can_read_contact_accesses boolean DEFAULT true NOT NULL,
    can_edit_contact_accesses boolean DEFAULT false NOT NULL,
    can_delete_contact_accesses boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: rss_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rss_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    interval_minutes integer DEFAULT 15 NOT NULL,
    max_items_per_feed integer DEFAULT 200 NOT NULL,
    limit_per_import integer DEFAULT 0 NOT NULL,
    unique_titles boolean DEFAULT true NOT NULL,
    google_news_keywords text,
    last_google_news_sync_at timestamp(3) without time zone,
    last_google_news_sync_result text,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: rss_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rss_sources (
    id text NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    site_url text,
    feed_image text,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    settings_id integer
);


--
-- Name: sale_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sale_items (
    id text NOT NULL,
    "saleId" text NOT NULL,
    "productId" text NOT NULL,
    quantity numeric(65,30) NOT NULL,
    price numeric(65,30) NOT NULL,
    sum numeric(65,30) NOT NULL
);


--
-- Name: sales; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sales (
    id text NOT NULL,
    number integer NOT NULL,
    "contactId" text NOT NULL,
    "warehouseId" text,
    "userId" text,
    comment text,
    total numeric(65,30) DEFAULT 0 NOT NULL,
    discount_sum double precision DEFAULT 0 NOT NULL,
    points_spent double precision DEFAULT 0 NOT NULL,
    points_earned double precision DEFAULT 0 NOT NULL,
    promo_code text,
    status text DEFAULT 'new'::text NOT NULL,
    "paymentMethod" text,
    "paymentId" text,
    "paidAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: schedule_appointments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_appointments (
    id text NOT NULL,
    user_id text NOT NULL,
    contact_id text,
    client_name text NOT NULL,
    client_phone text DEFAULT ''::text NOT NULL,
    date text NOT NULL,
    start_min integer NOT NULL,
    end_min integer NOT NULL,
    status text DEFAULT 'planned'::text NOT NULL,
    comment text DEFAULT ''::text NOT NULL,
    created_by_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: schedule_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_rooms (
    id text NOT NULL,
    name text NOT NULL,
    color text DEFAULT '#3b82f6'::text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: schedule_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_settings (
    id text NOT NULL,
    rooms_label text DEFAULT 'Кабинеты'::text NOT NULL,
    shifts_label text DEFAULT 'Смены'::text NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: schedule_shift_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_shift_templates (
    id text NOT NULL,
    user_id text NOT NULL,
    room_id text NOT NULL,
    weekday integer NOT NULL,
    start_min integer NOT NULL,
    end_min integer NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: schedule_shifts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_shifts (
    id text NOT NULL,
    user_id text NOT NULL,
    room_id text NOT NULL,
    date text NOT NULL,
    start_min integer NOT NULL,
    end_min integer NOT NULL,
    template_id text,
    cancelled boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: seo_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seo_settings (
    id text NOT NULL,
    title text DEFAULT ''::text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    canonical text DEFAULT ''::text NOT NULL,
    robots text DEFAULT ''::text NOT NULL,
    lang text DEFAULT ''::text NOT NULL,
    viewport text DEFAULT ''::text NOT NULL,
    keywords text DEFAULT ''::text NOT NULL,
    "yandexMetrika" text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: sms_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sms_messages (
    id text NOT NULL,
    "from" text NOT NULL,
    "to" text NOT NULL,
    text text NOT NULL,
    contact_id text,
    task_id text,
    received_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: sound_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sound_settings (
    id integer DEFAULT 1 NOT NULL,
    message_url text,
    task_url text,
    call_url text,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: statuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.statuses (
    id text NOT NULL,
    entity_type text NOT NULL,
    name text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#f0f0f0'::text NOT NULL,
    text_color text DEFAULT '#666'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    auto_change_enabled boolean DEFAULT false NOT NULL,
    auto_change_enabled_at timestamp(3) without time zone,
    auto_change_minutes integer,
    auto_change_to_status_id text
);


--
-- Name: stock_balances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_balances (
    id text NOT NULL,
    product_id text NOT NULL,
    warehouse_id text NOT NULL,
    quantity double precision DEFAULT 0 NOT NULL,
    reserved double precision DEFAULT 0 NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: stock_document_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_document_lines (
    id text NOT NULL,
    document_id text NOT NULL,
    product_id text NOT NULL,
    quantity double precision NOT NULL,
    price double precision,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: stock_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_documents (
    id text NOT NULL,
    type text NOT NULL,
    number integer NOT NULL,
    date timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    warehouse_id text NOT NULL,
    comment text,
    user_id text,
    status text DEFAULT 'accepted'::text NOT NULL,
    supplier_org text,
    supplier_contact_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: stock_movements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stock_movements (
    id text NOT NULL,
    product_id text NOT NULL,
    warehouse_id text NOT NULL,
    type text NOT NULL,
    quantity double precision NOT NULL,
    price double precision,
    comment text,
    date timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: supplier_nomenclature; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.supplier_nomenclature (
    id text NOT NULL,
    organization text DEFAULT ''::text NOT NULL,
    article text DEFAULT ''::text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    product_id text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tapo_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tapo_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    login text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    extra_cameras text DEFAULT '[]'::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_assignees; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_assignees (
    id text NOT NULL,
    "taskId" text NOT NULL,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_comment_read_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_comment_read_states (
    id text NOT NULL,
    task_id text NOT NULL,
    user_id text NOT NULL,
    last_read_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_curators; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_curators (
    id text NOT NULL,
    "taskId" text NOT NULL,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_favorites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_favorites (
    id text NOT NULL,
    "taskId" text NOT NULL,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_history (
    id text NOT NULL,
    task_id text NOT NULL,
    field text NOT NULL,
    old_value text,
    new_value text,
    user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: task_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_transactions (
    id text NOT NULL,
    task_id text NOT NULL,
    type text NOT NULL,
    amount double precision NOT NULL,
    description text,
    date timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tasks (
    telegram_message_id text,
    telegram_chat_id text,
    telegram_user_id text,
    id text NOT NULL,
    title text NOT NULL,
    description text,
    status text DEFAULT 'open'::text NOT NULL,
    status_changed_at timestamp(3) without time zone,
    priority text DEFAULT 'medium'::text NOT NULL,
    "dueDate" timestamp(3) without time zone,
    "startDate" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "creatorId" text NOT NULL,
    support_owner_id text,
    "projectId" text,
    "contactId" text,
    "dealId" text,
    parent_id text,
    "emailMessageId" text,
    "sourceEmail" text,
    vk_peer_id bigint,
    vk_group_id integer,
    vk_message_id integer,
    avito_chat_id text,
    avito_user_id text,
    avito_user_name text,
    yandex_market_order_id text,
    yandex_market_order_status text,
    max_chat_id text,
    max_user_id text,
    max_message_id text,
    budget double precision DEFAULT 0,
    price double precision DEFAULT 0,
    address text,
    ticket_number integer NOT NULL
);


--
-- Name: tasks_ticket_number_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.tasks_ticket_number_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tasks_ticket_number_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.tasks_ticket_number_seq OWNED BY public.tasks.ticket_number;


--
-- Name: telegram_client_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_client_sessions (
    id text NOT NULL,
    user_id text NOT NULL,
    session_string text NOT NULL,
    phone text DEFAULT ''::text NOT NULL,
    first_name text DEFAULT ''::text NOT NULL,
    last_name text DEFAULT ''::text NOT NULL,
    username text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: telegram_client_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_client_settings (
    id text NOT NULL,
    api_id integer NOT NULL,
    api_hash text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: telegram_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_settings (
    id text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    bot_token text NOT NULL,
    chat_id text,
    bot_username text,
    webhook_url text,
    auto_notify boolean DEFAULT true NOT NULL,
    notify_on text[] DEFAULT ARRAY['task'::text, 'comment'::text],
    default_creator_id text,
    assignee_ids text[] DEFAULT ARRAY[]::text[],
    auto_create_contact boolean DEFAULT true NOT NULL,
    auto_reply boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL,
    user_id text
);


--
-- Name: telegram_user_chat; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telegram_user_chat (
    id text NOT NULL,
    chat_id text NOT NULL,
    user_id text,
    username text,
    first_name text,
    last_name text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: telephony_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telephony_settings (
    id text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    web_rtc_enabled boolean DEFAULT false NOT NULL,
    api_key text NOT NULL,
    api_secret text NOT NULL,
    virtual_number text,
    webhook_secret text,
    auto_create_contact boolean DEFAULT true NOT NULL,
    auto_create_task boolean DEFAULT false NOT NULL,
    auto_create_task_on_incoming boolean DEFAULT false NOT NULL,
    auto_create_task_on_outgoing boolean DEFAULT false NOT NULL,
    auto_create_task_on_sms boolean DEFAULT false NOT NULL,
    auto_attach_record boolean DEFAULT false NOT NULL,
    notify_admins_on_sms boolean DEFAULT false NOT NULL,
    default_iov_employee_id integer,
    default_iov_employee_name text,
    default_user_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tenant_ticket_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_ticket_attachments (
    id text NOT NULL,
    ticket_id text,
    message_id text,
    tenant_slug text NOT NULL,
    author_id text,
    author_role text NOT NULL,
    author_name text NOT NULL,
    filename text NOT NULL,
    original_name text NOT NULL,
    mime_type text NOT NULL,
    size integer NOT NULL,
    path text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: tenant_ticket_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_ticket_messages (
    id text NOT NULL,
    ticket_id text NOT NULL,
    author_role text NOT NULL,
    author_name text NOT NULL,
    body text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: tenant_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_tickets (
    id text NOT NULL,
    tenant_id text NOT NULL,
    tenant_slug text NOT NULL,
    tenant_name text NOT NULL,
    author_id text,
    author_name text NOT NULL,
    author_email text NOT NULL,
    subject text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    task_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tenants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenants (
    id text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    db_name text NOT NULL,
    admin_email text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    plan text DEFAULT 'standard'::text NOT NULL,
    plan_product_id text,
    price_per_month integer,
    paid_until timestamp(3) without time zone,
    notes text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    activated_at timestamp(3) without time zone,
    payment_info text
);


--
-- Name: tochka_acquiring_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tochka_acquiring_payments (
    id text NOT NULL,
    sale_id text,
    subscription_id text,
    order_id text NOT NULL,
    payment_id text,
    amount integer NOT NULL,
    method text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    payment_url text,
    qr_data text,
    paid_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tochka_acquiring_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tochka_acquiring_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    terminal_key text DEFAULT ''::text NOT NULL,
    password text DEFAULT ''::text NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: tochka_plugin_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tochka_plugin_settings (
    id integer DEFAULT 1 NOT NULL,
    update_interval_minutes integer DEFAULT 15 NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id text NOT NULL,
    email text NOT NULL,
    username text,
    password text NOT NULL,
    name text NOT NULL,
    avatar text,
    emails text[] DEFAULT ARRAY[]::text[],
    "roleId" text,
    "hideCompletedTasks" boolean DEFAULT true NOT NULL,
    "darkTheme" boolean DEFAULT false NOT NULL,
    calendar_timeline_pos text DEFAULT 'bottom'::text NOT NULL,
    calendar_timeline_size integer DEFAULT 420 NOT NULL,
    calendar_theme text DEFAULT 'classic'::text NOT NULL,
    can_be_curator boolean DEFAULT false NOT NULL,
    stock_access boolean DEFAULT false NOT NULL,
    default_task_assignee boolean DEFAULT false NOT NULL,
    default_task_curator boolean DEFAULT false NOT NULL,
    last_active_at timestamp(3) without time zone,
    allowed_pages text[] DEFAULT ARRAY[]::text[],
    mobile_nav text[] DEFAULT ARRAY[]::text[],
    timezone text,
    push_enabled boolean DEFAULT true NOT NULL,
    notify_task boolean DEFAULT true NOT NULL,
    notify_comment boolean DEFAULT true NOT NULL,
    notify_chat boolean DEFAULT true NOT NULL,
    notify_call boolean DEFAULT true NOT NULL,
    notify_deal boolean DEFAULT true NOT NULL,
    notify_news boolean DEFAULT true NOT NULL,
    sound_enabled boolean DEFAULT true NOT NULL,
    novofon_extension text,
    phone text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    chat_enter_send_mobile boolean DEFAULT false NOT NULL,
    chat_enter_send_desktop boolean DEFAULT true NOT NULL
);


--
-- Name: variant_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.variant_groups (
    id text NOT NULL,
    name text,
    key_field text NOT NULL,
    key_fields text,
    main_product_id text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: vitrine_favorite_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vitrine_favorite_groups (
    id text NOT NULL,
    name text NOT NULL,
    "ownerId" text NOT NULL,
    shared_by_id text,
    shared_by_name text,
    share_token text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: vitrine_favorite_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vitrine_favorite_items (
    id text NOT NULL,
    "groupId" text NOT NULL,
    "productId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: vk_auth_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vk_auth_settings (
    id text NOT NULL,
    app_id integer,
    client_secret text,
    redirect_uri text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: vk_community_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vk_community_settings (
    id text NOT NULL,
    group_id integer NOT NULL,
    access_token text NOT NULL,
    wall_access_token text,
    wall_app_id text,
    wall_app_secret text,
    wall_oauth_state text,
    default_creator_id text,
    default_project_id text,
    assignee_ids text[] DEFAULT ARRAY[]::text[],
    auto_create_contact boolean DEFAULT true NOT NULL,
    auto_reply boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    last_ts integer,
    callback_secret text,
    confirmation_string text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: vk_market_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vk_market_settings (
    id text NOT NULL,
    group_id integer NOT NULL,
    market_token text,
    market_refresh_token text,
    market_device_id text,
    market_token_expires_at timestamp(3) without time zone,
    market_app_id integer,
    market_app_secret text,
    is_active boolean DEFAULT true NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    products_mode text DEFAULT 'to_vk'::text NOT NULL,
    prices_mode text DEFAULT 'to_vk'::text NOT NULL,
    stocks_mode text DEFAULT 'to_vk'::text NOT NULL,
    products_interval_minutes integer DEFAULT 60 NOT NULL,
    prices_interval_minutes integer DEFAULT 60 NOT NULL,
    stocks_interval_minutes integer DEFAULT 60 NOT NULL,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: vk_peer_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vk_peer_state (
    id text NOT NULL,
    group_id integer NOT NULL,
    peer_id bigint NOT NULL,
    last_message_id integer NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: vpn_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vpn_settings (
    id text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    subscription_url text NOT NULL,
    last_config_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: wallet_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_transactions (
    id text NOT NULL,
    contact_id text NOT NULL,
    amount double precision NOT NULL,
    reason text NOT NULL,
    campaign_id text,
    sale_id text,
    comment text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: warehouses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouses (
    id text NOT NULL,
    name text NOT NULL,
    location text,
    address text,
    work_schedule text,
    phone text,
    is_active boolean DEFAULT true NOT NULL,
    division text DEFAULT 'sale'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: wb_seller_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wb_seller_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    api_key text DEFAULT ''::text NOT NULL,
    default_subject_id integer,
    products_mode text DEFAULT 'from_wb'::text NOT NULL,
    prices_mode text DEFAULT 'from_wb'::text NOT NULL,
    stocks_mode text DEFAULT 'from_wb'::text NOT NULL,
    products_interval_minutes integer DEFAULT 60 NOT NULL,
    prices_interval_minutes integer DEFAULT 60 NOT NULL,
    stocks_interval_minutes integer DEFAULT 60 NOT NULL,
    stock_warehouse_id text,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: web_calls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.web_calls (
    id text NOT NULL,
    caller_id text NOT NULL,
    callee_id text NOT NULL,
    type text DEFAULT 'audio'::text NOT NULL,
    status text DEFAULT 'ringing'::text NOT NULL,
    answered_at timestamp(3) without time zone,
    ended_at timestamp(3) without time zone,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: wordpress_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wordpress_orders (
    id text NOT NULL,
    woo_order_id integer NOT NULL,
    number text DEFAULT ''::text NOT NULL,
    status text DEFAULT ''::text NOT NULL,
    total double precision DEFAULT 0 NOT NULL,
    currency text DEFAULT 'RUB'::text NOT NULL,
    customer text DEFAULT '{}'::text NOT NULL,
    items text DEFAULT '[]'::text NOT NULL,
    contact_id text,
    deal_id text,
    raw text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: wordpress_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wordpress_products (
    id text NOT NULL,
    product_id text NOT NULL,
    woo_product_id integer NOT NULL,
    woo_sku text DEFAULT ''::text NOT NULL,
    woo_price double precision DEFAULT 0 NOT NULL,
    woo_stock double precision DEFAULT 0 NOT NULL,
    last_sync_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: wordpress_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wordpress_settings (
    id integer DEFAULT 1 NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    site_url text DEFAULT ''::text NOT NULL,
    consumer_key text DEFAULT ''::text NOT NULL,
    consumer_secret text DEFAULT ''::text NOT NULL,
    warehouse_id text,
    pull_products boolean DEFAULT true NOT NULL,
    push_products boolean DEFAULT true NOT NULL,
    sync_price boolean DEFAULT true NOT NULL,
    sync_stock boolean DEFAULT true NOT NULL,
    import_orders boolean DEFAULT true NOT NULL,
    order_status_map text DEFAULT '{}'::text NOT NULL,
    description_template text DEFAULT ''::text NOT NULL,
    last_product_sync_at timestamp(3) without time zone,
    last_order_sync_at timestamp(3) without time zone,
    order_sync_minutes integer DEFAULT 15 NOT NULL,
    product_sync_minutes integer DEFAULT 15 NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: yandex_market_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.yandex_market_settings (
    id text NOT NULL,
    access_token text NOT NULL,
    campaign_id text,
    is_active boolean DEFAULT true NOT NULL,
    auto_sync boolean DEFAULT true NOT NULL,
    prices_mode text DEFAULT 'to_ym'::text NOT NULL,
    stocks_mode text DEFAULT 'to_ym'::text NOT NULL,
    prices_interval_minutes integer DEFAULT 60 NOT NULL,
    stocks_interval_minutes integer DEFAULT 60 NOT NULL,
    orders_interval_minutes integer DEFAULT 15 NOT NULL,
    import_orders boolean DEFAULT true NOT NULL,
    default_assignee_id text,
    last_sync_at timestamp(3) without time zone,
    last_sync_result text,
    last_orders_sync_at timestamp(3) without time zone,
    last_orders_sync_result text,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(3) without time zone NOT NULL
);


--
-- Name: yandex_metrika_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.yandex_metrika_settings (
    id integer DEFAULT 1 NOT NULL,
    counter_id text DEFAULT ''::text NOT NULL,
    token text DEFAULT ''::text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    updated_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: yandex_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.yandex_settings (
    id text NOT NULL,
    api_key text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: header_menu_links id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.header_menu_links ALTER COLUMN id SET DEFAULT nextval('public.header_menu_links_id_seq'::regclass);


--
-- Name: menu_links id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_links ALTER COLUMN id SET DEFAULT nextval('public.menu_links_id_seq'::regclass);


--
-- Name: pskovline_plugin_accounts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pskovline_plugin_accounts ALTER COLUMN id SET DEFAULT nextval('public.pskovline_plugin_accounts_id_seq'::regclass);


--
-- Name: tasks ticket_number; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks ALTER COLUMN ticket_number SET DEFAULT nextval('public.tasks_ticket_number_seq'::regclass);


--
-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


--
-- Name: access_direction_fields access_direction_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_direction_fields
    ADD CONSTRAINT access_direction_fields_pkey PRIMARY KEY (id);


--
-- Name: accounting_email_settings accounting_email_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_email_settings
    ADD CONSTRAINT accounting_email_settings_pkey PRIMARY KEY (id);


--
-- Name: accounting_rules accounting_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_rules
    ADD CONSTRAINT accounting_rules_pkey PRIMARY KEY (id);


--
-- Name: activities activities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activities
    ADD CONSTRAINT activities_pkey PRIMARY KEY (id);


--
-- Name: ad_blocks ad_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ad_blocks
    ADD CONSTRAINT ad_blocks_pkey PRIMARY KEY (id);


--
-- Name: assembly_expense_types assembly_expense_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assembly_expense_types
    ADD CONSTRAINT assembly_expense_types_pkey PRIMARY KEY (id);


--
-- Name: assembly_operations assembly_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assembly_operations
    ADD CONSTRAINT assembly_operations_pkey PRIMARY KEY (id);


--
-- Name: auth_events auth_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_events
    ADD CONSTRAINT auth_events_pkey PRIMARY KEY (id);


--
-- Name: auto_reply_settings auto_reply_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auto_reply_settings
    ADD CONSTRAINT auto_reply_settings_pkey PRIMARY KEY (id);


--
-- Name: auto_reply_triggers auto_reply_triggers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auto_reply_triggers
    ADD CONSTRAINT auto_reply_triggers_pkey PRIMARY KEY (id);


--
-- Name: avito_messages_settings avito_messages_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.avito_messages_settings
    ADD CONSTRAINT avito_messages_settings_pkey PRIMARY KEY (id);


--
-- Name: avito_settings avito_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.avito_settings
    ADD CONSTRAINT avito_settings_pkey PRIMARY KEY (id);


--
-- Name: bank_payments bank_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_payments
    ADD CONSTRAINT bank_payments_pkey PRIMARY KEY (id);


--
-- Name: beget_settings beget_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beget_settings
    ADD CONSTRAINT beget_settings_pkey PRIMARY KEY (id);


--
-- Name: branding branding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.branding
    ADD CONSTRAINT branding_pkey PRIMARY KEY (id);


--
-- Name: call_conference_participants call_conference_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conference_participants
    ADD CONSTRAINT call_conference_participants_pkey PRIMARY KEY (id);


--
-- Name: call_conferences call_conferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conferences
    ADD CONSTRAINT call_conferences_pkey PRIMARY KEY (id);


--
-- Name: call_transcriptions call_transcriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_transcriptions
    ADD CONSTRAINT call_transcriptions_pkey PRIMARY KEY (id);


--
-- Name: calls calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calls
    ADD CONSTRAINT calls_pkey PRIMARY KEY (id);


--
-- Name: camera_settings camera_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.camera_settings
    ADD CONSTRAINT camera_settings_pkey PRIMARY KEY (id);


--
-- Name: cdek_settings cdek_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cdek_settings
    ADD CONSTRAINT cdek_settings_pkey PRIMARY KEY (id);


--
-- Name: cdek_shipments cdek_shipments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cdek_shipments
    ADD CONSTRAINT cdek_shipments_pkey PRIMARY KEY (id);


--
-- Name: chat_members chat_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_pkey PRIMARY KEY (id);


--
-- Name: chat_message_recipients chat_message_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_message_recipients
    ADD CONSTRAINT chat_message_recipients_pkey PRIMARY KEY (id);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: chat_poll_options chat_poll_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_poll_options
    ADD CONSTRAINT chat_poll_options_pkey PRIMARY KEY (id);


--
-- Name: chat_poll_votes chat_poll_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_poll_votes
    ADD CONSTRAINT chat_poll_votes_pkey PRIMARY KEY (id);


--
-- Name: chat_polls chat_polls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_polls
    ADD CONSTRAINT chat_polls_pkey PRIMARY KEY (id);


--
-- Name: chat_reactions chat_reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_reactions
    ADD CONSTRAINT chat_reactions_pkey PRIMARY KEY (id);


--
-- Name: chats chats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_pkey PRIMARY KEY (id);


--
-- Name: client_devices client_devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_devices
    ADD CONSTRAINT client_devices_pkey PRIMARY KEY (id);


--
-- Name: comments comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comments
    ADD CONSTRAINT comments_pkey PRIMARY KEY (id);


--
-- Name: computer_plugin_settings computer_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.computer_plugin_settings
    ADD CONSTRAINT computer_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: contact_access_directions contact_access_directions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_access_directions
    ADD CONSTRAINT contact_access_directions_pkey PRIMARY KEY (id);


--
-- Name: contact_accesses contact_accesses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_accesses
    ADD CONSTRAINT contact_accesses_pkey PRIMARY KEY (id);


--
-- Name: contact_custom_fields contact_custom_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_custom_fields
    ADD CONSTRAINT contact_custom_fields_pkey PRIMARY KEY (id);


--
-- Name: contact_custom_values contact_custom_values_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_custom_values
    ADD CONSTRAINT contact_custom_values_pkey PRIMARY KEY (id);


--
-- Name: contact_data_groups contact_data_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_data_groups
    ADD CONSTRAINT contact_data_groups_pkey PRIMARY KEY (id);


--
-- Name: contact_projects contact_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_projects
    ADD CONSTRAINT contact_projects_pkey PRIMARY KEY (id);


--
-- Name: contact_types contact_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_types
    ADD CONSTRAINT contact_types_pkey PRIMARY KEY (id);


--
-- Name: contact_wallets contact_wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_wallets
    ADD CONSTRAINT contact_wallets_pkey PRIMARY KEY (id);


--
-- Name: contacts contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_pkey PRIMARY KEY (id);


--
-- Name: dashboard_metric_settings dashboard_metric_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dashboard_metric_settings
    ADD CONSTRAINT dashboard_metric_settings_pkey PRIMARY KEY (id);


--
-- Name: deals deals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deals
    ADD CONSTRAINT deals_pkey PRIMARY KEY (id);


--
-- Name: device_types device_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_types
    ADD CONSTRAINT device_types_pkey PRIMARY KEY (id);


--
-- Name: dgis_settings dgis_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dgis_settings
    ADD CONSTRAINT dgis_settings_pkey PRIMARY KEY (id);


--
-- Name: diadoc_plugin_settings diadoc_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diadoc_plugin_settings
    ADD CONSTRAINT diadoc_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: discount_campaigns discount_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.discount_campaigns
    ADD CONSTRAINT discount_campaigns_pkey PRIMARY KEY (id);


--
-- Name: drom_baza_settings drom_baza_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drom_baza_settings
    ADD CONSTRAINT drom_baza_settings_pkey PRIMARY KEY (id);


--
-- Name: email_filter_logs email_filter_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_filter_logs
    ADD CONSTRAINT email_filter_logs_pkey PRIMARY KEY (id);


--
-- Name: email_filters email_filters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_filters
    ADD CONSTRAINT email_filters_pkey PRIMARY KEY (id);


--
-- Name: email_settings email_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_settings
    ADD CONSTRAINT email_settings_pkey PRIMARY KEY (id);


--
-- Name: file_attachments file_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_attachments
    ADD CONSTRAINT file_attachments_pkey PRIMARY KEY (id);


--
-- Name: file_download_counts file_download_counts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_download_counts
    ADD CONSTRAINT file_download_counts_pkey PRIMARY KEY (id);


--
-- Name: file_hide_settings file_hide_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_hide_settings
    ADD CONSTRAINT file_hide_settings_pkey PRIMARY KEY (id);


--
-- Name: file_share_links file_share_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_share_links
    ADD CONSTRAINT file_share_links_pkey PRIMARY KEY (id);


--
-- Name: file_tab_settings file_tab_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_tab_settings
    ADD CONSTRAINT file_tab_settings_pkey PRIMARY KEY (id);


--
-- Name: finance_documents finance_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_documents
    ADD CONSTRAINT finance_documents_pkey PRIMARY KEY (id);


--
-- Name: handler_settings handler_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.handler_settings
    ADD CONSTRAINT handler_settings_pkey PRIMARY KEY (id);


--
-- Name: header_menu_links header_menu_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.header_menu_links
    ADD CONSTRAINT header_menu_links_pkey PRIMARY KEY (id);


--
-- Name: help_articles help_articles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.help_articles
    ADD CONSTRAINT help_articles_pkey PRIMARY KEY (id);


--
-- Name: hikvision_plugin_settings hikvision_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hikvision_plugin_settings
    ADD CONSTRAINT hikvision_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: ip_access_rules ip_access_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ip_access_rules
    ADD CONSTRAINT ip_access_rules_pkey PRIMARY KEY (id);


--
-- Name: ip_security_settings ip_security_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ip_security_settings
    ADD CONSTRAINT ip_security_settings_pkey PRIMARY KEY (id);


--
-- Name: label_templates label_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.label_templates
    ADD CONSTRAINT label_templates_pkey PRIMARY KEY (id);


--
-- Name: legal_documents legal_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_documents
    ADD CONSTRAINT legal_documents_pkey PRIMARY KEY (id);


--
-- Name: login_slides login_slides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_slides
    ADD CONSTRAINT login_slides_pkey PRIMARY KEY (id);


--
-- Name: mail_accounts mail_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_pkey PRIMARY KEY (id);


--
-- Name: max_settings max_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.max_settings
    ADD CONSTRAINT max_settings_pkey PRIMARY KEY (id);


--
-- Name: max_user_chats max_user_chats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.max_user_chats
    ADD CONSTRAINT max_user_chats_pkey PRIMARY KEY (id);


--
-- Name: menu_links menu_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_links
    ADD CONSTRAINT menu_links_pkey PRIMARY KEY (id);


--
-- Name: news_categories news_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_categories
    ADD CONSTRAINT news_categories_pkey PRIMARY KEY (id);


--
-- Name: news_comments news_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_comments
    ADD CONSTRAINT news_comments_pkey PRIMARY KEY (id);


--
-- Name: news_history news_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_history
    ADD CONSTRAINT news_history_pkey PRIMARY KEY (id);


--
-- Name: news news_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT news_pkey PRIMARY KEY (id);


--
-- Name: news_reactions news_reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_reactions
    ADD CONSTRAINT news_reactions_pkey PRIMARY KEY (id);


--
-- Name: news_subcategories news_subcategories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_subcategories
    ADD CONSTRAINT news_subcategories_pkey PRIMARY KEY (id);


--
-- Name: news_tags news_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_tags
    ADD CONSTRAINT news_tags_pkey PRIMARY KEY (id);


--
-- Name: news_views news_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_views
    ADD CONSTRAINT news_views_pkey PRIMARY KEY (id);


--
-- Name: notes notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: number_prefix_settings number_prefix_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.number_prefix_settings
    ADD CONSTRAINT number_prefix_settings_pkey PRIMARY KEY (id);


--
-- Name: onec_plugin_settings onec_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onec_plugin_settings
    ADD CONSTRAINT onec_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: organization_requisites organization_requisites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization_requisites
    ADD CONSTRAINT organization_requisites_pkey PRIMARY KEY (id);


--
-- Name: ozon_posting_stock ozon_posting_stock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ozon_posting_stock
    ADD CONSTRAINT ozon_posting_stock_pkey PRIMARY KEY (id);


--
-- Name: ozon_seller_settings ozon_seller_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ozon_seller_settings
    ADD CONSTRAINT ozon_seller_settings_pkey PRIMARY KEY (id);


--
-- Name: price_history price_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_pkey PRIMARY KEY (id);


--
-- Name: price_types price_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_types
    ADD CONSTRAINT price_types_pkey PRIMARY KEY (id);


--
-- Name: product_analog_groups product_analog_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_analog_groups
    ADD CONSTRAINT product_analog_groups_pkey PRIMARY KEY (id);


--
-- Name: product_categories product_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_categories
    ADD CONSTRAINT product_categories_pkey PRIMARY KEY (id);


--
-- Name: product_images product_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);


--
-- Name: product_name_templates product_name_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_name_templates
    ADD CONSTRAINT product_name_templates_pkey PRIMARY KEY (id);


--
-- Name: product_prices product_prices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_prices
    ADD CONSTRAINT product_prices_pkey PRIMARY KEY (id);


--
-- Name: product_subscriptions product_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_subscriptions
    ADD CONSTRAINT product_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: project_users project_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_users
    ADD CONSTRAINT project_users_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: promo_blocks promo_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promo_blocks
    ADD CONSTRAINT promo_blocks_pkey PRIMARY KEY (id);


--
-- Name: pskovline_balances pskovline_balances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pskovline_balances
    ADD CONSTRAINT pskovline_balances_pkey PRIMARY KEY (id);


--
-- Name: pskovline_plugin_accounts pskovline_plugin_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pskovline_plugin_accounts
    ADD CONSTRAINT pskovline_plugin_accounts_pkey PRIMARY KEY (id);


--
-- Name: pskovline_plugin_settings pskovline_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pskovline_plugin_settings
    ADD CONSTRAINT pskovline_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: pskovline_settings pskovline_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pskovline_settings
    ADD CONSTRAINT pskovline_settings_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: reminder_recipients reminder_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminder_recipients
    ADD CONSTRAINT reminder_recipients_pkey PRIMARY KEY (id);


--
-- Name: reminders reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_pkey PRIMARY KEY (id);


--
-- Name: reservation_items reservation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_items
    ADD CONSTRAINT reservation_items_pkey PRIMARY KEY (id);


--
-- Name: reservations reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (id);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: rss_settings rss_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rss_settings
    ADD CONSTRAINT rss_settings_pkey PRIMARY KEY (id);


--
-- Name: rss_sources rss_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rss_sources
    ADD CONSTRAINT rss_sources_pkey PRIMARY KEY (id);


--
-- Name: sale_items sale_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_pkey PRIMARY KEY (id);


--
-- Name: sales sales_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_pkey PRIMARY KEY (id);


--
-- Name: schedule_appointments schedule_appointments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_appointments
    ADD CONSTRAINT schedule_appointments_pkey PRIMARY KEY (id);


--
-- Name: schedule_rooms schedule_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_rooms
    ADD CONSTRAINT schedule_rooms_pkey PRIMARY KEY (id);


--
-- Name: schedule_settings schedule_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_settings
    ADD CONSTRAINT schedule_settings_pkey PRIMARY KEY (id);


--
-- Name: schedule_shift_templates schedule_shift_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shift_templates
    ADD CONSTRAINT schedule_shift_templates_pkey PRIMARY KEY (id);


--
-- Name: schedule_shifts schedule_shifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shifts
    ADD CONSTRAINT schedule_shifts_pkey PRIMARY KEY (id);


--
-- Name: seo_settings seo_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seo_settings
    ADD CONSTRAINT seo_settings_pkey PRIMARY KEY (id);


--
-- Name: sms_messages sms_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_pkey PRIMARY KEY (id);


--
-- Name: sound_settings sound_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sound_settings
    ADD CONSTRAINT sound_settings_pkey PRIMARY KEY (id);


--
-- Name: statuses statuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statuses
    ADD CONSTRAINT statuses_pkey PRIMARY KEY (id);


--
-- Name: stock_balances stock_balances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_balances
    ADD CONSTRAINT stock_balances_pkey PRIMARY KEY (id);


--
-- Name: stock_document_lines stock_document_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_document_lines
    ADD CONSTRAINT stock_document_lines_pkey PRIMARY KEY (id);


--
-- Name: stock_documents stock_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_documents
    ADD CONSTRAINT stock_documents_pkey PRIMARY KEY (id);


--
-- Name: stock_movements stock_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (id);


--
-- Name: supplier_nomenclature supplier_nomenclature_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_nomenclature
    ADD CONSTRAINT supplier_nomenclature_pkey PRIMARY KEY (id);


--
-- Name: tapo_plugin_settings tapo_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tapo_plugin_settings
    ADD CONSTRAINT tapo_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: task_assignees task_assignees_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_assignees
    ADD CONSTRAINT task_assignees_pkey PRIMARY KEY (id);


--
-- Name: task_comment_read_states task_comment_read_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comment_read_states
    ADD CONSTRAINT task_comment_read_states_pkey PRIMARY KEY (id);


--
-- Name: task_curators task_curators_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_curators
    ADD CONSTRAINT task_curators_pkey PRIMARY KEY (id);


--
-- Name: task_favorites task_favorites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_favorites
    ADD CONSTRAINT task_favorites_pkey PRIMARY KEY (id);


--
-- Name: task_history task_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_history
    ADD CONSTRAINT task_history_pkey PRIMARY KEY (id);


--
-- Name: task_transactions task_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_transactions
    ADD CONSTRAINT task_transactions_pkey PRIMARY KEY (id);


--
-- Name: tasks tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_pkey PRIMARY KEY (id);


--
-- Name: telegram_client_sessions telegram_client_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_client_sessions
    ADD CONSTRAINT telegram_client_sessions_pkey PRIMARY KEY (id);


--
-- Name: telegram_client_settings telegram_client_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_client_settings
    ADD CONSTRAINT telegram_client_settings_pkey PRIMARY KEY (id);


--
-- Name: telegram_settings telegram_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_settings
    ADD CONSTRAINT telegram_settings_pkey PRIMARY KEY (id);


--
-- Name: telegram_user_chat telegram_user_chat_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_user_chat
    ADD CONSTRAINT telegram_user_chat_pkey PRIMARY KEY (id);


--
-- Name: telephony_settings telephony_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telephony_settings
    ADD CONSTRAINT telephony_settings_pkey PRIMARY KEY (id);


--
-- Name: tenant_ticket_attachments tenant_ticket_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_ticket_attachments
    ADD CONSTRAINT tenant_ticket_attachments_pkey PRIMARY KEY (id);


--
-- Name: tenant_ticket_messages tenant_ticket_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_ticket_messages
    ADD CONSTRAINT tenant_ticket_messages_pkey PRIMARY KEY (id);


--
-- Name: tenant_tickets tenant_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_tickets
    ADD CONSTRAINT tenant_tickets_pkey PRIMARY KEY (id);


--
-- Name: tenants tenants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);


--
-- Name: tochka_acquiring_payments tochka_acquiring_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tochka_acquiring_payments
    ADD CONSTRAINT tochka_acquiring_payments_pkey PRIMARY KEY (id);


--
-- Name: tochka_acquiring_settings tochka_acquiring_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tochka_acquiring_settings
    ADD CONSTRAINT tochka_acquiring_settings_pkey PRIMARY KEY (id);


--
-- Name: tochka_plugin_settings tochka_plugin_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tochka_plugin_settings
    ADD CONSTRAINT tochka_plugin_settings_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: variant_groups variant_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.variant_groups
    ADD CONSTRAINT variant_groups_pkey PRIMARY KEY (id);


--
-- Name: vitrine_favorite_groups vitrine_favorite_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vitrine_favorite_groups
    ADD CONSTRAINT vitrine_favorite_groups_pkey PRIMARY KEY (id);


--
-- Name: vitrine_favorite_items vitrine_favorite_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vitrine_favorite_items
    ADD CONSTRAINT vitrine_favorite_items_pkey PRIMARY KEY (id);


--
-- Name: vk_auth_settings vk_auth_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_auth_settings
    ADD CONSTRAINT vk_auth_settings_pkey PRIMARY KEY (id);


--
-- Name: vk_community_settings vk_community_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_community_settings
    ADD CONSTRAINT vk_community_settings_pkey PRIMARY KEY (id);


--
-- Name: vk_market_settings vk_market_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_market_settings
    ADD CONSTRAINT vk_market_settings_pkey PRIMARY KEY (id);


--
-- Name: vk_peer_state vk_peer_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_peer_state
    ADD CONSTRAINT vk_peer_state_pkey PRIMARY KEY (id);


--
-- Name: vpn_settings vpn_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vpn_settings
    ADD CONSTRAINT vpn_settings_pkey PRIMARY KEY (id);


--
-- Name: wallet_transactions wallet_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_pkey PRIMARY KEY (id);


--
-- Name: warehouses warehouses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_pkey PRIMARY KEY (id);


--
-- Name: wb_seller_settings wb_seller_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wb_seller_settings
    ADD CONSTRAINT wb_seller_settings_pkey PRIMARY KEY (id);


--
-- Name: web_calls web_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_calls
    ADD CONSTRAINT web_calls_pkey PRIMARY KEY (id);


--
-- Name: wordpress_orders wordpress_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_orders
    ADD CONSTRAINT wordpress_orders_pkey PRIMARY KEY (id);


--
-- Name: wordpress_products wordpress_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_products
    ADD CONSTRAINT wordpress_products_pkey PRIMARY KEY (id);


--
-- Name: wordpress_settings wordpress_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_settings
    ADD CONSTRAINT wordpress_settings_pkey PRIMARY KEY (id);


--
-- Name: yandex_market_settings yandex_market_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yandex_market_settings
    ADD CONSTRAINT yandex_market_settings_pkey PRIMARY KEY (id);


--
-- Name: yandex_metrika_settings yandex_metrika_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yandex_metrika_settings
    ADD CONSTRAINT yandex_metrika_settings_pkey PRIMARY KEY (id);


--
-- Name: yandex_settings yandex_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.yandex_settings
    ADD CONSTRAINT yandex_settings_pkey PRIMARY KEY (id);


--
-- Name: _NewsToNewsTag_AB_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "_NewsToNewsTag_AB_unique" ON public."_NewsToNewsTag" USING btree ("A", "B");


--
-- Name: _NewsToNewsTag_B_index; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "_NewsToNewsTag_B_index" ON public."_NewsToNewsTag" USING btree ("B");


--
-- Name: access_direction_fields_direction_id_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX access_direction_fields_direction_id_key_key ON public.access_direction_fields USING btree (direction_id, key);


--
-- Name: accounting_rules_sort_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX accounting_rules_sort_order_idx ON public.accounting_rules USING btree (sort_order);


--
-- Name: assembly_expense_types_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX assembly_expense_types_name_key ON public.assembly_expense_types USING btree (name);


--
-- Name: auth_events_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_events_created_at_idx ON public.auth_events USING btree (created_at);


--
-- Name: auth_events_tenant_slug_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX auth_events_tenant_slug_created_at_idx ON public.auth_events USING btree (tenant_slug, created_at);


--
-- Name: avito_settings_feed_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX avito_settings_feed_token_key ON public.avito_settings USING btree (feed_token);


--
-- Name: bank_payments_account_id_payment_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bank_payments_account_id_payment_id_key ON public.bank_payments USING btree (account_id, payment_id);


--
-- Name: bank_payments_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bank_payments_date_idx ON public.bank_payments USING btree (date);


--
-- Name: call_conference_participants_conference_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX call_conference_participants_conference_id_user_id_key ON public.call_conference_participants USING btree (conference_id, user_id);


--
-- Name: call_conference_participants_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX call_conference_participants_user_id_idx ON public.call_conference_participants USING btree (user_id);


--
-- Name: call_conferences_chat_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX call_conferences_chat_id_created_at_idx ON public.call_conferences USING btree (chat_id, created_at);


--
-- Name: call_transcriptions_call_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX call_transcriptions_call_id_key ON public.call_transcriptions USING btree (call_id);


--
-- Name: calls_call_start_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calls_call_start_idx ON public.calls USING btree (call_start);


--
-- Name: calls_caller_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calls_caller_id_idx ON public.calls USING btree (caller_id);


--
-- Name: calls_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calls_contact_id_idx ON public.calls USING btree (contact_id);


--
-- Name: calls_direction_disposition_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calls_direction_disposition_idx ON public.calls USING btree (direction, disposition);


--
-- Name: calls_pbx_call_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX calls_pbx_call_id_key ON public.calls USING btree (pbx_call_id);


--
-- Name: cdek_shipments_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cdek_shipments_contact_id_idx ON public.cdek_shipments USING btree (contact_id);


--
-- Name: cdek_shipments_deal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cdek_shipments_deal_id_idx ON public.cdek_shipments USING btree (deal_id);


--
-- Name: chat_members_chat_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chat_members_chat_id_user_id_key ON public.chat_members USING btree (chat_id, user_id);


--
-- Name: chat_members_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_members_user_id_idx ON public.chat_members USING btree (user_id);


--
-- Name: chat_message_recipients_message_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_message_recipients_message_id_idx ON public.chat_message_recipients USING btree (message_id);


--
-- Name: chat_message_recipients_message_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chat_message_recipients_message_id_user_id_key ON public.chat_message_recipients USING btree (message_id, user_id);


--
-- Name: chat_message_recipients_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_message_recipients_user_id_idx ON public.chat_message_recipients USING btree (user_id);


--
-- Name: chat_messages_chat_id_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "chat_messages_chat_id_createdAt_idx" ON public.chat_messages USING btree (chat_id, "createdAt");


--
-- Name: chat_messages_deleted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_messages_deleted_at_idx ON public.chat_messages USING btree (deleted_at);


--
-- Name: chat_messages_reply_to_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_messages_reply_to_id_idx ON public.chat_messages USING btree (reply_to_id);


--
-- Name: chat_poll_votes_option_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chat_poll_votes_option_id_user_id_key ON public.chat_poll_votes USING btree (option_id, user_id);


--
-- Name: chat_polls_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chat_polls_message_id_key ON public.chat_polls USING btree (message_id);


--
-- Name: chat_reactions_message_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_reactions_message_id_idx ON public.chat_reactions USING btree (message_id);


--
-- Name: chat_reactions_message_id_user_id_emoji_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chat_reactions_message_id_user_id_emoji_key ON public.chat_reactions USING btree (message_id, user_id, emoji);


--
-- Name: chat_reactions_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_reactions_user_id_idx ON public.chat_reactions USING btree (user_id);


--
-- Name: chats_pinned_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX chats_pinned_message_id_key ON public.chats USING btree (pinned_message_id);


--
-- Name: chats_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chats_type_idx ON public.chats USING btree (type);


--
-- Name: client_devices_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX client_devices_contact_id_idx ON public.client_devices USING btree (contact_id);


--
-- Name: client_devices_device_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX client_devices_device_key_key ON public.client_devices USING btree (device_key);


--
-- Name: client_devices_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX client_devices_token_key ON public.client_devices USING btree (token);


--
-- Name: comments_avito_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX comments_avito_message_id_key ON public.comments USING btree (avito_message_id);


--
-- Name: comments_max_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX comments_max_message_id_key ON public.comments USING btree (max_message_id);


--
-- Name: comments_taskId_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "comments_taskId_createdAt_idx" ON public.comments USING btree ("taskId", "createdAt");


--
-- Name: comments_taskId_pinned_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "comments_taskId_pinned_at_idx" ON public.comments USING btree ("taskId", pinned_at);


--
-- Name: comments_telegram_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX comments_telegram_message_id_key ON public.comments USING btree (telegram_message_id);


--
-- Name: comments_vk_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX comments_vk_message_id_key ON public.comments USING btree (vk_message_id);


--
-- Name: contact_access_directions_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_access_directions_key_key ON public.contact_access_directions USING btree (key);


--
-- Name: contact_accesses_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contact_accesses_contact_id_idx ON public.contact_accesses USING btree (contact_id);


--
-- Name: contact_custom_fields_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_custom_fields_key_key ON public.contact_custom_fields USING btree (key);


--
-- Name: contact_custom_values_contact_id_field_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_custom_values_contact_id_field_id_key ON public.contact_custom_values USING btree (contact_id, field_id);


--
-- Name: contact_data_groups_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_data_groups_key_key ON public.contact_data_groups USING btree (key);


--
-- Name: contact_projects_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contact_projects_contact_id_idx ON public.contact_projects USING btree (contact_id);


--
-- Name: contact_projects_contact_id_project_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_projects_contact_id_project_id_key ON public.contact_projects USING btree (contact_id, project_id);


--
-- Name: contact_projects_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contact_projects_project_id_idx ON public.contact_projects USING btree (project_id);


--
-- Name: contact_types_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_types_name_key ON public.contact_types USING btree (name);


--
-- Name: contact_wallets_contact_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_wallets_contact_id_key ON public.contact_wallets USING btree (contact_id);


--
-- Name: contacts_client_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contacts_client_key_key ON public.contacts USING btree (client_key);


--
-- Name: contacts_max_chat_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contacts_max_chat_id_key ON public.contacts USING btree (max_chat_id);


--
-- Name: contacts_onec_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contacts_onec_id_idx ON public.contacts USING btree (onec_id);


--
-- Name: contacts_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contacts_user_id_key ON public.contacts USING btree (user_id);


--
-- Name: contacts_vk_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contacts_vk_user_id_key ON public.contacts USING btree (vk_user_id);


--
-- Name: dashboard_metric_settings_user_id_metric_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX dashboard_metric_settings_user_id_metric_key_key ON public.dashboard_metric_settings USING btree (user_id, metric_key);


--
-- Name: device_types_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_types_key_key ON public.device_types USING btree (key);


--
-- Name: email_filter_logs_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_filter_logs_created_at_idx ON public.email_filter_logs USING btree (created_at);


--
-- Name: email_filters_sort_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_filters_sort_order_idx ON public.email_filters USING btree (sort_order);


--
-- Name: file_attachments_entityType_entityId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "file_attachments_entityType_entityId_idx" ON public.file_attachments USING btree ("entityType", "entityId");


--
-- Name: file_download_counts_tab_key_file_path_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX file_download_counts_tab_key_file_path_key ON public.file_download_counts USING btree (tab_key, file_path);


--
-- Name: file_share_links_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX file_share_links_token_key ON public.file_share_links USING btree (token);


--
-- Name: file_tab_settings_tab_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX file_tab_settings_tab_key_key ON public.file_tab_settings USING btree (tab_key);


--
-- Name: finance_documents_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_documents_contact_id_idx ON public.finance_documents USING btree (contact_id);


--
-- Name: finance_documents_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_documents_date_idx ON public.finance_documents USING btree (date);


--
-- Name: finance_documents_email_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finance_documents_email_message_id_key ON public.finance_documents USING btree (email_message_id);


--
-- Name: finance_documents_match_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_documents_match_status_idx ON public.finance_documents USING btree (match_status);


--
-- Name: finance_documents_task_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_documents_task_id_idx ON public.finance_documents USING btree (task_id);


--
-- Name: finance_documents_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX finance_documents_type_idx ON public.finance_documents USING btree (type);


--
-- Name: header_menu_links_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX header_menu_links_key_key ON public.header_menu_links USING btree (key);


--
-- Name: help_articles_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX help_articles_slug_key ON public.help_articles USING btree (slug);


--
-- Name: ip_access_rules_ip_address_list_type_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ip_access_rules_ip_address_list_type_key ON public.ip_access_rules USING btree (ip_address, list_type);


--
-- Name: ip_access_rules_list_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ip_access_rules_list_type_idx ON public.ip_access_rules USING btree (list_type);


--
-- Name: mail_accounts_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_accounts_user_id_idx ON public.mail_accounts USING btree (user_id);


--
-- Name: max_user_chats_chat_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX max_user_chats_chat_id_key ON public.max_user_chats USING btree (chat_id);


--
-- Name: menu_links_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX menu_links_key_key ON public.menu_links USING btree (key);


--
-- Name: news_authorId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "news_authorId_idx" ON public.news USING btree ("authorId");


--
-- Name: news_categories_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_categories_slug_key ON public.news_categories USING btree (slug);


--
-- Name: news_categoryId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "news_categoryId_idx" ON public.news USING btree ("categoryId");


--
-- Name: news_comments_news_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX news_comments_news_id_created_at_idx ON public.news_comments USING btree (news_id, created_at);


--
-- Name: news_external_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_external_id_key ON public.news USING btree (external_id);


--
-- Name: news_history_news_id_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "news_history_news_id_createdAt_idx" ON public.news_history USING btree (news_id, "createdAt");


--
-- Name: news_is_published_published_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX news_is_published_published_at_idx ON public.news USING btree (is_published, published_at);


--
-- Name: news_reactions_news_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_reactions_news_id_user_id_key ON public.news_reactions USING btree (news_id, user_id);


--
-- Name: news_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_slug_key ON public.news USING btree (slug);


--
-- Name: news_subcategories_slug_categoryId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "news_subcategories_slug_categoryId_key" ON public.news_subcategories USING btree (slug, "categoryId");


--
-- Name: news_subcategories_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_subcategories_slug_key ON public.news_subcategories USING btree (slug);


--
-- Name: news_tags_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_tags_name_key ON public.news_tags USING btree (name);


--
-- Name: news_tags_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX news_tags_slug_key ON public.news_tags USING btree (slug);


--
-- Name: news_views_news_id_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "news_views_news_id_createdAt_idx" ON public.news_views USING btree (news_id, "createdAt");


--
-- Name: notes_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notes_created_at_idx ON public.notes USING btree (created_at);


--
-- Name: notes_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notes_user_id_idx ON public.notes USING btree (user_id);


--
-- Name: notifications_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_created_at_idx ON public.notifications USING btree (created_at);


--
-- Name: notifications_user_id_read_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_id_read_at_idx ON public.notifications USING btree (user_id, read_at);


--
-- Name: ozon_posting_stock_posting_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ozon_posting_stock_posting_number_key ON public.ozon_posting_stock USING btree (posting_number);


--
-- Name: price_history_product_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX price_history_product_id_created_at_idx ON public.price_history USING btree (product_id, created_at);


--
-- Name: price_types_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX price_types_name_key ON public.price_types USING btree (name);


--
-- Name: product_categories_onec_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_categories_onec_id_key ON public.product_categories USING btree (onec_id);


--
-- Name: product_categories_parent_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_categories_parent_id_idx ON public.product_categories USING btree (parent_id);


--
-- Name: product_images_product_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_images_product_id_idx ON public.product_images USING btree (product_id);


--
-- Name: product_name_templates_sort_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_name_templates_sort_order_idx ON public.product_name_templates USING btree (sort_order);


--
-- Name: product_prices_product_id_price_type_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_prices_product_id_price_type_id_key ON public.product_prices USING btree (product_id, price_type_id);


--
-- Name: product_subscriptions_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_subscriptions_contact_id_idx ON public.product_subscriptions USING btree (contact_id);


--
-- Name: product_subscriptions_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_subscriptions_number_key ON public.product_subscriptions USING btree (number);


--
-- Name: product_subscriptions_product_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_subscriptions_product_id_idx ON public.product_subscriptions USING btree (product_id);


--
-- Name: products_article_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_article_key ON public.products USING btree (article);


--
-- Name: products_avito_item_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_avito_item_id_key ON public.products USING btree (avito_item_id);


--
-- Name: products_category_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_category_id_idx ON public.products USING btree (category_id);


--
-- Name: products_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_category_idx ON public.products USING btree (category);


--
-- Name: products_division_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_division_idx ON public.products USING btree (division);


--
-- Name: products_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_name_idx ON public.products USING btree (name);


--
-- Name: products_onec_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_onec_id_key ON public.products USING btree (onec_id);


--
-- Name: products_ozon_product_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_ozon_product_id_key ON public.products USING btree (ozon_product_id);


--
-- Name: products_sku_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_sku_key ON public.products USING btree (sku);


--
-- Name: products_vk_item_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_vk_item_id_key ON public.products USING btree (vk_item_id);


--
-- Name: products_woo_product_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_woo_product_id_key ON public.products USING btree (woo_product_id);


--
-- Name: products_yandex_market_offer_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX products_yandex_market_offer_id_key ON public.products USING btree (yandex_market_offer_id);


--
-- Name: project_users_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_users_project_id_idx ON public.project_users USING btree (project_id);


--
-- Name: project_users_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_users_user_id_idx ON public.project_users USING btree (user_id);


--
-- Name: project_users_user_id_project_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_users_user_id_project_id_key ON public.project_users USING btree (user_id, project_id);


--
-- Name: push_subscriptions_endpoint_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX push_subscriptions_endpoint_key ON public.push_subscriptions USING btree (endpoint);


--
-- Name: reminder_recipients_reminder_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reminder_recipients_reminder_id_user_id_key ON public.reminder_recipients USING btree (reminder_id, user_id);


--
-- Name: reminders_remind_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_remind_at_idx ON public.reminders USING btree (remind_at);


--
-- Name: reminders_task_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_task_id_idx ON public.reminders USING btree (task_id);


--
-- Name: reminders_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reminders_user_id_idx ON public.reminders USING btree (user_id);


--
-- Name: reservations_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reservations_number_key ON public.reservations USING btree (number);


--
-- Name: roles_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX roles_name_key ON public.roles USING btree (name);


--
-- Name: rss_sources_url_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX rss_sources_url_key ON public.rss_sources USING btree (url);


--
-- Name: sales_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sales_number_key ON public.sales USING btree (number);


--
-- Name: schedule_appointments_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_appointments_date_idx ON public.schedule_appointments USING btree (date);


--
-- Name: schedule_appointments_user_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_appointments_user_id_date_idx ON public.schedule_appointments USING btree (user_id, date);


--
-- Name: schedule_shift_templates_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_shift_templates_user_id_idx ON public.schedule_shift_templates USING btree (user_id);


--
-- Name: schedule_shifts_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_shifts_date_idx ON public.schedule_shifts USING btree (date);


--
-- Name: schedule_shifts_template_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_shifts_template_id_date_idx ON public.schedule_shifts USING btree (template_id, date);


--
-- Name: schedule_shifts_user_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_shifts_user_id_date_idx ON public.schedule_shifts USING btree (user_id, date);


--
-- Name: sms_messages_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_messages_contact_id_idx ON public.sms_messages USING btree (contact_id);


--
-- Name: sms_messages_from_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_messages_from_idx ON public.sms_messages USING btree ("from");


--
-- Name: sms_messages_received_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_messages_received_at_idx ON public.sms_messages USING btree (received_at);


--
-- Name: sms_messages_task_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_messages_task_id_idx ON public.sms_messages USING btree (task_id);


--
-- Name: statuses_auto_change_enabled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX statuses_auto_change_enabled_idx ON public.statuses USING btree (auto_change_enabled);


--
-- Name: statuses_entity_type_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX statuses_entity_type_name_key ON public.statuses USING btree (entity_type, name);


--
-- Name: statuses_entity_type_sort_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX statuses_entity_type_sort_order_idx ON public.statuses USING btree (entity_type, sort_order);


--
-- Name: stock_balances_product_id_warehouse_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX stock_balances_product_id_warehouse_id_key ON public.stock_balances USING btree (product_id, warehouse_id);


--
-- Name: stock_balances_warehouse_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_balances_warehouse_id_idx ON public.stock_balances USING btree (warehouse_id);


--
-- Name: stock_document_lines_document_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_document_lines_document_id_idx ON public.stock_document_lines USING btree (document_id);


--
-- Name: stock_document_lines_product_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_document_lines_product_id_idx ON public.stock_document_lines USING btree (product_id);


--
-- Name: stock_documents_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_documents_date_idx ON public.stock_documents USING btree (date);


--
-- Name: stock_documents_warehouse_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_documents_warehouse_id_idx ON public.stock_documents USING btree (warehouse_id);


--
-- Name: stock_movements_product_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_movements_product_id_date_idx ON public.stock_movements USING btree (product_id, date);


--
-- Name: stock_movements_warehouse_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX stock_movements_warehouse_id_date_idx ON public.stock_movements USING btree (warehouse_id, date);


--
-- Name: supplier_nomenclature_organization_article_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX supplier_nomenclature_organization_article_key ON public.supplier_nomenclature USING btree (organization, article);


--
-- Name: supplier_nomenclature_product_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX supplier_nomenclature_product_id_idx ON public.supplier_nomenclature USING btree (product_id);


--
-- Name: task_assignees_taskId_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_assignees_taskId_userId_idx" ON public.task_assignees USING btree ("taskId", "userId");


--
-- Name: task_assignees_taskId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "task_assignees_taskId_userId_key" ON public.task_assignees USING btree ("taskId", "userId");


--
-- Name: task_assignees_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_assignees_userId_idx" ON public.task_assignees USING btree ("userId");


--
-- Name: task_comment_read_states_task_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX task_comment_read_states_task_id_user_id_key ON public.task_comment_read_states USING btree (task_id, user_id);


--
-- Name: task_comment_read_states_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_comment_read_states_user_id_idx ON public.task_comment_read_states USING btree (user_id);


--
-- Name: task_curators_taskId_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_curators_taskId_userId_idx" ON public.task_curators USING btree ("taskId", "userId");


--
-- Name: task_curators_taskId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "task_curators_taskId_userId_key" ON public.task_curators USING btree ("taskId", "userId");


--
-- Name: task_curators_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_curators_userId_idx" ON public.task_curators USING btree ("userId");


--
-- Name: task_favorites_taskId_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_favorites_taskId_userId_idx" ON public.task_favorites USING btree ("taskId", "userId");


--
-- Name: task_favorites_taskId_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "task_favorites_taskId_userId_key" ON public.task_favorites USING btree ("taskId", "userId");


--
-- Name: task_favorites_userId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "task_favorites_userId_idx" ON public.task_favorites USING btree ("userId");


--
-- Name: task_history_task_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_history_task_id_created_at_idx ON public.task_history USING btree (task_id, created_at);


--
-- Name: task_transactions_task_id_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_transactions_task_id_date_idx ON public.task_transactions USING btree (task_id, date);


--
-- Name: tasks_contactId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "tasks_contactId_idx" ON public.tasks USING btree ("contactId");


--
-- Name: tasks_createdAt_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "tasks_createdAt_idx" ON public.tasks USING btree ("createdAt");


--
-- Name: tasks_creatorId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "tasks_creatorId_idx" ON public.tasks USING btree ("creatorId");


--
-- Name: tasks_emailMessageId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "tasks_emailMessageId_key" ON public.tasks USING btree ("emailMessageId");


--
-- Name: tasks_max_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tasks_max_message_id_key ON public.tasks USING btree (max_message_id);


--
-- Name: tasks_parent_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_parent_id_idx ON public.tasks USING btree (parent_id);


--
-- Name: tasks_price_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_price_idx ON public.tasks USING btree (price);


--
-- Name: tasks_projectId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "tasks_projectId_idx" ON public.tasks USING btree ("projectId");


--
-- Name: tasks_status_dueDate_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "tasks_status_dueDate_idx" ON public.tasks USING btree (status, "dueDate");


--
-- Name: tasks_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_status_idx ON public.tasks USING btree (status);


--
-- Name: tasks_telegram_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tasks_telegram_message_id_key ON public.tasks USING btree (telegram_message_id);


--
-- Name: tasks_ticket_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tasks_ticket_number_key ON public.tasks USING btree (ticket_number);


--
-- Name: tasks_vk_message_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tasks_vk_message_id_key ON public.tasks USING btree (vk_message_id);


--
-- Name: tasks_yandex_market_order_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tasks_yandex_market_order_id_key ON public.tasks USING btree (yandex_market_order_id);


--
-- Name: telegram_client_sessions_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX telegram_client_sessions_user_id_key ON public.telegram_client_sessions USING btree (user_id);


--
-- Name: telegram_user_chat_chat_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX telegram_user_chat_chat_id_key ON public.telegram_user_chat USING btree (chat_id);


--
-- Name: tenant_ticket_attachments_message_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tenant_ticket_attachments_message_id_idx ON public.tenant_ticket_attachments USING btree (message_id);


--
-- Name: tenant_ticket_attachments_ticket_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tenant_ticket_attachments_ticket_id_idx ON public.tenant_ticket_attachments USING btree (ticket_id);


--
-- Name: tenant_tickets_task_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tenant_tickets_task_id_idx ON public.tenant_tickets USING btree (task_id);


--
-- Name: tenants_db_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tenants_db_name_key ON public.tenants USING btree (db_name);


--
-- Name: tenants_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tenants_slug_key ON public.tenants USING btree (slug);


--
-- Name: tochka_acquiring_payments_order_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tochka_acquiring_payments_order_id_key ON public.tochka_acquiring_payments USING btree (order_id);


--
-- Name: users_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email);


--
-- Name: users_phone_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_phone_key ON public.users USING btree (phone);


--
-- Name: users_username_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_username_key ON public.users USING btree (username);


--
-- Name: variant_groups_main_product_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX variant_groups_main_product_id_key ON public.variant_groups USING btree (main_product_id);


--
-- Name: vitrine_favorite_groups_ownerId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "vitrine_favorite_groups_ownerId_idx" ON public.vitrine_favorite_groups USING btree ("ownerId");


--
-- Name: vitrine_favorite_groups_share_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX vitrine_favorite_groups_share_token_key ON public.vitrine_favorite_groups USING btree (share_token);


--
-- Name: vitrine_favorite_items_groupId_productId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "vitrine_favorite_items_groupId_productId_key" ON public.vitrine_favorite_items USING btree ("groupId", "productId");


--
-- Name: vitrine_favorite_items_productId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "vitrine_favorite_items_productId_idx" ON public.vitrine_favorite_items USING btree ("productId");


--
-- Name: vk_peer_state_group_id_peer_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX vk_peer_state_group_id_peer_id_key ON public.vk_peer_state USING btree (group_id, peer_id);


--
-- Name: wallet_transactions_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX wallet_transactions_contact_id_idx ON public.wallet_transactions USING btree (contact_id);


--
-- Name: web_calls_callee_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX web_calls_callee_id_created_at_idx ON public.web_calls USING btree (callee_id, created_at);


--
-- Name: web_calls_caller_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX web_calls_caller_id_created_at_idx ON public.web_calls USING btree (caller_id, created_at);


--
-- Name: web_calls_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX web_calls_status_idx ON public.web_calls USING btree (status);


--
-- Name: wordpress_orders_contact_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX wordpress_orders_contact_id_idx ON public.wordpress_orders USING btree (contact_id);


--
-- Name: wordpress_orders_deal_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX wordpress_orders_deal_id_idx ON public.wordpress_orders USING btree (deal_id);


--
-- Name: wordpress_orders_woo_order_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX wordpress_orders_woo_order_id_key ON public.wordpress_orders USING btree (woo_order_id);


--
-- Name: wordpress_products_product_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX wordpress_products_product_id_key ON public.wordpress_products USING btree (product_id);


--
-- Name: wordpress_products_woo_product_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX wordpress_products_woo_product_id_key ON public.wordpress_products USING btree (woo_product_id);


--
-- Name: _NewsToNewsTag _NewsToNewsTag_A_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."_NewsToNewsTag"
    ADD CONSTRAINT "_NewsToNewsTag_A_fkey" FOREIGN KEY ("A") REFERENCES public.news(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: _NewsToNewsTag _NewsToNewsTag_B_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."_NewsToNewsTag"
    ADD CONSTRAINT "_NewsToNewsTag_B_fkey" FOREIGN KEY ("B") REFERENCES public.news_tags(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: access_direction_fields access_direction_fields_direction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_direction_fields
    ADD CONSTRAINT access_direction_fields_direction_id_fkey FOREIGN KEY (direction_id) REFERENCES public.contact_access_directions(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: accounting_rules accounting_rules_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_rules
    ADD CONSTRAINT accounting_rules_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: activities activities_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activities
    ADD CONSTRAINT "activities_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: activities activities_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.activities
    ADD CONSTRAINT "activities_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: auto_reply_settings auto_reply_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auto_reply_settings
    ADD CONSTRAINT auto_reply_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: auto_reply_triggers auto_reply_triggers_settings_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auto_reply_triggers
    ADD CONSTRAINT auto_reply_triggers_settings_id_fkey FOREIGN KEY (settings_id) REFERENCES public.auto_reply_settings(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: call_conference_participants call_conference_participants_conference_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conference_participants
    ADD CONSTRAINT call_conference_participants_conference_id_fkey FOREIGN KEY (conference_id) REFERENCES public.call_conferences(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: call_conference_participants call_conference_participants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conference_participants
    ADD CONSTRAINT call_conference_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: call_conferences call_conferences_chat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conferences
    ADD CONSTRAINT call_conferences_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.chats(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: call_conferences call_conferences_host_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_conferences
    ADD CONSTRAINT call_conferences_host_id_fkey FOREIGN KEY (host_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: call_transcriptions call_transcriptions_call_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.call_transcriptions
    ADD CONSTRAINT call_transcriptions_call_id_fkey FOREIGN KEY (call_id) REFERENCES public.calls(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: calls calls_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calls
    ADD CONSTRAINT calls_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: calls calls_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calls
    ADD CONSTRAINT calls_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: cdek_shipments cdek_shipments_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cdek_shipments
    ADD CONSTRAINT cdek_shipments_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: cdek_shipments cdek_shipments_deal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cdek_shipments
    ADD CONSTRAINT cdek_shipments_deal_id_fkey FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: chat_members chat_members_chat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.chats(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_members chat_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_message_recipients chat_message_recipients_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_message_recipients
    ADD CONSTRAINT chat_message_recipients_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.chat_messages(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_message_recipients chat_message_recipients_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_message_recipients
    ADD CONSTRAINT chat_message_recipients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_messages chat_messages_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT "chat_messages_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: chat_messages chat_messages_chat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.chats(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_messages chat_messages_reply_to_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES public.chat_messages(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: chat_poll_options chat_poll_options_poll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_poll_options
    ADD CONSTRAINT chat_poll_options_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.chat_polls(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_poll_votes chat_poll_votes_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_poll_votes
    ADD CONSTRAINT chat_poll_votes_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.chat_poll_options(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_polls chat_polls_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_polls
    ADD CONSTRAINT chat_polls_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.chat_messages(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_reactions chat_reactions_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_reactions
    ADD CONSTRAINT chat_reactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.chat_messages(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chat_reactions chat_reactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_reactions
    ADD CONSTRAINT chat_reactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: chats chats_pinned_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_pinned_message_id_fkey FOREIGN KEY (pinned_message_id) REFERENCES public.chat_messages(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: client_devices client_devices_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_devices
    ADD CONSTRAINT client_devices_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: comments comments_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comments
    ADD CONSTRAINT "comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: comments comments_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comments
    ADD CONSTRAINT "comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contact_access_directions contact_access_directions_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_access_directions
    ADD CONSTRAINT contact_access_directions_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.contact_data_groups(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: contact_accesses contact_accesses_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_accesses
    ADD CONSTRAINT contact_accesses_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contact_custom_values contact_custom_values_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_custom_values
    ADD CONSTRAINT contact_custom_values_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contact_custom_values contact_custom_values_field_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_custom_values
    ADD CONSTRAINT contact_custom_values_field_id_fkey FOREIGN KEY (field_id) REFERENCES public.contact_custom_fields(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contact_projects contact_projects_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_projects
    ADD CONSTRAINT contact_projects_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contact_projects contact_projects_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_projects
    ADD CONSTRAINT contact_projects_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contacts contacts_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: contacts contacts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: dashboard_metric_settings dashboard_metric_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dashboard_metric_settings
    ADD CONSTRAINT dashboard_metric_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: deals deals_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deals
    ADD CONSTRAINT "deals_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: deals deals_projectId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deals
    ADD CONSTRAINT "deals_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: email_filter_logs email_filter_logs_filter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_filter_logs
    ADD CONSTRAINT email_filter_logs_filter_id_fkey FOREIGN KEY (filter_id) REFERENCES public.email_filters(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: email_filters email_filters_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_filters
    ADD CONSTRAINT email_filters_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: file_attachments file_attachments_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_attachments
    ADD CONSTRAINT "file_attachments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: finance_documents finance_documents_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_documents
    ADD CONSTRAINT finance_documents_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: finance_documents finance_documents_deal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_documents
    ADD CONSTRAINT finance_documents_deal_id_fkey FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: finance_documents finance_documents_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.finance_documents
    ADD CONSTRAINT finance_documents_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: handler_settings handler_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.handler_settings
    ADD CONSTRAINT handler_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: mail_accounts mail_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: max_settings max_settings_default_creator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.max_settings
    ADD CONSTRAINT max_settings_default_creator_id_fkey FOREIGN KEY (default_creator_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: max_user_chats max_user_chats_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.max_user_chats
    ADD CONSTRAINT max_user_chats_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: news news_authorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT "news_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: news news_categoryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT "news_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES public.news_categories(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: news_comments news_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_comments
    ADD CONSTRAINT news_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: news_comments news_comments_news_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_comments
    ADD CONSTRAINT news_comments_news_id_fkey FOREIGN KEY (news_id) REFERENCES public.news(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: news_history news_history_news_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_history
    ADD CONSTRAINT news_history_news_id_fkey FOREIGN KEY (news_id) REFERENCES public.news(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: news_reactions news_reactions_news_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_reactions
    ADD CONSTRAINT news_reactions_news_id_fkey FOREIGN KEY (news_id) REFERENCES public.news(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: news_reactions news_reactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_reactions
    ADD CONSTRAINT news_reactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: news_subcategories news_subcategories_categoryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_subcategories
    ADD CONSTRAINT "news_subcategories_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES public.news_categories(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: news news_subcategoryId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news
    ADD CONSTRAINT "news_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES public.news_subcategories(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: news_views news_views_news_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.news_views
    ADD CONSTRAINT news_views_news_id_fkey FOREIGN KEY (news_id) REFERENCES public.news(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: notes notes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: price_history price_history_price_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_price_type_id_fkey FOREIGN KEY (price_type_id) REFERENCES public.price_types(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: price_history price_history_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: price_history price_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_history
    ADD CONSTRAINT price_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: price_types price_types_base_price_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.price_types
    ADD CONSTRAINT price_types_base_price_type_id_fkey FOREIGN KEY (base_price_type_id) REFERENCES public.price_types(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: product_categories product_categories_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_categories
    ADD CONSTRAINT product_categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.product_categories(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: product_images product_images_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_prices product_prices_price_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_prices
    ADD CONSTRAINT product_prices_price_type_id_fkey FOREIGN KEY (price_type_id) REFERENCES public.price_types(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_prices product_prices_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_prices
    ADD CONSTRAINT product_prices_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_subscriptions product_subscriptions_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_subscriptions
    ADD CONSTRAINT product_subscriptions_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: product_subscriptions product_subscriptions_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_subscriptions
    ADD CONSTRAINT product_subscriptions_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_subscriptions product_subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_subscriptions
    ADD CONSTRAINT product_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: products products_analog_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_analog_group_id_fkey FOREIGN KEY (analog_group_id) REFERENCES public.product_analog_groups(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: products products_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.product_categories(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: products products_variant_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_variant_group_id_fkey FOREIGN KEY (variant_group_id) REFERENCES public.variant_groups(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: project_users project_users_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_users
    ADD CONSTRAINT project_users_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: project_users project_users_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_users
    ADD CONSTRAINT project_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: projects projects_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: push_subscriptions push_subscriptions_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT "push_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: reminder_recipients reminder_recipients_reminder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminder_recipients
    ADD CONSTRAINT reminder_recipients_reminder_id_fkey FOREIGN KEY (reminder_id) REFERENCES public.reminders(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: reminder_recipients reminder_recipients_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminder_recipients
    ADD CONSTRAINT reminder_recipients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: reminders reminders_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_status_id_fkey FOREIGN KEY (status_id) REFERENCES public.statuses(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: reminders reminders_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: reminders reminders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminders
    ADD CONSTRAINT reminders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: reservation_items reservation_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_items
    ADD CONSTRAINT reservation_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: reservation_items reservation_items_reservation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_items
    ADD CONSTRAINT reservation_items_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES public.reservations(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: reservations reservations_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: reservations reservations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: reservations reservations_warehouse_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: rss_sources rss_sources_settings_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rss_sources
    ADD CONSTRAINT rss_sources_settings_id_fkey FOREIGN KEY (settings_id) REFERENCES public.rss_settings(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: sale_items sale_items_productId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT "sale_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: sale_items sale_items_saleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT "sale_items_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES public.sales(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: sales sales_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT "sales_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: sales sales_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT "sales_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: sales sales_warehouseId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT "sales_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES public.warehouses(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: schedule_appointments schedule_appointments_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_appointments
    ADD CONSTRAINT schedule_appointments_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: schedule_appointments schedule_appointments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_appointments
    ADD CONSTRAINT schedule_appointments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule_shift_templates schedule_shift_templates_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shift_templates
    ADD CONSTRAINT schedule_shift_templates_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.schedule_rooms(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule_shift_templates schedule_shift_templates_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shift_templates
    ADD CONSTRAINT schedule_shift_templates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule_shifts schedule_shifts_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shifts
    ADD CONSTRAINT schedule_shifts_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.schedule_rooms(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule_shifts schedule_shifts_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shifts
    ADD CONSTRAINT schedule_shifts_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.schedule_shift_templates(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: schedule_shifts schedule_shifts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_shifts
    ADD CONSTRAINT schedule_shifts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: sms_messages sms_messages_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: sms_messages sms_messages_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: statuses statuses_auto_change_to_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statuses
    ADD CONSTRAINT statuses_auto_change_to_status_id_fkey FOREIGN KEY (auto_change_to_status_id) REFERENCES public.statuses(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: stock_balances stock_balances_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_balances
    ADD CONSTRAINT stock_balances_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_balances stock_balances_warehouse_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_balances
    ADD CONSTRAINT stock_balances_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_document_lines stock_document_lines_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_document_lines
    ADD CONSTRAINT stock_document_lines_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.stock_documents(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_document_lines stock_document_lines_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_document_lines
    ADD CONSTRAINT stock_document_lines_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_documents stock_documents_warehouse_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_documents
    ADD CONSTRAINT stock_documents_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_movements stock_movements_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: stock_movements stock_movements_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: stock_movements stock_movements_warehouse_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: supplier_nomenclature supplier_nomenclature_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.supplier_nomenclature
    ADD CONSTRAINT supplier_nomenclature_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_assignees task_assignees_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_assignees
    ADD CONSTRAINT "task_assignees_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_assignees task_assignees_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_assignees
    ADD CONSTRAINT "task_assignees_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_comment_read_states task_comment_read_states_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comment_read_states
    ADD CONSTRAINT task_comment_read_states_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_comment_read_states task_comment_read_states_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comment_read_states
    ADD CONSTRAINT task_comment_read_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_curators task_curators_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_curators
    ADD CONSTRAINT "task_curators_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_curators task_curators_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_curators
    ADD CONSTRAINT "task_curators_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_favorites task_favorites_taskId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_favorites
    ADD CONSTRAINT "task_favorites_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_favorites task_favorites_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_favorites
    ADD CONSTRAINT "task_favorites_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_history task_history_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_history
    ADD CONSTRAINT task_history_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: task_history task_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_history
    ADD CONSTRAINT task_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: task_transactions task_transactions_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_transactions
    ADD CONSTRAINT task_transactions_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: tasks tasks_contactId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tasks tasks_creatorId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: tasks tasks_dealId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES public.deals(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tasks tasks_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.tasks(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tasks tasks_projectId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tasks tasks_support_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_support_owner_id_fkey FOREIGN KEY (support_owner_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: telegram_settings telegram_settings_default_creator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_settings
    ADD CONSTRAINT telegram_settings_default_creator_id_fkey FOREIGN KEY (default_creator_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: telegram_settings telegram_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_settings
    ADD CONSTRAINT telegram_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: telegram_user_chat telegram_user_chat_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telegram_user_chat
    ADD CONSTRAINT telegram_user_chat_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: telephony_settings telephony_settings_default_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telephony_settings
    ADD CONSTRAINT telephony_settings_default_user_id_fkey FOREIGN KEY (default_user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tenant_ticket_attachments tenant_ticket_attachments_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_ticket_attachments
    ADD CONSTRAINT tenant_ticket_attachments_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.tenant_ticket_messages(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: tenant_ticket_attachments tenant_ticket_attachments_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_ticket_attachments
    ADD CONSTRAINT tenant_ticket_attachments_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.tenant_tickets(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: tenant_ticket_messages tenant_ticket_messages_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_ticket_messages
    ADD CONSTRAINT tenant_ticket_messages_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.tenant_tickets(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: tochka_acquiring_payments tochka_acquiring_payments_sale_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tochka_acquiring_payments
    ADD CONSTRAINT tochka_acquiring_payments_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tochka_acquiring_payments tochka_acquiring_payments_subscription_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tochka_acquiring_payments
    ADD CONSTRAINT tochka_acquiring_payments_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.product_subscriptions(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: users users_roleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT "users_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES public.roles(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: variant_groups variant_groups_main_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.variant_groups
    ADD CONSTRAINT variant_groups_main_product_id_fkey FOREIGN KEY (main_product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: vitrine_favorite_groups vitrine_favorite_groups_ownerId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vitrine_favorite_groups
    ADD CONSTRAINT "vitrine_favorite_groups_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: vitrine_favorite_items vitrine_favorite_items_groupId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vitrine_favorite_items
    ADD CONSTRAINT "vitrine_favorite_items_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES public.vitrine_favorite_groups(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: vitrine_favorite_items vitrine_favorite_items_productId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vitrine_favorite_items
    ADD CONSTRAINT "vitrine_favorite_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: vk_community_settings vk_community_settings_default_creator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_community_settings
    ADD CONSTRAINT vk_community_settings_default_creator_id_fkey FOREIGN KEY (default_creator_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: vk_community_settings vk_community_settings_default_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vk_community_settings
    ADD CONSTRAINT vk_community_settings_default_project_id_fkey FOREIGN KEY (default_project_id) REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: web_calls web_calls_callee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_calls
    ADD CONSTRAINT web_calls_callee_id_fkey FOREIGN KEY (callee_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: web_calls web_calls_caller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_calls
    ADD CONSTRAINT web_calls_caller_id_fkey FOREIGN KEY (caller_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: wordpress_orders wordpress_orders_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_orders
    ADD CONSTRAINT wordpress_orders_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: wordpress_orders wordpress_orders_deal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_orders
    ADD CONSTRAINT wordpress_orders_deal_id_fkey FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: wordpress_products wordpress_products_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wordpress_products
    ADD CONSTRAINT wordpress_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15
-- Dumped by pg_dump version 16.15

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: _prisma_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public._prisma_migrations VALUES ('54365dde-0d55-4e14-88b2-fcd316f57898', '60b90436a132029259c3c264075eca64dfdc01145f9d83004b683fb28590e7b9', '2026-12-25 17:26:03.078453+00', '1796939196000_platform_comments', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('dbffb1db-3bcd-40c4-96e1-1f81ba1c8b67', '7111e9ee5be440013341be7db6c23462007c0e35e5b8616388e35002061c7d43', '2026-12-25 17:26:03.078453+00', '20250829130000_add_pskovline_balance', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('1d72d974-791f-476b-9d12-9531418a378e', '587c9548ba5a5f2dbd9d257606a62afba85afe7a05ca0f49fa7ed1d484cb7397', '2026-12-25 17:26:03.078453+00', '20250829132200_add_pskovline_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d0124d1c-f5bc-47c8-a7e1-26d52c7a2484', '23fee488728b3e9bf81d5b08c3476b79713ac77bcb7587e60808798b623bbb2d', '2026-12-25 17:26:03.078453+00', '20250829140000_add_pskovline_account2', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a5087c6e-13cf-4669-90e8-a3a9d8c61c08', '42f8fc283457bf8cc9fe9bce7d0a3ebda0f5325e3e7f1ca3a3e3aadd8dc95e80', '2026-12-25 17:26:03.078453+00', '20250831_add_task_finances', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e9358fdc-3b63-4345-96bf-85fa676e8c2c', '83790efa03cea011af990a8ab55c4c16632f9cfd314c262a6caf388d530ed15b', '2026-12-25 17:26:03.078453+00', '20250831_add_vk_comment', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('69b3005e-4d36-4047-abad-3560f74a3331', '0f5943e98192d6ce0d2781b1d5f8cb8ccfba9d996f0bf8b438a956f1b3959c80', '2026-12-25 17:26:03.078453+00', '20250831_add_vk_group', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c11f1fa1-ff1b-4e2f-ac47-62219be75e7e', 'cc4f2669c58ed9cc43b5a55028c81f22a9dc91e91fe51fdffcce4b8416955a04', '2026-12-25 17:26:03.078453+00', '20250904235500_add_telegram', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3e02d396-c137-4696-a5d1-04291bd97e75', '8961fb3f58b2de2c6f88de5ac1e410662fe9a3181cfb7b7c5331b6f05ed10f7d', '2026-12-25 17:26:03.078453+00', '20250905_enable_push_default', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('779ce3e1-6252-4655-a54f-f2facd64435e', '5b9d38a5e642da78b3a9758339291b533cd09e254cb6ff1a35d73034c76e07ad', '2026-12-25 17:26:03.078453+00', '20250906_add_is_visible_to_contact_types', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0dbb7783-7ca8-4b68-91db-dd05d18744a8', '43e538a62ff509e4f764b41ca0172d0f9d76e51faaaed863bab5c7eb16c221c5', '2026-12-25 17:26:03.078453+00', '20260823224514_init', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('30ddde06-ab78-45f5-8978-1a9da5eba9d7', 'c6b03e4d7af6f0d95ebb6cb6a53d402aedf763e1826ce0389e6c7dc87f030596', '2026-12-25 17:26:03.078453+00', '20260824000000_add_roles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('23e5bf12-f0ce-41d4-9a16-9e9968e3b5bc', '75b7a317b567d93902bbb064ad6d5c29a706f62c01dcc7a76fa4dfa2e71fc8c5', '2026-12-25 17:26:03.078453+00', '20260824150825_multi_assignee', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3dd593a9-faf1-4430-a697-c4baceae1168', '7fcecefef0445e6221b9707736fdf9b933f073f8cc9d303eb967f4ecf1616fb1', '2026-12-25 17:26:03.078453+00', '20260824162843_push_notifications', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('befddd75-d6b5-45c1-b2b2-633035a1c811', '01bd3f5dc826fb6a72823fd2f21a28e9a878875efafb74345526afa39cd5ea95', '2026-12-25 17:26:03.078453+00', '20260824230000_add_email_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c974c45c-4fde-44b8-a114-48ba8967da22', 'b4b9013e9166e6333b4efe0950f9ab0f0110cc31fca31a4ba46470d00c339ec3', '2026-12-25 17:26:03.078453+00', '20260824235000_add_email_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e2e3e91b-2f74-4b7c-bbd0-d0232cf7342e', '5a7843b7d519e39228bef1e98ae1785800293afc159be43751c6fd10cfaa90cf', '2026-12-25 17:26:03.078453+00', '20260824240000_add_email_tls_options', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a72bfc89-e388-4aa0-9559-f70ede8b9019', '436da7eceea50d6dfa9a1b3af022835a1244fd240c15f717692b62331525c371', '2026-12-25 17:26:03.078453+00', '20260824241000_add_require_tls', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8381d2db-bc2f-4fa4-9251-b6bdcbe1975b', '698f28d22c3e1c05c60a2bd55daa5b9bc690ddfeac75adb57a1333454b9dac04', '2026-12-25 17:26:03.078453+00', '20260825044300_add_chat_message', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('1041bad9-384d-4416-8bb2-0c4821b006f5', 'ea8ccf13bda918e2c4ad3f9d3d4236b6206d2e31d2825ec676d4b7547b52b39f', '2026-12-25 17:26:03.078453+00', '20260825060000_add_file_attachments', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('163dafcb-49a7-459c-833e-190ae350c3ab', '9c15195a44f3d00de61433a0078eddc115bcf5f03154c809e990afa39c5f61e6', '2026-12-25 17:26:03.078453+00', '20260825070000_add_hide_completed_tasks', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cdb0c1f1-da2d-421f-879a-6dd7c458a8ea', '279f8a2df02e31cd5c0610abd6e164e7d89682cdff221c752dd9f1788d477970', '2026-12-25 17:26:03.078453+00', '20260825080000_add_dark_theme', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7e8e4296-fa40-4ce5-a494-e645950eaf38', '0d12901a907049f1bf75f876c20aabdc90b3f22c7418e3bd25c90de5583d75dc', '2026-12-25 17:26:03.078453+00', '20260826000000_add_telephony', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ea5cee99-ebd5-4145-9613-eb2253db4fa8', '6d7b01e72d66ab4337b1bee50c1c642d6a5d139a857a0bec021561758a23cfed', '2026-12-25 17:26:03.078453+00', '20260827110000_add_parent_id', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c419b3bb-60a4-4512-90ba-037d7d4866a8', '892eb02357dfa10a8d4deb9929a301d3d595f0a6917a1aa403b9323cf5b9ecf5', '2026-12-25 17:26:03.078453+00', '20260827160000_add_role_pages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b4caaabd-89a3-4a30-b456-9911e8591c6c', '330755a7c53b2d5b8bfd007c4886b365c6da50004a8700ee16d9cacab0f7cd3a', '2026-12-25 17:26:03.078453+00', '20260827170000_add_notifications', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d9010451-623f-463b-addf-0e84154b86e7', '6e693f46bc0ba2827aedfdbb1edeb15ee3c5d13bd8e9bcafecd15b180b35f905', '2026-12-25 17:26:03.078453+00', '20260827180000_add_statuses', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('99c4b3a7-f8dd-4c21-88c4-b2ec99ac0737', '64ef5f52cb0deb10d3f9c1b85ce431de9cb5cb99b106f6bf5325839e1c8e7538', '2026-12-25 17:26:03.078453+00', '20260827190000_add_role_assignable', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('430b65c5-ece6-4359-b0ba-139185fe84a1', '45e791942061fc8119a79872a72c4adb4c1c9d1e690850a3423bb753a453d911', '2026-12-25 17:26:03.078453+00', '20260828080000_add_user_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b4013387-a794-49dc-9a18-cbd719628f71', '50351158d49d8a2730581770dbb6f0ce1673a632911ecbf3a02d607ad803b9c2', '2026-12-25 17:26:03.078453+00', '20260828230000_add_chat_reactions_reply_recipient', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('55f235b6-ff4e-4eed-89c7-61b3b307fb3f', 'e758b36fdd3caa2a985e78dbd7458b303d3045ecba0ad5939dde31cfdb1f7fc5', '2026-12-25 17:26:03.078453+00', '20260829055849_add_news_system', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('fa6be64c-093f-4f8e-b1e3-d7740f820a19', '628aaf22d19a95e5369143245069fe06d0afc2d2451cfb4a0570c993a60c8f84', '2026-12-25 17:26:03.078453+00', '20260829062302_add_news_to_allowed_pages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('13a78a46-3413-44b8-a369-9b61a5fe0f32', '069b3abac849b3dfc9158bea587f1a415cfe9bc525542cba66677c209193058f', '2026-12-25 17:26:03.078453+00', '20260830110000_add_task_history', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('59bc3992-bb93-43e6-b901-4cf76d80e052', 'fbd68687a10b48471e98f1e13c02ccd4677bbf0d6590102c3ac8dd51a3f0bc28', '2026-12-25 17:26:03.078453+00', '20260830143200_add_status_is_active', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('07bc0aef-f180-4c8e-b963-0e5cad0ba149', 'af4c4b08f7cae5decc195f5f7b47aa80612257960595cdfbffff0e57b8b9b53a', '2026-12-25 17:26:03.078453+00', '20260830210000_add_task_curator', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b4dcbfe8-721e-4758-ba76-ed231c40adb3', 'a2a214676389d2e838aad867d990cad20a2134a4ae17d4f1e116f7e5c80a386b', '2026-12-25 17:26:03.078453+00', '20260830230500_add_can_be_curator', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ecb0ac67-a4bd-4420-bb1c-a87d22289412', 'cbba941d9416672adf1fb1ab3ff32499455c7590e7da33fd5f74869f4849935a', '2026-12-25 17:26:03.078453+00', '20260901_add_is_internal', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('50c9a4ee-9b70-4583-9e91-7b237d53775b', 'e5acb310cef2af41764115026ded46d889e0a1ef09d070682e14d512d5616dfd', '2026-12-25 17:26:03.078453+00', '20260901_add_notification_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6f50620c-8729-4dfc-ba89-a1449b765551', 'e065ac1827d1d0ce745b0becb455c7e0f94f57f35aeb5e9138819f1cbfcfb303', '2026-12-25 17:26:03.078453+00', '20260901_add_ticket_number', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9498d401-ce9f-481e-8407-5ae13cffc417', 'b3e189758c2580dea0f22067d05d1820b6f5010ebe823b6a6791adbc156f3874', '2026-12-25 17:26:03.078453+00', '20260901_add_vk_callback_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ac49a752-3019-435d-bc1b-bf7407d6e06c', 'd7547c33529ac7693008f1aac05aea38ef39655f0058be62d7443f3efcdcbf09', '2026-12-25 17:26:03.078453+00', '20260902_121800_add_contact_max_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('134a708f-7e8b-46b3-84d6-a6fa25858204', '6c4e2bcadd92144c1879c261c6cbace71b04da382c2c85a858ab021900cba75b', '2026-12-25 17:26:03.078453+00', '20260902_160000_add_role_notifications', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e331f79e-9ac8-4e30-9aae-0368a45052b5', 'e27d1ea392368587f51c3c381738fdc2991db9e03d1876ed1c7648bf4cbd3b6c', '2026-12-25 17:26:03.078453+00', '20260903050000_novofon_full_integration', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('91d41181-9e99-4d16-ab25-8bdd375ba20a', '0879f6c7b4f5e3235c10a125946fe39e52f03898c11cbb66309ccc152286eab9', '2026-12-25 17:26:03.078453+00', '20260903_010000_add_is_locked', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('701da8cd-a152-4ae5-8509-a58703be0477', '933903f2ee0e6bc7c8f5581eff8e18a86e9569c7fcb1066fa338653e2da65b76', '2026-12-25 17:26:03.078453+00', '20260905_add_contact_project_relation', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('007213a8-30e1-43d6-8dcb-3ccb8377c882', 'be4b115ed005811c8b30b033871795fcc5d3c92e9e2ab6e20067e7dc4f427aaf', '2026-12-25 17:26:03.078453+00', '20260906_add_file_tab_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cfc06d3e-9515-4335-8715-779c187b2cfd', 'c28da3569520b01bf84e5fcb69b18a6a00c24ddbea04b058145c38ad0ce22b9f', '2026-12-25 17:26:03.078453+00', '20260907_add_path_to_file_tab_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6e5a7356-cdbf-40c8-8301-9afae73bad16', '699d2f9c5ebe660ed408b341ceb5315835bb788c151d530e8a803766e60dbada', '2026-12-25 17:26:03.078453+00', '20260908120000_add_reminders', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ec35e228-8b0d-4354-852a-d6c638634acc', 'f648ead8414ec5eea5d150b697a9039591bcf69fb6e14a1cc6e656192bb739fc', '2026-12-25 17:26:03.078453+00', '20260909093000_shared_reminders', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('790a91a5-eb83-467a-a32a-968a45c9aaee', '2b0ebd34bb79f2d289d16e75a10abdb458a4f18d2e55557e52690dac75b0aaab', '2026-12-25 17:26:03.078453+00', '20260909180000_yandex_task_address', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('87acdb49-4f6a-41ba-8cdf-78109ba8b89c', 'bc338045acbfaa64d3cc4b3da914e6f534f7e555d1adfcfd40c5ad9a3b9da9ae', '2026-12-25 17:26:03.078453+00', '20260910_add_products', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8d77a65d-d48c-4d8f-a3c9-a7fa89f85ddc', 'ca8111c015192099a34163d59deb2e56ba20bd65a61587c690fe3a8319c12107', '2026-12-25 17:26:03.078453+00', '20260910_product_images', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('36be9581-c90e-4831-aba2-4536431cc2b5', '4a10ab0607d6a691c354b782888b5be6e72f2d4e47d564fc891dae0649d6aedd', '2026-12-25 17:26:03.078453+00', '20260910_sms_tasks', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('89484744-ed1e-4640-8a57-1841388b3693', '35377385b7eca837ddf237d5f7929cfbb5587614bab1e261f6581cd064bbf557', '2026-12-25 17:26:03.078453+00', '20260910_vk_market_oauth', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a7fc016c-dcf8-4f4f-93ed-0fa8df61585e', '86a4996891379230f61045c51b44ac2415a588f02d704a369da98df1034c3fb4', '2026-12-25 17:26:03.078453+00', '20260910_vk_market_token', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5bcc18ee-bf8a-45cd-8ee6-d8b881573783', 'f16fe9f045a962a2655078246adc19668af64d979d2fe8f1b8200efae2200197', '2026-12-25 17:26:03.078453+00', '20260910_vk_sync', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7517c041-0042-4af7-8f9d-1189a836b2c0', '8ebf610f1626d845e827f808c1999fe47b71412f3e758caeb2039f2e2c94868d', '2026-12-25 17:26:03.078453+00', '20260911000000_add_branding', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bbff2a98-bdd8-45dd-9bcc-a7e559769e71', '4a2869b814e75e598e446e28b376831c29520c1dcf91802a7a7d19d00a816db2', '2026-12-25 17:26:03.078453+00', '20260911_add_beget_partner', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7a509e19-e4f3-4c8c-9bda-219a1515b194', 'bc90286187e91638fd94fd32f06eda7450524c5a3dcb191f1d6bedf343a1d500', '2026-12-25 17:26:03.078453+00', '20260911_add_beget_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f907a73b-7eaa-4ea7-8e21-78bb6318e5d3', '6a64b2ffc2db182ec2f9b7d77efe638ddf16c5b79fa987a371ec450f3f6e67f6', '2026-12-25 17:26:03.078453+00', '20260911_add_beget_update_time', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bc0298b7-edbb-447b-aa6e-f7ef026bbf44', '595fdebedbe4ed9357fb761cfee5f88c6c60f8af51733c55a7c2022e2f42fa84', '2026-12-25 17:26:03.078453+00', '20260911_add_pskovline_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('61162495-78d6-4547-bff1-103689d2bb50', 'fefc9a3714b69af4e190bfd60226456a2dc26f8eb0b81a7d8a99269e937f9fae', '2026-12-25 17:26:03.078453+00', '20260911_add_tochka_interval', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('2768cc17-a5b6-49bb-bb8b-35bd09d50e20', '3b9db3d10edf984ed8a6388d24fb32729752168a8244f39153e84c54613d96f1', '2026-12-25 17:26:03.078453+00', '20260911_add_user_task_defaults', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ea962272-ff29-4199-818b-e5888a5a766f', '2a64a0ea8e4ab8e9517faf7ab973c7cbecef9566886eaa51213c2eccee493fbf', '2026-12-25 17:26:03.078453+00', '20260912012100_telegram_user_chat', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b8b06709-5506-4b02-9838-9a0bbae6d758', 'aefb32bb85eb61cb108ea35f00d2f5207e0f35b215998378686d443542c31075', '2026-12-25 17:26:03.078453+00', '20260912120000_add_handler_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('caa5f0ec-8770-4f6a-b298-fae63da373f6', '65e5c38afbe054d24b807b9678b9001a82a697f415eb9b0f1a4b4ee537bca04b', '2026-12-25 17:26:03.078453+00', '20260912130000_add_auto_reply', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4be3f9d0-a109-4b5f-8632-ea24b0744203', '94cb9360da2a65ce18aa6cecf1edf9ad71719999e7b5ee71d56f319a3fe09d57', '2026-12-25 17:26:03.078453+00', '20260912140000_add_auto_replier', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c9c5d718-1f0d-44f5-a554-973b1dd62607', 'b5ccaaeea097038dc5fc37d15aff941cff6fcc5ddb991cb6cfacadd0d8c340e4', '2026-12-25 17:26:03.078453+00', '20260912150000_add_vk_profile_url', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('275465f5-a625-4f62-b06a-f1a6fcba66d5', 'fff3780f37bb317a6221e523176145f91c44271036b92e3f2d7a6d6045d1fcd4', '2026-12-25 17:26:03.078453+00', '20260913010000_add_dark_logo_accent_color', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('20550e50-e7ac-47a5-a191-34739f004064', '218b2108febed948fd21ea6bb56077c0f781c4a45b08e6382a738bfb512a9cc6', '2026-12-25 17:26:03.078453+00', '20260913_add_onec_entity_sync', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('1f4dfa9e-0577-479d-8819-3f9879024b56', 'f0e16170ed330f94f6e0184977c5de5603f56e084e485dc2377afb6ef3ca0c9e', '2026-12-25 17:26:03.078453+00', '20260913_add_onec_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('123f19f5-1a17-4a7a-993b-95fd016686aa', 'caf7923092af57522cce52b5aaa30f5b8144c7e1c0789bd019e76d1cc90fa487', '2026-12-25 17:26:03.078453+00', '20260914000000_product_categories', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('24316f4f-2861-4c1a-a2aa-ae556082b40a', '4f2bbd7fcbfc3c169ef46af0715ffe65f17d8367635e21d21cb30b0a0eb08070', '2026-12-25 17:26:03.078453+00', '20260914_add_email_filters', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5f7aa9b8-0e27-49e5-8fae-1c46235585d9', '73c2ab25301fb76aaf55560d33d3d8689b74cbb73a43ed2c627686975e84eea9', '2026-12-25 17:26:03.078453+00', '20260914_add_news_cover_branding', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4f1e70da-2b82-4219-a911-7dfc06d8c495', '9a924442913ecc9cd179977a131f2c9e2284ce1a8e687bee2be791fe3022cbb8', '2026-12-25 17:26:03.078453+00', '20260914_add_news_permissions_roles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4db29aec-f9a6-46f3-b6b7-01f62ec69171', '0d4116dbdcb17c4b0698f1bfdb0172586655902b10e833aaea24c16944d2d37a', '2026-12-25 17:26:03.078453+00', '20260914_add_news_reactions_comments', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('eae7df76-e1f6-47de-8d97-7e908d5ad0fb', 'edc50c074e5dfc4322371aa9bb8362fe9208f579e0ff57084a9391bb218043de', '2026-12-25 17:26:03.078453+00', '20260914_add_pinned_to_home_news', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('543a120f-a4f6-4bf3-82c9-e9215c25101e', '3bc67167fb7c3e0e5714d93f3a8564bcc00a5cfcd43de6102939219cf50b60ca', '2026-12-25 17:26:03.078453+00', '20260914_add_show_finances_tab_to_roles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7c48724c-7124-4ba8-bbdf-691843f86fa4', '1d258b4315e42a1f3e975fbb75460d0a269697811c4fb5bf0358a21baeb06097', '2026-12-25 17:26:03.078453+00', '20260914_add_task_status_permissions_to_roles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('28a55726-2e14-48aa-99d0-bf1b40f42a9b', '1e73f691952dd99221f214920bdd45c4e1a85e4d2cd9ea53d0826a5cd553028a', '2026-12-25 17:26:03.078453+00', '20260914_remove_ai_assistant', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d1f8d62b-560a-4fc5-bee8-8562fae51d49', '6a98411cb84c88769b193d227e29688ee28d2ce94f8a484c6fc4a2f65cc41dfd', '2026-12-25 17:26:03.078453+00', '20260915_add_email_filter_spam', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('97007ff2-757f-4a70-9f82-3857da80f27c', '05c85e9ccf8d783e067d9f995d2b17a0362202bfd87cffadb14f2fb55a4c3103', '2026-12-25 17:26:03.078453+00', '20260915_add_email_parse_rules', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5c430f1c-1e63-48ef-8eca-66dd2f2264d0', '299353e2793faffe793fea9fa569222d5b2e7ded896b3d7bcfbde1f80a51f5d2', '2026-12-25 17:26:03.078453+00', '20260915_add_onec_kind_folder', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0246d24f-c9b7-4ef0-aa4a-6f3abc7d678b', 'e1d7864a7cc66535e9eb40fc9fa02fb26e38d32553939d472756314f3e7fb835', '2026-12-25 17:26:03.078453+00', '20260915_add_product_on_vitrine', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('49c51dfb-f6eb-42ee-a124-9136bb1d506e', '06dcd2aee44aa782a41f392c0b5f797585ac4407a579e23bb82da667ace8a1d0', '2026-12-25 17:26:03.078453+00', '20260915_add_role_can_handle_spam', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e43c5bd3-665b-49f9-90b5-9a155835e574', '1becb4e78a6b5706f850e483f62ccd60444f1f0f274fa44558e4f218ba3a8677', '2026-12-25 17:26:03.078453+00', '20260915_add_splash_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('71d73e22-8a39-4412-981c-beb8c43aa542', 'b1de575b6da218f470a4fca3a829c6217c55cc65750a951edb8a23c91727bad8', '2026-12-25 17:26:03.078453+00', '20260915_add_web_calls', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b733d99b-d66d-463c-84b6-e7ab802cdf68', '8685bf361229684cf08bbc036e0654b732cdbad32e7ebcf8ce0289f2978672e6', '2026-12-25 17:26:03.078453+00', '20260916152000_add_stock_access', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8f166dcd-347e-4da1-ba8a-bd0784d7ad18', '449d50921506e3b44ef7c36b6004d39202f1828fb3ea670522f79ba763ea7297', '2026-12-25 17:26:03.078453+00', '20260916174500_add_user_mobile_nav', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('27314446-9ce3-464b-972c-a0d5df0f84d6', 'c0e609033c6701bdeb592b1588caa2fee4925eaaa80c7e24765db46e2ba64b95', '2026-12-25 17:26:03.078453+00', '20260916195500_add_price_catalog_flags', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('dd7a744d-5ec1-47ff-82ff-106d5b2b7418', 'cfe703bbfcdca175224c408434f39c230475dbcf9966dcdf8aef9c268446b4db', '2026-12-25 17:26:03.078453+00', '20260916232000_add_contact_type_catalog_flags', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('61a3b7c4-8c5f-46e5-94c8-5ae222630c0c', '0f7aa4bd4a1bcb73123f32c2e6811943c0ba6a407448c1ffbf45353f1bb4dac8', '2026-12-25 17:26:03.078453+00', '20260917100000_vpn_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('816a2efb-736a-4a08-ae5c-eee0d074e1f4', '451b3c219dee33184de6b1460b11dba858e8d3b7a63c4b48dcfdf1124732c51a', '2026-12-25 17:26:03.078453+00', '20260918_add_dashboard_metric_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8bc07bbf-b40f-41e3-aa1f-ed7f1fd2eb88', '9b959d89be597e2cd3ab3afa1f7b083ac69bf74ef224cb83c9822a560728465e', '2026-12-25 17:26:03.078453+00', '20260918_project_users', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('1ae3015e-bf13-4b40-b9eb-7d24644e9b61', '2b2b823557b9b51afdc168a934915bbacb16a3e97216ac9990633148dfb3c898', '2026-12-25 17:26:03.078453+00', '20260918_role_can_access_projects', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3513de22-8ded-41cf-98eb-1b950418e2d7', '25fded8f3b1a7c3025e684f513d3a0398164adb7b318d775a369090e875edb68', '2026-12-25 17:26:03.078453+00', '20260920120000_add_diadoc_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('be8c7341-6bd9-4eaf-9289-5b8e3e7816cf', '2334325cfbe3425bee282a440fe5539fa8f4bf1c6200c25fa3272f348d6594b8', '2026-12-25 17:26:03.078453+00', '20260920130000_add_dgis_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('95eca923-21ab-44d0-98a4-0f353de6b0b0', 'c057590a0c6a6a495fa099e6334b48837fcc64899d0daa7ad18d9f4280cac70c', '2026-12-25 17:26:03.078453+00', '20260920_accounting_module', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('96847bb0-2c79-4f34-b761-961bf33f10a2', 'aedd38ec66c2caae46c141229f7b3ccdf0d0f7a9d016b5ff373219f94b45953e', '2026-12-25 17:26:03.078453+00', '20260921_add_theme_setting', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6da2d03a-0b92-49e8-b807-cdd1da72c071', 'c0973778af291772111394cb2df252c2019259f59937daaed946c748dbbcd05c', '2026-12-25 17:26:03.078453+00', '20260921_sales', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8b06a5f1-a961-456e-8d12-17025fb4d9e5', 'ff5e2e36b0483ed0620960e8b46c34512affc369b6882f69908f7aa93deaacee', '2026-12-25 17:26:03.078453+00', '20260921_webrtc_widget', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7dd03ff0-7047-43ce-8ef5-7eaa16bc466a', '82cb935aab10c380da57ff547fac5fd3a6d134909b7ac6eea0e0f5495e662ed7', '2026-12-25 17:26:03.078453+00', '20260929_ip_is_organization', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('dd9915bf-3fde-4ed8-a6e5-60309196070e', 'aeebb5684a316157d287cefed2a4db96c4b45abb8f83fb56048d9cb6305bff9a', '2026-12-25 17:26:03.078453+00', '20260929_remove_contact_company', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d64410d9-9805-4d43-8f16-4cbdc12402d6', '74a2d924d99c33c8338ace9d8bccd747520f5c7e4429a3b3e9d879d2cd839166', '2026-12-25 17:26:03.078453+00', '20260930213000_add_product_article', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('284599e5-942c-4c2b-a73a-b95dcecf6344', '9c642ef4c6e090a9bee6df755411e1a52c785a2969749a653bb29d56ce5287c2', '2026-12-25 17:26:03.078453+00', '20261001013000_contact_accesses', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f1621df9-7a9f-4222-87dc-756ff2bb65c1', '645f3f6d6d681ce7bc166c5f109c31bd7aa0e4ba63846f15ee0fb0f60a090b48', '2026-12-25 17:26:03.078453+00', '20261001033000_contact_birth_date', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('60eae096-1e52-4706-b22e-2583c5c7bb06', 'fc7f327e8ca9074a08a55449e98709974b8f709c2bcac727f2ae7cb9feb498df', '2026-12-25 17:26:03.078453+00', '20261001143000_contact_address', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('52019357-a9b3-469b-a58a-cb487dd02325', '6cd134a142161706c5831efd048667fb042a8f5f93aa5a101c317cfcde9a9e34', '2026-12-25 17:26:03.078453+00', '20261001163000_contact_telegram_username', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f8cc942e-14e5-44cc-83c9-33852b76a2f3', '13af2162903a15f9784570afac6160a5beb47457d989d1b101756c5c773942cf', '2026-12-25 17:26:03.078453+00', '20261001223500_legal_documents', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0d7eb462-f499-499c-aaf0-9e952f5e88d7', '75fffb614e4e93acf7c084a9bbeada63a296209bfb074928bf61e2021366ac77', '2026-12-25 17:26:03.078453+00', '20261002150000_product_subscriptions', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9c376ca1-ef41-4823-a572-1042e68cee44', '4be74e026e7569bd0c51ccab8c1337535a2e1bbf8f08bcb6c7bc7a2bcbfe0121', '2026-12-25 17:26:03.078453+00', '20261003195600_billing_price_flags', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4a95d362-8704-462e-b4cb-50d4a3daf695', 'ba5a58fc1734bb321210730974fcddf197c0b8bcf0b5e2db1c8614f11bac0654', '2026-12-25 17:26:03.078453+00', '20261004004500_promo_block_button_style', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5f2a491e-ddaf-4a72-bc2c-e90b27e64eea', 'fc72ff694881beffc14de84c9214d1bb8cfeada23bd90a48bed4ff8ade5ae304', '2026-12-25 17:26:03.078453+00', '20261004074500_login_slides', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('89184e8b-d1db-4312-bba7-4212b7d8e27c', '42d9b1a42c7f35b081be3ab078d3d4d858771a53e7e3e9a6b4dc0a49c17adbe2', '2026-12-25 17:26:03.078453+00', '20261004111500_login_brand_text', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7e2aee6b-698b-48c4-83ce-f8eac35442d0', '95aff7d0f8be26d1ee5c0964f8a1a692e6ef5fbaba794ef475b1bfab98ca07e0', '2026-12-25 17:26:03.078453+00', '20261005120000_add_tochka_acquiring', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cc269336-61ba-4d94-9797-1f2a28a00aa9', 'e8d965957b50c9f1ea1c3853e800d2ff2c53d82fcbb102b1f574905374303127', '2026-12-25 17:26:03.078453+00', '20261006100000_subscription_ends_at', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c1882c3c-b78b-4695-8c03-5e74cae7e701', '76de27212139817d8d99cb47781f5f66415f8f302c03cbfaecd695a361924c22', '2026-12-25 17:26:03.078453+00', '20261006110000_subscription_statuses', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e0782551-6756-439b-b22a-e92afc5d1892', 'ba66293619eb7d88877231f2626df74d3ad974551c26f059beb26514db20b259', '2026-12-25 17:26:03.078453+00', '20261006120000_subscription_renewal_payments', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('51b71897-5432-4765-8a98-97912dd3c8b3', '05045aeadbe04e272c2e9ff02534c9f55f4fc00074ee80db9403eabe22dd63d8', '2026-12-25 17:26:03.078453+00', '20261006181000_add_user_stock_access', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a3337902-5672-49b9-887a-5aba0d8fbad0', '093e1b0c49dcbd7577312db4079ac8ada3215408f8f8c5afb6347702cf39bff3', '2026-12-25 17:26:03.078453+00', '20261007170000_product_tags', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b193062f-08a5-469b-97e7-9ee0fd1bb0b9', '4e895d02e2e5e7703a766fe9a7e4ac8d03859734e95b40407b4efc241c374b3c', '2026-12-25 17:26:03.078453+00', '20261007210000_ozon_seller', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cee5b8d8-b6d2-47ef-93cd-6823682fcac0', 'c42f7877b644daf552e1d162968ae7de1373e9d89a6b351f13c1d68f83701f95', '2026-12-25 17:26:03.078453+00', '20261007213000_ozon_default_type', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8fc69c6f-40d7-4ac7-90eb-b23d5deb4b3c', '626b96851ed118cb112b8b356e5e1872b12cffffd64878114da5bd5146875d3e', '2026-12-25 17:26:03.078453+00', '20261007214500_ozon_category_binding', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a1ef5218-195d-4bcc-8d96-527a6408e0b4', 'd3006fd7abc39a802e5ae4eff7d65d7a80ac52a99e202f32fec2275874bec0ba', '2026-12-25 17:26:03.078453+00', '20261007223000_ozon_product_id_bigint', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('186bb287-ad1f-4379-9808-8cc3c448cf0c', 'f55a22e0a0825e32cecef7e374a6dbd49f8ac38eff67e10cbbb1c4d38f4af334', '2026-12-25 17:26:03.078453+00', '20261007233000_product_weight_dims', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ef621a89-7c42-496b-b92e-6331e57f3e08', 'dff6d952eb5f13d0623b6f02e9cf21d96d00d4e62f802f939467ade3bf217b86', '2026-12-25 17:26:03.078453+00', '20261008001000_product_brand', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('2a09cb1d-3e42-4922-ae58-39b0fa6e30ea', '13121bea85e076e53fda3bb9a8fd76ca186211e1c525e560afeec27b247b979e', '2026-12-25 17:26:03.078453+00', '20261008011000_product_tnved', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('388ba4ac-d6e4-4e0e-a5f8-81b123f7045b', 'daea88ee276c434ea1e29004aa54f858ac1cf8d49e21b44b54ad15a87bfd4b5b', '2026-12-25 17:26:03.078453+00', '20261008015000_product_units_g_mm', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('1e7a9425-b283-4684-8cfa-d095a76d876e', '3709d1d3ecc1d925d2cd0cf16b17d9ec636988f37d953b1ae8a0f5504977df90', '2026-12-25 17:26:03.078453+00', '20261009144000_vk_market_token_refresh', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0d0c8463-38c5-4ab4-abd0-16cdb29896c3', '73b52f0179ff75fc5ee2a221717c69d66ba466f75b7e712df1ae6e6813a2aca0', '2026-12-25 17:26:03.078453+00', '20261009200000_support_chat', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('264139e7-3e95-4abc-a6f5-48b67e13d3db', 'a69ee992f54bf52dc79d31249a8cd835905ff8fc898265c54441569f25d0cb6e', '2026-12-25 17:26:03.078453+00', '20261009223000_support_tickets_visibility', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6a305226-33d0-477c-83bb-6f6ab48d0c1c', '9761b70bdda8d4bb64e6351fd0be14a6cb53db56d1e90f3488be9c76b14df488', '2026-12-25 17:26:03.078453+00', '20261010000000_add_seo_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d5945a14-e244-4b78-af5d-73c4da9dcba8', '3d3f967e92fdf68c3af91ee56a7e903ae785440c38b1f3921acaaeb9bfce9cdb', '2026-12-25 17:26:03.078453+00', '20261010191500_add_product_default_image', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('310559e1-dbf3-4892-9b6f-4459e75f877d', '8e59a0512b5e5de767b9d15a5849c41f3c5fa8a4399f6429e650795c660089e2', '2026-12-25 17:26:03.078453+00', '20261010195000_add_product_card_style', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7c9d8d51-dc57-4281-8851-aadce27c243f', 'a9839d84e69a5a14e3eec786562d89bf192be7447b6b7624b07a7d4c845a9f88', '2026-12-25 17:26:03.078453+00', '20261011140000_platform_tenants', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0a593f83-cc44-437c-b259-e56120c7f5f3', '07ff4798826c48d98c62f8cfb95ef3f0e13a4cd7ff2453a44a071c29d616c49e', '2026-12-25 17:26:03.078453+00', '20261011160000_tenant_support_tickets', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a6826316-10c6-4614-aa61-83466be32e23', '5b7c2aab3e0e490de792d3563b97ba7f4a53569e9353c3ab5298f611880fb4b2', '2026-12-25 17:26:03.078453+00', '20261011180000_crm_tariff_plans', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('604f5a97-f5f3-477e-a89f-17b9c0a86320', 'bfd54b468f6f9b34ea3b42cce558a59f8e5818f9f7a15e893bfa03a9a1872457', '2026-12-25 17:26:03.078453+00', '20261011190000_crm_subscription_pages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8c4e2bc4-7332-422d-b190-a71ba23769da', 'a7580b883265be58acc5f6ec5b85a6b3e79a49573b3792b97f85061bbedff1e8', '2026-12-25 17:26:03.078453+00', '20261011203000_tenant_pay_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5c8525df-68b8-4900-a7e2-85f3d6e5289e', '8a4d07f0700e87a330b6c2a2822f8f6674c6ba6b50d98a1b12c7e2b9a3013a50', '2026-12-25 17:26:03.078453+00', '20261011222000_crm_cameras', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ccb28ec0-c245-46f9-af8c-0031aea3fc75', 'bb31a872a1cdb8f0963c2bfcd3014f376d717c49dcb42a830426a80e5865a4a5', '2026-12-25 17:26:03.078453+00', '20261011224500_crm_subscription_options', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9ee6903b-0780-4f74-906f-861ce5def366', 'f021d1e73d5ef720e722f94842d395891f5016a837a5c8f58aab8e0431aae601', '2026-12-25 17:26:03.078453+00', '20261012012000_crm_calls', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e7d6fdad-052f-4997-b2c9-af5d37515c3c', '41bf312a64ef260c32a6dc66e1fbd7de0e45368e990a6f35e0500db5dcf885c7', '2026-12-25 17:26:03.078453+00', '20261012020000_crm_integrations', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8a641306-f9ed-4f92-a72d-5e9f92f1547e', '6186d2261cd19d275eaf6029777b4c2024e15a0761f9eccbdae49cc1cffa389d', '2026-12-25 17:26:03.078453+00', '20261013204500_help_articles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('16ec4f98-e7f4-4588-9e8c-d1b183fc5ba1', '80af48117d48a4494e028d7966bb83e2a17c10e1a26bac28d2432321f2d498a7', '2026-12-25 17:26:03.078453+00', '20261013210000_tenant_ticket_attachments', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e840ba65-445c-45f5-a37e-1e7876a4eed2', '72ab017ac7872c8cd4c8963fafbc9cccb64959aff63ae2f8cafcbe9ce66e1d2d', '2026-12-25 17:26:03.078453+00', '20261014120000_schedule', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8353233e-161a-4a87-9681-27fcfa99c1a6', '174f143c40b8c4a28513c51f8a9b753810d2bbc8e2fcb201447ac1d74e8b33a1', '2026-12-25 17:26:03.078453+00', '20261014140000_product_crm_renew_months', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d7f2a25f-4ae3-4b70-afb8-35037c57518a', '620e41a9218f61ff62dda63617efb5cf22d906684418ad6fcba38f140160a004', '2026-12-25 17:26:03.078453+00', '20261014150000_schedule_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('647bed9f-6ec8-4f65-9e34-b2924f2a863e', '7218d83203d2d6b71d22d2d59ccadfc1cc12db0d79c03aeffe20e19d300cac33', '2026-12-25 17:26:03.078453+00', '20261015103000_role_show_calendar_metric', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b8ad3f91-6145-42a8-a868-97275e291022', 'edb74c1bcca8961cfdab0b8fb34d48fdf10aabe6b3e55131a36a998e96401f2b', '2026-12-25 17:26:03.078453+00', '20261015130000_user_calendar_timeline_pos', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b5ca6540-e53f-4289-9472-93925a1d9ab9', '2b9dc1848a66362fef25f661e6b6074d3cc999380df5d79305757578aab15ca5', '2026-12-25 17:26:03.078453+00', '20261015160000_user_calendar_timeline_size', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d38a5b2c-d820-44f9-be42-a29793a2bf1e', 'ab711df423380ca189ba16c5efd977231abef4a48cdf4985d923af20fce942b9', '2026-12-25 17:26:03.078453+00', '20261015170000_user_calendar_theme', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('be3a14cf-efc0-40f5-908b-975402fbbf62', '95cf5a607326e34932a366477a4518507c960517b3b033a6db65071d3071ccef', '2026-12-25 17:26:03.078453+00', '20261015213000_status_auto_change', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6a746b26-e0cb-43cf-839a-b367837a81d9', '1bfcd143f97094ceb2bdc0549eb14f0aa3cd6c3349d85cd571ff7af04ae03651', '2026-12-25 17:26:03.078453+00', '20261015223000_status_auto_change_enabled_at', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7f7366fc-67a9-451d-beea-cdd309a18003', '57b2e1b922d573b0cc579b8dff719117cbeb789d78bcc924362b85469a10cf58', '2026-12-25 17:26:03.078453+00', '20261016095800_task_is_favorite', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('76fd9214-c37f-4f2d-b933-f98e15a8c833', '60fc5973495f838c35b3aa9b3c82a2c61e518375f763296fc9c6f7a8bc295026', '2026-12-25 17:26:03.078453+00', '20261016203000_comment_pinned', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('75532c2b-48fa-4fbc-aed3-938c43c30e84', 'fa5549b7ad4078d35685a5d2f8c0067e67e8896e4eb58f922e53ab1ad1d38a16', '2026-12-25 17:26:03.078453+00', '20261016220000_task_favorites_user', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('13b3909e-9e50-4e27-9def-5ec976bd8a53', '63c5e3f8b34804f17937dee9d0db63113e1898a820f3b6454799b4f1d7e9fbdc', '2026-12-25 17:26:03.078453+00', '20261017010500_role_is_system_handler', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a2e2a286-3bcb-40ca-af9e-5a5a3bd832ff', '2903da31c71ec49195ad6c84f5f85e4530bc2b49bfce95690685f8e12438db45', '2026-12-25 17:26:03.078453+00', '20261018164500_role_contact_accesses', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bb3364af-ff60-42b7-9876-e6a76060edb1', '33309f2d26c9ef6e6f9d75b911028acb91c3cee679ed1dbba64d7c71cbcf518f', '2026-12-25 17:26:03.078453+00', '20261019120000_split_vk_group_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c72a7d35-d3cb-4eea-9cbf-16e511b16645', '089510b658e9f4be923a2fa47d7b8bc8d70d3c08a4bc97326e74c5664d6fcd48', '2026-12-25 17:26:03.078453+00', '20261019160000_ozon_seller_auto_sync', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3fead329-e652-4c39-9c36-6425959547b6', '0b54ea24c532142930abd0ca0c6ab08e68feec49842efb7abf65f60cbac62d97', '2026-12-25 17:26:03.078453+00', '20261020195000_vk_user_id_bigint', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ed6767ce-a0bb-4bd8-9b62-309f44734eb3', '88c5c29c37e6b16a9527e2e09d26f552fe4a20f7716717cf326521b020fe7d07', '2026-12-25 17:26:03.078453+00', '20261020196000_vk_peer_id_bigint', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('fbc3b5dd-94ee-4a5b-aeee-ed7433112143', '1b7241d7876616e1836afefe1188867c71e9e18a93b9df4d939d2b26221a8901', '2026-12-25 17:26:03.078453+00', '20261021001000_hikvision_plugin_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e7e23c8a-e0c6-4729-a9df-449431ca9a05', '7ac0b996be0095be5f4a71d408c93eb78360ee2e2e20024e4489bd8cee5a0893', '2026-12-25 17:26:03.078453+00', '20261021083000_hikvision_validate_code', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b8c4f7bb-e6f3-424a-b8e2-562ed21adaf8', 'ddc1d833fe5f8c14e7109c646ca26f36d66e5811859fddae38c68fca940fb0df', '2026-12-25 17:26:03.078453+00', '20261021160000_user_timezone_and_task_start_date', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c6bc8a26-9cc0-4bed-9daf-58dce54a88d2', '5e5a2b7e81c432fdc4df594fb4c4cd71d1e59ec296d8d363cbd009b54298ae31', '2026-12-25 17:26:03.078453+00', '20261021165000_task_start_date_default_now', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('601c0750-7f74-426a-aa62-e4b79a8bb7ae', '88f812c5c8ee45533e8ef18634777b61965fd098da246f98f65ef2758d7be15a', '2026-12-25 17:26:03.078453+00', '20261021180000_add_email_mark_as_read', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3b39341c-82a1-4988-8599-23230c8230a7', '5bb5f931d811d416234da2b157b1a66aeebae91ef70d1ca9221e2e75f0d2b494', '2026-12-25 17:26:03.078453+00', '20261021190000_client_devices_and_contact_key', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4af5915e-90ce-427d-b903-60e5d29cd744', 'dbf3c025606e815cea353427cd41ba9d0153de572c9965b9bed60267b2c38b4c', '2026-12-25 17:26:03.078453+00', '20261021210000_client_devices_updated_at', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('25bd8b6f-0d1d-4a75-a9d1-7ad70ebc80a5', '6a0b0232d3bf10773255589ad4a176f1d66afb69e6dc8e4b170534f44a2a7e68', '2026-12-25 17:26:03.078453+00', '20261022190000_system_timezone', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4f05677e-6725-4280-86a4-2ddcd57d3d3a', '577ca7db06faf1b5f8f39d05e88584646440f853310c7d83e7291612a750973a', '2026-12-25 17:26:03.078453+00', '20261022233000_vitrine_favorites', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8bf27b85-5ad3-4c40-be29-430fe2da56e5', '60741646c444b3be8ca7d2e508f6ea52acbd63ebd30318ef9c34f109e38f66fb', '2026-12-25 17:26:03.078453+00', '20261023000500_vitrine_favorite_share_link', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6d67a734-f15b-4313-8390-1be2fdc8c2d8', 'd0aa72a702e7a62268098f7f33e917790e437c4a16d4fdc9b39d3363c676aed2', '2026-12-25 17:26:03.078453+00', '20261023170000_tenant_ticket_task_link', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b8a995c3-a951-44f7-8a9b-444bbe1c5a11', 'a258f63636d75eb98ce9abab9c34000384b5d77e11db1c9a68e0a05afb6e5990', '2026-12-25 17:26:03.078453+00', '20261023235700_price_type_for_ozon', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e96a611b-aac2-4b26-99ce-eebd3f09ee6d', '585984f2646c297f4dcf66dcd75591172a34534550ef73a5741f4b34d456d42b', '2026-12-25 17:26:03.078453+00', '20261023235800_ozon_stock_source', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('86c23dcf-3172-4c46-9f93-c4c1c45982f4', 'f9ecd641ce60a512bcde8f8cc0a9ac1a56e8a60650a1fc10b3d0c5fa0daf64f3', '2026-12-25 17:26:03.078453+00', '20261024002000_ozon_stock_warehouse', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('54ea5f99-632a-43e4-81e2-b3f046e482ad', '45da77eb9d0cc5a05455417cf1e52c06c192727fb76fba719ed0b94ea4025252', '2026-12-25 17:26:03.078453+00', '20261024004000_ozon_modes_and_intervals', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e9c15138-dac6-4988-b181-34329e5ec8ab', '9fac8e6c8ce8255a887ba17f70f9108d0c0a9b5d8d18bc25698be45900fd5eb7', '2026-12-25 17:26:03.078453+00', '20261024041000_wb_seller_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bb9326e1-9155-4da5-900e-42ca265c9cbe', 'd5261ed224983b341b057ac339e8fde7ee72f8d03b20511ba1ed10f99472cdd9', '2026-12-25 17:26:03.078453+00', '20261025110000_vk_community_default_project', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3d6e2094-5c82-4069-83f4-b8dd612fb277', '8b2ab19318e144ad689222fa54ea23acf2e5bc10418482fabac4008812fd5470', '2026-12-25 17:26:03.078453+00', '20261025131500_cdek_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('72cd8f56-7b82-4165-bd54-9b7da9d6711a', 'd74f38884583eea089b332037f32dc1f27fd328426bd2e302c219d89def9f447', '2026-12-25 17:26:03.078453+00', '20261027001500_mail_accounts', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('36c3f3c6-1a3d-4cb0-8ef4-75dc9e3fb731', '7b84101baca0f030c2b660b0c81aac3889148262b7ef6ea0f3816a7315fcd13e', '2026-12-25 17:26:03.078453+00', '20261028001500_mail_account_signature', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ac5ce8ee-e915-4f10-9399-a6fb2e74bd01', '5f42aa5e71b65e311b42911982c2b006640e616b702634a17c779a3448615e59', '2026-12-25 17:26:03.078453+00', '20261028130300_contact_is_spam', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('15eb2787-c2a9-409e-bb7b-2372760eb96a', 'a5a879bdb556d14ce86f01f6ab156e61de9f8ff3abe07e3351d47a8476c82dc7', '2026-12-25 17:26:03.078453+00', '20261029100000_tapo_plugin_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cc0d27ab-d28b-4a04-bec7-b4e3a779e0c0', 'baf7e8df8f42e6152c0c3c3eae1c5f32d2c67c1488b6ed39c38d3e54009aaa3f', '2026-12-25 17:26:03.078453+00', '20261029120000_tapo_extra_cameras', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('07cef71b-0fb7-4a30-a02a-ce30fc7622c2', '70995aa59aa0a31b5469ec313eef8b55d1dea2ce80e1e5e585a97d53dda1da28', '2026-12-25 17:26:03.078453+00', '20261106190000_vk_market_autosync', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8dc86636-8843-42e1-bf5c-9d3975f83782', '314d0bf256ee5d6374b08fedffeb3228825213760a622092abc5fb81ec44de6d', '2026-12-25 17:26:03.078453+00', '20261108014000_product_source', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('dbcf2fc1-1048-4933-9aed-d58dae56fca3', '136ccd19f432467cad3d3095899f6bff5dd348f4679c234177cc50c7ca3f381b', '2026-12-25 17:26:03.078453+00', '20261108090000_file_hide_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b61b1fba-33e1-4d3f-8488-33da4f4bafa7', '41f8c2597da9a22588e99ac35f84e65e0b08062f057c49932b983bb8ce7c67f2', '2026-12-25 17:26:03.078453+00', '20261108120000_files_page_theme', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('08817c2f-8188-4884-8604-8ae1899d3b8e', '4fc99ef1d24be6137d1d7979ef962fa634bf9b73443cb2d09bb2b9836cf9e9d1', '2026-12-25 17:26:03.078453+00', '20261108133000_files_theme_default_win7', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('99904a76-3556-433b-bc3b-b8599a9bd281', 'cdf2b1c43da702d3c01377e38750e8dceb76830f9f7d7005b86328a843ca9c76', '2026-12-25 17:26:03.078453+00', '20261108153000_files_table_view', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('afaa08db-bc4e-411d-9eef-baf212de4fc9', '9481f37413655bfa8a8219fb96479c1fd4ea0742a442e208ae33db989192268a', '2026-12-25 17:26:03.078453+00', '20261109000000_legal_cookies', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d1960dc9-a45b-44e2-9346-6a7bedbf1a53', 'd8bfe1e1ac7e8ab904f24df7b61280656ea31ba83c41fff4d2ddfbf296e38bce', '2026-12-25 17:26:03.078453+00', '20261109010000_auth_events', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9ca24890-871c-4548-858d-3a98c00e3841', '896e8f660c238d1f53e9dd7e28166d580290868e7dcc9a2f1bfcce541f86b030', '2026-12-25 17:26:03.078453+00', '20261109020000_auth_event_failures', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0f735a8d-6ae6-4416-9ad2-c12092929c93', 'b5892629ab4d56151307278442c48582f7b7fb792c26103d4e429ba277be4eac', '2026-12-25 17:26:03.078453+00', '20261109030000_ip_access_rules', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('02520afa-bc71-4a42-9f2a-a222d04851fd', '72dc91c104e9641d6af3a0b55d7d9212bafb6a04550b3564a39818f9bbe0ed62', '2026-12-25 17:26:03.078453+00', '20261109040000_ip_auto_block', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0b85abf5-5ae1-4d14-9a96-0259427b2e70', '6d69615cfbf40a957c02b4846ff0a46bce1cf9e40526d2edd9e920ed75f35a70', '2026-12-25 17:26:03.078453+00', '20261109050000_tenant_task_numbering', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4a85d452-873b-41b3-b155-752a318752dc', '6be59fa9d6517b6bbd2edf61445078eec83ffd763ffbd535661f5d9e11fb9578', '2026-12-25 17:26:03.078453+00', '20261109120000_seo_yandex_metrika', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('90e79f8d-c8eb-4825-a94a-80c120a599ab', '2d00e2c73a13186b03a79de88f61f0232b0ff834f48e165fdcfcffcf7ae96aad', '2026-12-25 17:26:03.078453+00', '20261110000000_add_wordpress_news_source', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3599030d-7c03-4d6b-84de-54355cafd19a', '44aeebd83292e25619066ea338f9da6659bd8e86e823df26228d7ea723df6e10', '2026-12-25 17:26:03.078453+00', '20261110010000_rss_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('fa8e7b08-9db6-4417-bc49-71c27a9f52a9', '0353aa0fd6e458caee08c41947d6cd3bfbcc31daab15130cb2c8ae5fe51cf8c8', '2026-12-25 17:26:03.078453+00', '20261110211500_news_vk_post', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('94762eda-2142-48b1-bf57-266f8f72bb14', '77243f3a17068011a154e21e32774ac6a93a7d16bd60d59d9be23aff58b49358', '2026-12-25 17:26:03.078453+00', '20261110223000_vk_wall_token', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('52326010-bd3a-471f-a2e7-1c795bbf4c8f', 'fb47fff47b07bee6d1c3bd652ce7ca5dfb0b8986942b2d5517040299bc76253e', '2026-12-25 17:26:03.078453+00', '20261110224000_vk_wall_token_drop', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6c517dc7-59be-4bf3-bafe-bf7237a00120', '0bd440374358f9f8c658eb2d84ef3defd4001470786efab9392feb4258dacc9c', '2026-12-25 17:26:03.078453+00', '20261111002000_vk_wall_token2', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e999006a-2842-451a-b65a-c16288a4b872', '3ef0052f3856f14476a0b59a8633f27fecee46ddf30114808edab97e72204e90', '2026-12-25 17:26:03.078453+00', '20261111004500_vk_wall_codeflow', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b3891c35-8fc2-4e0d-b1ae-cd640544d681', '242ad66d9b0b28d01ff9669204830ae11b8fd5ee839dbf06acd77ad2e2fd3311', '2026-12-25 17:26:03.078453+00', '20261111100000_file_share_links', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9ba5733e-b9a3-4e97-b731-030da804408b', 'bb254775d2ca7229faf684e10cb4539f10258180e038a5aa07143ed8aa7f6c8d', '2026-12-25 17:26:03.078453+00', '20261112190000_nfs_folders', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5bcde2dd-e01f-4ff0-9da2-3f2b1dd0da4b', 'b80ed1fb32a61f783318447364bdd852385cbcd5d6b233c45f5c79131ca4ad27', '2026-12-25 17:26:03.078453+00', '20261112230500_nfs_folder_roles', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4aeaa5db-0d77-4503-aac6-7687fdb117ea', 'ede31ba7060bea0e03bf1ab0b08f821b763d3de9d7cef6e5e56289b69d377dbe', '2026-12-25 17:26:03.078453+00', '20261113130000_ad_blocks', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('62c536bb-98c7-447f-9909-02343dba4d9c', 'd0cbbe5cf91bc97f9257e50d8caf83eb47daa36671d446efc02823a96fdd06fe', '2026-12-25 17:26:03.078453+00', '20261113160000_ad_block_images', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('2dcb6538-183f-4e9a-8837-f0f8cf9ce60a', '44ba8b0dd6ae3a048941aff7641fb0b379e4551619accceca2b12f5f591e8414', '2026-12-25 17:26:03.078453+00', '20261113163000_ad_block_type', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5d74c3c8-ddbb-45eb-a2e0-f6835e01fd14', '6439cabce2bb42ead23bd5aa1ba3ea2d9d3bd1718f778ddb786cb42ddca39640', '2026-12-25 17:26:03.078453+00', '20261113170000_ad_block_interval', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('58fcf478-e6e7-4956-8b7a-87deb8ce9ceb', 'bd0432d37c1691d468bc590eaf4131248d18cda8d2f8f5240f9ec7cfbe1698bc', '2026-12-25 17:26:03.078453+00', '20261113184000_ad_block_head_script', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5ea48687-f70f-4a2c-b026-6c2e54cefa8e', '141ef161748927769d734ac59a5cbac84feb91ad44af442ce98b2a78a12b50f7', '2026-12-25 17:26:03.078453+00', '20261113210000_ad_block_sticky', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('aa3f13ac-9541-4649-8c37-8b1ea1a450e2', '5d5324fa3d810b15b03740d852b1722dda8af454e3fc91bc65b6b99c01ccef8d', '2026-12-25 17:26:03.078453+00', '20261114021000_yandex_metrika_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('0cc4212e-8ec3-461c-8218-4b4effda5596', '26d17a26ccde2b167aa9d1d4a0f4fb3820b075bd3b0f8c4aefac54ba7a9c4d57', '2026-12-25 17:26:03.078453+00', '20261114180000_menu_links', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4917e73c-6e0b-42c6-b8e7-68d6d9e991d0', '47a008069bf89100ef705c2976d2974e568969a9244efe3cec69d521b4f0bbda', '2026-12-25 17:26:03.078453+00', '20261114235900_rss_google_news_keywords', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('99558607-6753-4375-b4f4-27ad5e53a5e7', '254b2b441de8944fff775760426ca7f351dd0d6d8af9e4a6c19e57a58a2c7bbc', '2026-12-25 17:26:03.078453+00', '20261115013000_user_phone_contact_link', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('711b1e62-c78b-4966-ab9e-ccef7268cfc2', 'af60e5fe38d9fc8c2fe69f9c8702c42042ca3afa51132cdff081f3b822185124', '2026-12-25 17:26:03.078453+00', '20261115130000_warehouse_contacts', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('5a3f1a7b-b3ff-4aeb-ac4b-da9c092c064e', '1b5540ba278dfbd537451f8e5d1545d726794e706d5cbfc349bf23129da5b4be', '2026-12-25 17:26:03.078453+00', '20261116013000_price_history_source', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e9336b05-24a2-47a3-841c-1b431bf5887b', '0f8d090e668a9f0253b1e6595a6060f43c3ee7363e5018b408b06438c1a32019', '2026-12-25 17:26:03.078453+00', '20261116190000_role_is_employee', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('21dd2064-7d3a-4c3d-8b13-766351b404b4', '3f577003654af35548527df1d84e4a05e01467bec399b1cd42f11a3450fbe33a', '2026-12-25 17:26:03.078453+00', '20261116234000_reminder_task_link', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c7c64851-5510-40f6-8867-790a59c275f2', '34db821aaa210a95bc31c89162f4c1f9f9e646071c31f73c9c9f2d09386df6e9', '2026-12-25 17:26:03.078453+00', '20261117190000_news_view', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f91889a4-0c07-42dd-b153-cf80133549bd', '6606499034afa052119d6d49a66a086e96089bf9257284be09b70eca0ec5ee39', '2026-12-25 17:26:03.078453+00', '20261121120000_products_pay_link_year', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7155c746-289c-41e0-abf4-8468cfa4c4d2', 'f95e762bc00b1c661244bd81d2d3790e97ff0af341c31b5ba239151d126f3238', '2026-12-25 17:26:03.078453+00', '20261123225500_comment_edited_at', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('89ca3cd0-77bd-4575-bae2-8342bcdbe1a8', 'c1b969021850c5476070a5b0e8f8b9a981cf5c02c545e7f7aa10eaf0f426bf98', '2026-12-25 17:26:03.078453+00', '20261124083000_organization_requisites', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('858837b7-f79d-43fb-b19a-ecb2c85b6f89', '543b4bff62d4a7a415e6e8fedd05a30c484a8a024e80ffd036d0b03af2725a4f', '2026-12-25 17:26:03.078453+00', '20261124120000_organization_requisites_tax', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d024b22e-3457-48da-96f1-3dcb2aadd53f', 'db2fbd74b356fe57b346c90b9b8311d2a304b897f1afa0b26e4b53cc5aa68882', '2026-12-25 17:26:03.078453+00', '20261125010000_organization_requisites_director', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c7a07402-2a37-45fc-b779-9c3372acd700', 'b5423e6e9111f2bcef2e61ce4c0a68adce60dcbc86ac11ad76ef9d17db940ba4', '2026-12-25 17:26:03.078453+00', '20261125054000_organization_requisites_stamp', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ff85f6a6-bf98-43fc-8d1a-3dcdd72399ca', '8aaf613695b9310468951820b900668fb26cb99f0239eab3f2285cb7e056616b', '2026-12-25 17:26:03.078453+00', '20261125083000_number_prefix_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cc173618-3216-4da3-95e6-668b8cce36e8', 'b5a9b193826d812522f13ac1dcfa0779869dc7935596b6fb646a69288ae593ad', '2026-12-25 17:26:03.078453+00', '20261127234000_task_comment_read_states', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f2b23ac6-942c-41a8-b87c-bace58638cc9', 'a61a10f8dc2a6b44b1bf432b3d71a9654d2b096d2470421bb23aaed0c1ddce84', '2026-12-25 17:26:03.078453+00', '20261128161500_push_subscription_user_agent', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('49a2074d-86ed-4a63-8067-b5d391debb38', 'c05975767ab2bcef2c46748945c05bbdace6ff35b73b546629fbe2d44145efdd', '2026-12-25 17:26:03.078453+00', '20261129211000_chat_rooms', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f8afc8fd-dd57-478d-9600-371a26d5870f', '703d301bbcc5d9916ebc89fd71d6cc30dd57fee9dbc313400ac1b44c5e51a46d', '2026-12-25 17:26:03.078453+00', '20261130011000_chat_member_cleared_at', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d769dde7-84dc-452c-9e5e-dba21b42c308', '6d44fa390c0feb703adcb5f849da47f5b38bc94e404a4dbe75d428393ca808a5', '2026-12-25 17:26:03.078453+00', '20261130013000_chat_avatar', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f0f713e4-fc3a-4f7e-a8d8-3f0e2b24b223', 'cba839241dfc3e602004415e8c8105917d9a24c69b4fb92fc8ce6dbb570cfb36', '2026-12-25 17:26:03.078453+00', '20261202000000_call_conferences', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('21c36919-3263-4b2f-9144-4d86d368d065', 'fd735df77092e5f9fbabb09b38d1eef9139522328e7091f7800800bfc71821e3', '2026-12-25 17:26:03.078453+00', '20261202010000_forwarded_messages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('66114075-56d4-4226-8bc0-36d596387529', '0f75d53f7f5e06e27f5a7cab43a74f53a43c6cfa5ab54c87342efb97004dd1ec', '2026-12-25 17:26:03.078453+00', '20261202203000_call_chat_messages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('8ee1a0fe-fe9d-40d2-9268-8d0717eb1f60', 'a3bea58687452ec66a3e60fbf54e5d813c1bae3843495f5b157b44b5df8438ea', '2026-12-25 17:26:03.078453+00', '20261203190000_role_is_default', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('35e134d9-ed3c-40df-9c2f-73b6527a7d2a', '7062a087924a4b6f4a84d72f7dd8d1493eaef063353fabafa48631eff8871024', '2026-12-25 17:26:03.078453+00', '20261205120000_vk_peer_state', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('011b711f-40a5-4368-a8a1-ec150815125e', 'be64b182c371b807fa74e51f843f0c23cf1cec5b0dd1474b28f21a353ba7f940', '2026-12-25 17:26:03.078453+00', '20261205170000_user_custom_sounds', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e97f9d9d-72a5-4180-8e83-e47d3dfc92f2', 'fa034bc17546e73cde98ac45895e2b6ea146c9c61366ae82a8802ffa0bf610eb', '2026-12-25 17:26:03.078453+00', '20261205180000_project_sounds', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bddfa626-519e-4e10-84df-f232838a5422', 'aa7fd2e93bc116c39285cb76448f280b31047f28d077dbce809004f2bd784791', '2026-12-25 17:26:03.078453+00', '20261205200000_product_division', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('72119697-9a86-40e2-b6bd-54ec6a30abd6', 'ed80906edb848dabb6a53a2fed81f4ad93a08f65ecd13d7e387dbe61fd97d2c5', '2026-12-25 17:26:03.078453+00', '20261205210000_production_contour', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('79d0bc96-65e8-47d2-80a4-1430e6048457', 'b0529524ffce7a25dc07760430a55c1551781ef2ea4cc9d34f33ccdb1e56953f', '2026-12-25 17:26:03.078453+00', '20261205220000_own_production', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b598f924-e1da-42f3-a626-0d15158a8d1a', '74cc09ef8b775426d50f2c61fdc926f1369e2093e7b823fe7a690a6c4ac7f265', '2026-12-25 17:26:03.078453+00', '20261205230000_product_analogs', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('abd049bb-820a-424a-85ea-6944897aa05a', '9dd7d9a224f9932c55e3de81c0a6afe24262c5d994dfdb0fb8154f0811e5f992', '2026-12-25 17:26:03.078453+00', '20261206090000_assembly_history', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a4da80a1-743b-47ab-bc24-642faa9b06ca', '912375a7e6beef3f3eb52978afd83447202f89c47b58001081033ab1617d8ada', '2026-12-25 17:26:03.078453+00', '20261206110000_assembly_warehouse_to', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('582b45c4-7a35-439a-ae84-7fd6a2a54839', 'e0e61cb33aad4bc146153ec951289bcedeb8b9b7c20454a57e356c66990e7f12', '2026-12-25 17:26:03.078453+00', '20261207123000_avito_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('45d28369-dcfa-4926-ab6e-6702c86c9eea', '908cb8b8f32ce67ba3aae7e9cb1a9209e0c6ebb7032419b053aeeba3d4454d30', '2026-12-25 17:26:03.078453+00', '20261207223000_avito_feed_token', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6784b9b8-285e-40e8-972c-daaad595371b', '8d7d95458e43081f356ba4e279cd0f03bf5657f6825eac17046b57a16ac52f22', '2026-12-25 17:26:03.078453+00', '20261207235000_avito_user_token', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a70c305f-4310-43a4-b275-1d6c2970cec0', '96def4e017a4cb9c28e808123dc1cab834438eb794217ff0bb05e5b1b5b7cfa3', '2026-12-25 17:26:03.078453+00', '20261208000500_avito_messages', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('a578bb66-05d9-423b-ab7c-a0755c529a41', 'c46397679b78363b41b6bb2aaf092817b3331b6e41f6bb03795f58cfe2e3453a', '2026-12-25 17:26:03.078453+00', '20261208014500_yandex_market', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e630221b-18ed-43fb-8f2a-dae1e8e6c716', '190257f4e060ff01f71d1e30b23ee106f0eac884323540cccc41278d75daa055', '2026-12-25 17:26:03.078453+00', '20261208095500_avito_messages_own_api', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('ae447473-dbc4-4985-987c-88db2f04f701', '21ca4665ad2c486c97a00a393fbb4d4a907e03173a8810da317d7f29f9a860c1', '2026-12-25 17:26:03.078453+00', '20261208191000_drom_baza', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c564bf6a-4433-4980-bf01-9b629e1ff284', '31945c4210b093dabeee5b49316b7427b794654a98b3f1248c37f7a228a1d651', '2026-12-25 17:26:03.078453+00', '20261209004000_call_transcription', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('22a8b827-fc55-4dbc-90e1-bcafbc32537b', '579a0e61344ae93f3e3c3cde9a237364c008af57fc00550d48c381db680bf598', '2026-12-25 17:26:03.078453+00', '20261209153500_avito_feed_category_address', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('67b446f8-7cf4-42a3-9282-250e8f5bab92', '3ec45d4739da867f832392afba98137940400f3a98be4b892e283071c22b876b', '2026-12-25 17:26:03.078453+00', '20261209202500_avito_feed_goods_type', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('777fd028-bbce-40e6-84c1-26921712939c', 'e927b681c1a883357fbf6066f1635c79a98e193042a2177d8c3175bddbc6643c', '2026-12-25 17:26:03.078453+00', '20261210224000_price_type_dependent', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d48a5a7b-efb4-4d31-90cd-c062ed43cc80', 'c9947f49cc85941a05105eaedf1a21d5ef2ed4538279552a21e0d604d86f33f4', '2026-12-25 17:26:03.078453+00', '20261211000000_default_timezone_moscow', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('00a60333-ac9c-4570-936a-2591cd3bc0b0', '1a0b53e6440ff90c639a820b7b3954e16441f8e5c29d15a9fde9c8df0bc70544', '2026-12-25 17:26:03.078453+00', '20261211120000_ozon_posting_stock', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('db7105a0-5074-4bd1-bbd9-bf43699f3fe9', '5681cb0bf61f0b73cba00e331d0612c5c2495f3110d372262d62f84812aecc43', '2026-12-25 17:26:03.078453+00', '20261211140000_assembly_area_pricing', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7c30b6c5-de9f-48d4-a784-884d033b97cd', '5b170ee3cd94cc3ebc8bdbb86bed0c5441ef27ab8fe7b45177945703c415d2fa', '2026-12-25 17:26:03.078453+00', '20261212234500_telegram_client', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('c787f8ca-83eb-4c18-b9be-872a3dfb3832', '05fee9799257d1826021eec3b21ef3e3e9ddc2d80ce4a18a243f9c860570d591', '2026-12-25 17:26:03.078453+00', '20261213143000_role_telegram_client', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bde1a606-80b2-4737-b582-2e7efe323d3c', 'cdd970af206e5b99f4a82c3b6ce0bace51183b6648cf1ba69314adcf033f9cb4', '2026-12-25 17:26:03.078453+00', '20261215010000_product_variant_groups', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('080b2414-2c60-4fdd-8807-87b91ba5697f', '73d01acd23379f77adf6f2a0263824a5eeb85213aa0e3d92974c5c5c28186dba', '2026-12-25 17:26:03.078453+00', '20261215120000_variant_group_multi_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('979bfa2d-3ea2-4baf-bde4-da2ccb6cc0d2', '40bc148d2b04ee88cff6b1aca5f093f6a7285f58af080e673999cbd3b54e75a4', '2026-12-25 17:26:03.078453+00', '20261218230000_contact_requisites_kpp', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('cc10e7dc-a664-4351-aacb-cfdf29260d80', '61e3a41bc8a19466449935ccb63f954f57dcb2a255b8cbf377de4b3fe3b27c6b', '2026-12-25 17:26:03.078453+00', '20261220001000_label_templates', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('995c3f47-12d1-4b84-ac06-1d6d7fd89eda', '6ed7b80d9b858ec458530ba0a735284351be2e131b4872a1655a7c31d83ebbc1', '2026-12-25 17:26:03.078453+00', '20261220160000_label_template_orientation', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6f524669-0c30-463c-a305-d874c484d148', 'c09f4da42bfbd1dde37bfa7fed7ed4d69010c4407f61bef3c40a5368411c6ddd', '2026-12-25 17:26:03.078453+00', '20261221045000_stock_documents', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('bb864924-ac4c-4c1d-b8b6-439f22838018', '538e711da1af4280fb874ef82e5e5db7222f9bde039dcd942b8bc588ab229f32', '2026-12-25 17:26:03.078453+00', '20261221183000_doc_status_supplier_nomenclature', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('e9d22898-5e30-4bde-8c1b-abecdb1d1c41', '2d30ca2afbcedba8de980283d937ca8319d74252c07e542c055f4699174fd6f1', '2026-12-25 17:26:03.078453+00', '20261221235000_contact_requisites_status', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('2abed1c9-3733-4ca8-9aa9-2798b204dd58', '675d8d89d8f50dc3f3728e996aa2944262878ad6b7fcea98840a5e2938945462', '2026-12-25 17:26:03.078453+00', '20261222192000_handler_conditions', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f10005ba-663e-48e4-8624-224ea8532d82', 'bde9f6ed6baf7283b4980a91f7493222c783bb5f9b04d3cc6f962bd3cc2ede1c', '2026-12-25 17:26:03.078453+00', '20261222235500_contact_custom_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('904fb21b-3ac7-492b-a787-0122bd86e227', 'f0cc04e184bf0bf52f135fea7d6ce0d3de10b618f0cb520f3d7ef3be059e58d2', '2026-12-25 17:26:03.078453+00', '20261223003500_contact_additional_data', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d3dc966a-ef4c-425e-9e90-8989130e56a3', 'f972ec07ea83b60bd389170193db8c3b0a8209a041a92bece0cf9d693600b13d', '2026-12-25 17:26:03.078453+00', '20261223013000_access_direction_fields', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b569ba65-d39d-4ec2-840f-ba5605260cff', '3595bb6a3f297179012b8d7cb3aa2f18e076bdff2a6bc02ac1e4441a14d03d14', '2026-12-25 17:26:03.078453+00', '20261223014500_access_direction_show_tab', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('32a68c68-98e7-417d-bad3-0a2f3ad266ee', 'e405c2f363672e1de54d2180cd3bcc5cf0f0b9a8949d7119ed723fb2faf73aa4', '2026-12-25 17:26:03.078453+00', '20261223020000_contact_data_groups', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('858ee768-36d5-4d5c-9b0c-253c0a46c715', 'fb2b0a774517a190f421702cbe183e4d9008cd2dcef3295f3d53de6e8213a7a6', '2026-12-25 17:26:03.078453+00', '20261223021000_contact_group_show_in_contact', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('9aabfd1f-1c66-4a27-8fdd-4a969bc4d300', '846ce8f4c0046c31c644565d4dd99ba382542c68f9947a560d51c4cebfd191b7', '2026-12-25 17:26:03.078453+00', '20261223120000_computer_plugin_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('b484b2a1-fa57-42b3-bd5e-e30c9dd0b2e1', 'a31c0be28b3e1ad2c3511968c1be1199206fddd4da462600558e6055541fe5fd', '2026-12-25 17:26:03.078453+00', '20261224210000_wordpress_plugin', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('d02eeb89-23ef-4fe3-8cb4-6d577a587d17', 'cb6ad8b2688aa75952f36b0236d902ab87a96116b257ac48ca2a56dac3be2788', '2026-12-25 17:26:03.078453+00', '20261224230000_wordpress_sync_intervals', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('7ff8002c-e141-4da4-babd-7bfcad1fcfa3', '4f8b8fa534a3b14a15ead35ec454d0d073cdee9e37eee10d24be906bcaeebd20', '2026-12-25 17:26:03.078453+00', '20261225020000_discounts_wallet', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6a14af4d-5115-454d-b488-85562aa27909', 'c4e8b632f56a5128a0b248b0108b74f082ce2f35cfa4108091646587ddb19461', '2026-12-25 17:26:03.078453+00', '20261225024500_campaign_scope', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('3e41b5a5-453f-4216-8f25-6c5d75b4fd99', '5afad84bd5592d893dfec263c572e6dc3c55dc227a317e8e75cc92d21872cc39', '2026-12-25 17:26:03.078453+00', '20261225030000_vitrine_promo_settings', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('87b0f777-82f5-4f1c-9290-4823045ef0be', 'e047b94aaf00acf0febbcc7573269f7d79ef5143f187d4a50a41e815bc3af663', '2026-12-25 17:26:03.078453+00', '20261225061500_vitrine_promo_card_style', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('f3c61f2b-5f42-437c-a079-f42d5ffc1b6c', '1fa162af8b77fcbd7fc1193e935d6d561dd16dfea5d329b3f126dcf1fdffb50c', '2026-12-25 17:26:03.078453+00', '20261225170000_kanban_perf_index', NULL, NULL, '2026-12-25 17:26:03.078453+00', 1);
INSERT INTO public._prisma_migrations VALUES ('6b5a8fae-4175-434d-813d-6027f05de1b5', 'ef4d55a909003dd8cd78628353b929a8bc99c4e357941a5c585580bd7995def9', '2026-12-26 15:29:14.153111+00', '20261226080000_chat_enter_send_prefs', NULL, NULL, '2026-12-26 15:29:14.144024+00', 1);
INSERT INTO public._prisma_migrations VALUES ('4c04fce7-7f08-4acc-8cb9-f58c4fe2beb6', 'f314698826406a665c64075e87db217e9afdfb8a964afb4838c5dd88c422cb04', '2026-12-27 13:14:52.531136+00', '20261227130000_product_name_templates', NULL, NULL, '2026-12-27 13:14:52.513216+00', 1);


--
-- PostgreSQL database dump complete
--


