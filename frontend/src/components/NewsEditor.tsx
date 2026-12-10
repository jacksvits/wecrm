import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { NewsCategory, NewsTag } from '../types';
import ReactQuill from './LazyQuill' ;

const quillModules = {
  toolbar: [
    ['bold', 'italic', 'underline', 'strike'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['link'],
    ['clean'],
  ],
};

const quillFormats = ['bold', 'italic', 'underline', 'strike', 'list', 'bullet', 'link', 'image'];

export function NewsEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  // Поля формы
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [labels, setLabels] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [pinnedToHome, setPinnedToHome] = useState(false);
  const [publishedAt, setPublishedAt] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const contentQuillRef = useRef<any>(null);
  const contentImageInputRef = useRef<HTMLInputElement>(null);
  const [uploadingContentImage, setUploadingContentImage] = useState(false);

  // Справочники
  const [categories, setCategories] = useState<NewsCategory[]>([]);
  const [tags, setTags] = useState<NewsTag[]>([]);

  // Состояния UI
  const [saving, setSaving] = useState(false);
  // Публикация в ВК (плагин «ВК сообщество»)
  const [publishingVk, setPublishingVk] = useState(false);
  const [vkPublished, setVkPublished] = useState<{ postId: number; url: string; publishedAt: string; coverAsLink?: boolean; scheduled?: boolean } | null>(null);
  const [vkError, setVkError] = useState('');
  const [vkGroupId, setVkGroupId] = useState<number | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState('');
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showTagModal, setShowTagModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState('#007AFF');
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#10b981');

  // Загрузка справочников и данных для редактирования
  useEffect(() => {
    loadCategories();
    loadTags();
    if (isEdit && id) {
      loadNews();
    }
    // group_id нужен для ссылки на уже опубликованный пост
    api.vkCommunitySettings.get()
      .then(s => setVkGroupId(s?.groupId ?? null))
      .catch(() => setVkGroupId(null));
  }, [id]);

  const loadCategories = async () => {
    try {
      const data = await api.news.categories();
      setCategories(data || []);
    } catch {}
  };

  const loadTags = async () => {
    try {
      const data = await api.news.tags();
      setTags(data || []);
    } catch {}
  };

  const toLocalInput = (d?: string) => {
  if (!d) return '';
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
};

const loadNews = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const n = await api.news.get(id);
      setTitle(n.title || '');
      setSlug(n.slug || '');
      setSummary(n.summary || '');
      setContent(n.content || '');
      setCoverImage(n.coverImage || '');
      setCategoryId(n.categoryId || '');
      setSubcategoryId(n.subcategoryId || '');
      setSelectedTagIds(n.tags?.map((t: any) => t.id) || []);
      setLabels(n.labels?.join(', ') || '');
      setIsPublished(n.isPublished || false);
      setPinnedToHome(n.pinnedToHome || false);
      setPublishedAt(toLocalInput(n.publishedAt));
      setVkPublished(n.vkPostId && n.vkPublishedAt
        ? { postId: n.vkPostId, url: '', publishedAt: n.vkPublishedAt }
        : null);
      setVkError(n.vkPublishError || '');
    } catch (e: any) {
      setError('Не удалось загрузить новость');
    }
    setLoading(false);
  };

  const subcategories = categories.find(c => c.id === categoryId)?.subcategories || [];

  const { user } = useAuth();
  // Запрет создания новости без права у роли (дублируется проверкой 403 на backend)
  if (id === 'new' && user && user.role !== 'admin' && (user as any)?.canCreateNews === false) {
    return (
      <div style={{ maxWidth: 800, margin: '40px auto', padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
        У вашей роли нет права создавать новости
      </div>
    );
  }

  // Загрузка обложки новости (своя картинка вместо URL)
  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Можно загружать только изображения');
      return;
    }
    setError('');
    setUploadingCover(true);
    try {
      const att = await api.uploads.upload(file, 'news', id || `draft-${Date.now()}`);
      setCoverImage(att.path || '');
    } catch (err: any) {
      setError(err.message || 'Ошибка загрузки обложки');
    }
    setUploadingCover(false);
  };

  // Вставка изображения в полный текст новости: загрузка на сервер и embed в Quill
  const handleContentImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Можно загружать только изображения');
      return;
    }
    setError('');
    setUploadingContentImage(true);
    try {
      const att = await api.uploads.upload(file, 'news', id || `draft-${Date.now()}`);
      const editor = contentQuillRef.current?.getEditor();
      if (editor && att.path) {
        const range = editor.getSelection(true) || { index: editor.getLength(), length: 0 };
        editor.insertEmbed(range.index, 'image', att.path, 'user');
        editor.setSelection(range.index + 1, 0, 'silent');
        editor.focus();
      }
    } catch (err: any) {
      setError(err.message || 'Ошибка загрузки изображения');
    }
    setUploadingContentImage(false);
  };

  // Панель инструментов полного текста: базовая + кнопка вставки изображения
  // Конфиг Quill должен оставаться deep-equal-стабильным между рендерами:
  // react-quill сравнивает modules через deep-equal и пересоздаёт редактор,
  // если найдёт отличие. Инлайн-объект с функцией-обработчиком image давал
  // новую ссылку на каждый рендер -> редактор постоянно регенерировал,
  // тулбар пропадал и поле «Полный текст» было недоступно для ввода.
  // useMemo фиксирует ссылку (ref contentImageInputRef стабилен, замыкание безопасно).
  const contentQuillModules = useMemo(() => ({
    toolbar: {
      container: [
        ['bold', 'italic', 'underline', 'strike'],
        [{ list: 'ordered' }, { list: 'bullet' }],
        ['link', 'image'],
        ['clean'],
      ],
      handlers: {
        image: () => contentImageInputRef.current?.click(),
      },
    },
  }), []);

  const handleSave = async (publish: boolean = false) => {
    if (!title.trim()) {
      setError('Введите заголовок');
      return;
    }
    setError('');
    setSaving(true);

    try {
      const data = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        summary: summary.trim() || null,
        content: content.trim(),
        coverImage: coverImage.trim() || null,
        categoryId: categoryId || null,
        subcategoryId: subcategoryId || null,
        tagIds: selectedTagIds,
        labels: labels.split(',').map(l => l.trim()).filter(Boolean),
        isPublished: publish,
        pinnedToHome,
        publishedAt: publishedAt ? new Date(publishedAt).toISOString() : undefined,
      };

      if (isEdit && id) {
        await api.news.update(id, data);
      } else {
        await api.news.create(data);
      }
      navigate('/news');
    } catch (e: any) {
      setError(e.message || 'Ошибка сохранения');
    }
    setSaving(false);
  };

  // Публикация новости постом на стене группы ВК (кнопка «Опубликовать в ВК»)
  const handlePublishToVk = async () => {
    if (!id) return;
    if (vkPublished?.postId && !window.confirm('Новость уже публиковалась в ВК. Опубликовать ещё один пост?')) return;
    setVkError('');
    setPublishingVk(true);
    try {
      const res = await api.news.publishToVk(id);
      setVkPublished({ postId: res.postId, url: res.url, publishedAt: res.publishedAt, coverAsLink: res.coverAsLink, scheduled: res.scheduled });
    } catch (e: any) {
      setVkError(e.message || 'Не удалось опубликовать в ВК');
    }
    setPublishingVk(false);
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const slug = newCategoryName.toLowerCase()
        .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
        .replace(/^-|-$/g, '');
      const cat = await api.news.createCategory({
        name: newCategoryName.trim(),
        slug: slug + '-' + Date.now(),
        color: newCategoryColor,
      });
      setCategories([...categories, { ...cat, subcategories: [] }]);
      setNewCategoryName('');
      setShowCategoryModal(false);
    } catch (e: any) {
      alert(e.message || 'Ошибка создания категории');
    }
  };

  const handleCreateTag = async () => {
    if (!newTagName.trim()) return;
    try {
      const slug = newTagName.toLowerCase()
        .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
        .replace(/^-|-$/g, '');
      const tag = await api.news.createTag({
        name: newTagName.trim(),
        slug: slug + '-' + Date.now(),
        color: newTagColor,
      });
      setTags([...tags, tag]);
      setSelectedTagIds([...selectedTagIds, tag.id]);
      setNewTagName('');
      setShowTagModal(false);
    } catch (e: any) {
      alert(e.message || 'Ошибка создания тега');
    }
  };

  const toggleTag = (tagId: string) => {
    setSelectedTagIds(prev =>
      prev.includes(tagId) ? prev.filter(id => id !== tagId) : [...prev, tagId]
    );
  };

  if (loading) {
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Загрузка...</div>;
  }

  return (
    <div style={{ maxWidth: 800 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <button
          onClick={() => navigate('/news')}
          style={{ background: 'none', border: 'none', color: '#007AFF', cursor: 'pointer', fontSize: 14 }}
        >
          ← Назад к новостям
        </button>
        <h2 style={{ margin: 0, fontSize: 18 }}>
          {isEdit ? 'Редактировать новость' : 'Создать новость'}
        </h2>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px',
          borderRadius: 10,
          background: '#fee2e2',
          color: '#dc2626',
          marginBottom: 16,
          fontSize: 14,
        }}>
          {error}
        </div>
      )}

      {/* Заголовок */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          Заголовок *
        </label>
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Введите заголовок новости"
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            color: 'var(--text-color)',
            fontSize: 15,
            outline: 'none',
          }}
        />
      </div>

      {/* Slug */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          URL-идентификатор (slug)
        </label>
        <input
          type="text"
          value={slug}
          onChange={e => setSlug(e.target.value)}
          placeholder="автоматически из заголовка"
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            color: 'var(--text-muted)',
            fontSize: 14,
            outline: 'none',
          }}
        />
      </div>

      {/* Краткое описание */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          Краткое описание
        </label>
        <ReactQuill
          theme="snow"
          value={summary}
          onChange={setSummary}
          placeholder="Краткое описание для карточки новости"
          modules={quillModules}
          formats={quillFormats}
          style={{
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
          }}
        />
      </div>

      {/* Контент */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          Полный текст *
        </label>
        <ReactQuill
          ref={contentQuillRef}
          theme="snow"
          value={content}
          onChange={setContent}
          placeholder="Полный текст новости"
          modules={contentQuillModules}
          formats={quillFormats}
          style={{
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            minHeight: 200,
          }}
        />
        <input
          ref={contentImageInputRef}
          type="file"
          accept="image/*"
          onChange={handleContentImageUpload}
          style={{ display: 'none' }}
        />
        {uploadingContentImage && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
            Загрузка изображения...
          </div>
        )}
      </div>

      {/* Обложка */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          URL обложки
        </label>
        <input
          type="text"
          value={coverImage}
          onChange={e => setCoverImage(e.target.value)}
          placeholder="https://example.com/image.jpg"
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            color: 'var(--text-color)',
            fontSize: 14,
            outline: 'none',
          }}
        />
        {/* Загрузка своей картинки обложкой */}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => coverInputRef.current?.click()}
            disabled={uploadingCover}
            style={{
              padding: '8px 16px',
              borderRadius: 10,
              background: 'var(--bg-hover)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-color)',
              cursor: uploadingCover ? 'not-allowed' : 'pointer',
              fontSize: 13,
              opacity: uploadingCover ? 0.6 : 1,
            }}
          >
            {uploadingCover ? 'Загрузка...' : '🖼 Загрузить обложку'}
          </button>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            onChange={handleCoverUpload}
            style={{ display: 'none' }}
          />
          {coverImage && (
            <>
              <img
                src={coverImage}
                alt="Обложка"
                style={{
                  width: 72,
                  height: 44,
                  objectFit: 'cover',
                  borderRadius: 8,
                  border: '1px solid var(--border-color)',
                }}
              />
              <button
                type="button"
                onClick={() => setCoverImage('')}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  background: 'none',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                Убрать
              </button>
            </>
          )}
        </div>
      </div>

      {/* Категория и подкатегория */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Категория</label>
          <button
            onClick={() => setShowCategoryModal(true)}
            style={{ background: 'none', border: 'none', color: '#007AFF', cursor: 'pointer', fontSize: 12 }}
          >
            + Новая категория
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            value={categoryId}
            onChange={e => { setCategoryId(e.target.value); setSubcategoryId(''); }}
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: 10,
              border: '1px solid var(--border-color)',
              background: 'var(--bg-color)',
              color: 'var(--text-color)',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            <option value="">Без категории</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {subcategories.length > 0 && (
            <select
              value={subcategoryId}
              onChange={e => setSubcategoryId(e.target.value)}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontSize: 14,
                cursor: 'pointer',
              }}
            >
              <option value="">Без подкатегории</option>
              {subcategories.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Теги */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Теги</label>
          <button
            onClick={() => setShowTagModal(true)}
            style={{ background: 'none', border: 'none', color: '#007AFF', cursor: 'pointer', fontSize: 12 }}
          >
            + Новый тег
          </button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {tags.map(tag => {
            const selected = selectedTagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                onClick={() => toggleTag(tag.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 20,
                  border: `1px solid ${selected ? tag.color : 'var(--border-color)'}`,
                  background: selected ? tag.color + '20' : 'var(--bg-color)',
                  color: selected ? tag.color : 'var(--text-muted)',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: selected ? 600 : 400,
                  transition: 'all 0.15s',
                }}
              >
                #{tag.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Метки */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6, color: 'var(--text-muted)' }}>
          Метки (через запятую)
        </label>
        <input
          type="text"
          value={labels}
          onChange={e => setLabels(e.target.value)}
          placeholder="важно, срочно, архив"
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            color: 'var(--text-color)',
            fontSize: 14,
            outline: 'none',
          }}
        />
      </div>

      {/* Публикация */}
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
        <input
          type="checkbox"
          id="isPublished"
          checked={isPublished}
          onChange={e => setIsPublished(e.target.checked)}
          style={{ width: 18, height: 18, cursor: 'pointer' }}
        />
        <label htmlFor="isPublished" style={{ fontSize: 14, cursor: 'pointer', color: 'var(--text-color)' }}>
          Опубликовать сразу
        </label>
      </div>

      {/* Закрепление на главной */}
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
        <input
          type="checkbox"
          id="pinnedToHome"
          checked={pinnedToHome}
          onChange={e => setPinnedToHome(e.target.checked)}
          style={{ width: 18, height: 18, cursor: 'pointer' }}
        />
        <label htmlFor="pinnedToHome" style={{ fontSize: 14, cursor: 'pointer', color: 'var(--text-color)' }}>
          📌 Закрепить на главной
        </label>
      </div>

      {/* Дата публикации */}
      <div style={{ marginBottom: 24 }}>
        <label htmlFor="publishedAt" style={{ fontSize: 14, display: 'block', marginBottom: 6, color: 'var(--text-color)' }}>
          Дата публикации
        </label>
        <input
          type="datetime-local"
          id="publishedAt"
          value={publishedAt}
          onChange={e => setPublishedAt(e.target.value)}
          style={{
            padding: '8px 12px',
            border: '1px solid var(--border-color, #ddd)',
            borderRadius: 8,
            fontSize: 14,
            background: 'var(--bg-color, #fff)',
            color: 'var(--text-color)',
          }}
        />
        <div style={{ fontSize: 12, color: 'var(--text-muted, #888)', marginTop: 4 }}>
          Пусто — будет использовано время сохранения
        </div>
      </div>

      {/* Кнопки */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button
          onClick={() => handleSave(false)}
          disabled={saving}
          style={{
            padding: '10px 24px',
            borderRadius: 10,
            background: 'var(--bg-hover)',
            color: 'var(--text-color)',
            border: '1px solid var(--border-color)',
            cursor: saving ? 'not-allowed' : 'pointer',
            fontSize: 14,
            fontWeight: 500,
            opacity: saving ? 0.6 : 1,
          }}
        >
          {saving ? 'Сохранение...' : 'Сохранить черновик'}
        </button>
        <button
          onClick={() => handleSave(true)}
          disabled={saving}
          style={{
            padding: '10px 24px',
            borderRadius: 10,
            background: '#007AFF',
            color: '#fff',
            border: 'none',
            cursor: saving ? 'not-allowed' : 'pointer',
            fontSize: 14,
            fontWeight: 500,
            opacity: saving ? 0.6 : 1,
          }}
        >
          {saving ? 'Публикация...' : (isEdit ? 'Сохранить и опубликовать' : 'Опубликовать')}
        </button>
      </div>

      {/* Публикация в ВК */}
      {isEdit && (
        <div style={{ marginTop: 16 }}>
          <button
            onClick={handlePublishToVk}
            disabled={publishingVk || saving || !isPublished}
            title={!isPublished ? 'Сначала опубликуйте новость в CRM' : undefined}
            style={{
              padding: '10px 24px',
              borderRadius: 10,
              background: '#0077FF',
              color: '#fff',
              border: 'none',
              cursor: publishingVk || saving || !isPublished ? 'not-allowed' : 'pointer',
              fontSize: 14,
              fontWeight: 500,
              opacity: publishingVk || saving || !isPublished ? 0.6 : 1,
            }}
          >
            {publishingVk ? 'Публикация в ВК...' : '📣 Опубликовать в ВК'}
          </button>
          {vkPublished && vkGroupId && (
            <div style={{ marginTop: 10, fontSize: 13, color: 'var(--text-secondary)' }}>
              ✅ Пост в ВК создан:{" "}
              {vkPublished.scheduled && (
                <span style={{ color: "var(--text-secondary)" }}> (на стене появится через ~2 минуты — так превью обложки прикрепляется сразу)</span>
              )}
              <a
                href={vkPublished.url || `https://vk.com/wall-${vkGroupId}_${vkPublished.postId}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#007AFF' }}
              >
                открыть пост
              </a>
              {' · '}{new Date(vkPublished.publishedAt).toLocaleString('ru-RU')}
              {vkPublished.coverAsLink && (
                <div style={{ marginTop: 6, color: '#b45309', fontSize: 12 }}>
                  Обложка добавлена ссылкой-превью (вложения не доступны токену сообщества).
                </div>
              )}
            </div>
          )}
          {vkError && (
            <div style={{
              marginTop: 10,
              padding: '10px 14px',
              borderRadius: 10,
              background: '#fee2e2',
              color: '#dc2626',
              fontSize: 13,
            }}>
              Ошибка публикации в ВК: {vkError}
            </div>
          )}
        </div>
      )}

      {/* Модал создания категории */}
      {showCategoryModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }} onClick={() => setShowCategoryModal(false)}>
          <div style={{
            background: 'var(--bg-color)',
            borderRadius: 16,
            padding: 24,
            width: 360,
            border: '1px solid var(--border-color)',
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16 }}>Новая категория</h3>
            <input
              type="text"
              value={newCategoryName}
              onChange={e => setNewCategoryName(e.target.value)}
              placeholder="Название категории"
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontSize: 14,
                marginBottom: 12,
                outline: 'none',
              }}
            />
            <input
              type="color"
              value={newCategoryColor}
              onChange={e => setNewCategoryColor(e.target.value)}
              style={{ width: '100%', height: 40, borderRadius: 10, border: 'none', marginBottom: 16, cursor: 'pointer' }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowCategoryModal(false)}
                style={{ padding: '8px 16px', borderRadius: 8, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', cursor: 'pointer', fontSize: 13 }}
              >
                Отмена
              </button>
              <button
                onClick={handleCreateCategory}
                style={{ padding: '8px 16px', borderRadius: 8, background: '#007AFF', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 13 }}
              >
                Создать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Модал создания тега */}
      {showTagModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }} onClick={() => setShowTagModal(false)}>
          <div style={{
            background: 'var(--bg-color)',
            borderRadius: 16,
            padding: 24,
            width: 360,
            border: '1px solid var(--border-color)',
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16 }}>Новый тег</h3>
            <input
              type="text"
              value={newTagName}
              onChange={e => setNewTagName(e.target.value)}
              placeholder="Название тега"
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: 'var(--bg-color)',
                color: 'var(--text-color)',
                fontSize: 14,
                marginBottom: 12,
                outline: 'none',
              }}
            />
            <input
              type="color"
              value={newTagColor}
              onChange={e => setNewTagColor(e.target.value)}
              style={{ width: '100%', height: 40, borderRadius: 10, border: 'none', marginBottom: 16, cursor: 'pointer' }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowTagModal(false)}
                style={{ padding: '8px 16px', borderRadius: 8, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', cursor: 'pointer', fontSize: 13 }}
              >
                Отмена
              </button>
              <button
                onClick={handleCreateTag}
                style={{ padding: '8px 16px', borderRadius: 8, background: '#007AFF', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 13 }}
              >
                Создать
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
