import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DirectInstalls from '../DirectInstalls.jsx';
import DirectOption from '../DirectOption.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useCatalog } from '../../context/CatalogContext.jsx';
import { appIdentity } from '../../lib/appIdentity.js';
import { suggestDescription } from '../../lib/describe.js';
import { NONE, chooseAll, chooseOne, isDirect, isDirectTogether } from '../../lib/directChoice.js';
import { directSummary, directText } from '../../lib/directText.js';
import { formatSize } from '../../lib/stageLabels.js';

/**
 * Library — the admin dashboard for putting software onto the drive.
 *
 * Three ways in, one result. Drop files on the zone, pick them with Windows'
 * own dialog, or copy a folder into `software/` in Explorer: all three end up
 * as the same folder-plus-`_app.json` layout on disk, and the third is picked
 * up by the folder watcher without anyone pressing anything.
 *
 * ONE ITEM vs MANY
 * ────────────────
 * A drop means two completely different things depending on how much lands,
 * and the form follows the drop rather than making the admin declare it:
 *
 *   one item      → one program. The full form: name, Arabic name, version,
 *                   description, custom icon.
 *   several items → several programs, one per item. Every detail is derived
 *                   from the file name that is already on disk, and the only
 *                   thing left to choose is the shelf they all land on. Filling
 *                   the same five fields twelve times is not a workflow.
 *
 * The batch reading is the default for a multi-item drop because it is what
 * a multi-item drop almost always is, and the one case it is not — an installer
 * plus the data folder it needs — is one click away on the switch in step 1.
 *
 * DOWNLOADED, OR INSTALLED BY THE APP
 * ───────────────────────────────────
 * That is the one thing no file name tells, so step 2 asks: for one program, or
 * for the whole batch with a bolt beside each item to make it an exception. For
 * what is in the library already there is the list behind "Direct install" in
 * the header (DirectInstalls.jsx).
 */

const EMPTY_FORM = { name: '', nameAr: '', version: '', desc: '' };
const ARCHIVE_EXT = /\.(zip|rar|7z|iso|tar|gz|cab)$/i;

/** What a single dropped item will become, derived from its own name. */
const deriveItem = (item) => ({
  path: item.path,
  fileName: item.name,
  directory: item.directory,
  size: item.size,
  ext: item.ext,
  name: item.suggestedName || item.name,
  version: item.suggestedVersion || '',
  kind: ARCHIVE_EXT.test(item.ext || '') ? 'reveal' : 'install',
  by: item.by, // who would install it, or null
});

export default function LibraryTab() {
  const { lang } = useLang();
  const { allCategories, apps, appCount, root, writable, skipped, rescan, loading } = useCatalog();
  const ar = lang === 'ar';

  const [sources, setSources] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [icon, setIcon] = useState(null); // { path, dataUrl }
  const [picked, setPicked] = useState([]); // ordered: [0] is the shelf it lives on
  const [newCategory, setNewCategory] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [notice, setNotice] = useState(null); // { kind, text }
  // "These several files are actually ONE program" — the escape hatch from the
  // batch reading of a multi-item drop.
  const [combine, setCombine] = useState(false);
  const [choice, setChoice] = useState(NONE); // which of them install directly
  const [managing, setManaging] = useState(false); // the list for the whole library

  const dragDepth = useRef(0);

  useEffect(() => {
    if (!window.serviceFlash?.library?.onProgress) return undefined;
    return window.serviceFlash.library.onProgress(setProgress);
  }, []);

  /* ── Picking files ───────────────────────────────────────────────── */

  const inspect = useCallback(async (paths) => {
    if (!paths?.length) return;
    const items = (await window.serviceFlash?.library?.inspect?.(paths)) || [];
    if (items.length === 0) return;

    setNotice(null);
    setSources((current) => {
      const seen = new Set(current.map((item) => item.path));
      return [...current, ...items.filter((item) => !seen.has(item.path))];
    });

    // Pre-fill from the first thing chosen, but never overwrite typing.
    setForm((current) =>
      current.name
        ? current
        : { ...current, name: items[0].suggestedName || '', version: items[0].suggestedVersion || '' },
    );
  }, []);

  const chooseFiles = useCallback(async () => {
    await inspect(await window.serviceFlash?.library?.pickFiles?.());
  }, [inspect]);

  const chooseFolder = useCallback(async () => {
    await inspect(await window.serviceFlash?.library?.pickFolder?.());
  }, [inspect]);

  const chooseIcon = useCallback(async () => {
    const result = await window.serviceFlash?.library?.pickIcon?.();
    if (result?.path) setIcon(result);
  }, []);

  /* ── Drag & drop ─────────────────────────────────────────────────── */

  const onDragEnter = useCallback((event) => {
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }, []);

  const onDragOver = useCallback((event) => {
    event.preventDefault();
    // Without this Windows shows the "move" cursor, which is a lie — the file
    // is copied into the library and the original is left alone.
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDragLeave = useCallback((event) => {
    event.preventDefault();
    // Dragging over a child fires leave on the parent — count instead of
    // clearing, or the zone flickers as the cursor crosses the inner text.
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }, []);

  const onDrop = useCallback((event) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    // Array.from, not the FileList itself: contextBridge can clone a File but
    // not a FileList, and handing it the latter silently loses every drop.
    const dropped = Array.from(event.dataTransfer?.files || []);
    const paths = window.serviceFlash?.library?.pathsFromDrop?.(dropped) || [];
    if (paths.length === 0) {
      setNotice({ kind: 'error', text: ar ? 'تعذّر قراءة العناصر المسحوبة.' : 'Those items could not be read.' });
      return;
    }
    inspect(paths);
  }, [inspect, ar]);

  /* ── Categories ──────────────────────────────────────────────────── */

  const toggleCategory = useCallback((id) => {
    setPicked((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }, []);

  /** Moves a chosen category to the front — that is the folder it lives in. */
  const makePrimary = useCallback((id) => {
    setPicked((current) => [id, ...current.filter((value) => value !== id)]);
  }, []);

  const addCategory = useCallback(async () => {
    const label = newCategory.trim();
    if (!label) return;
    const result = await window.serviceFlash?.library?.createCategory?.({ name: label });
    if (result?.ok) {
      setNewCategory('');
      // The catalog refreshes itself — main broadcasts catalog:changed.
      setPicked((current) => (current.includes(result.id) ? current : [...current, result.id]));
    } else {
      setNotice({ kind: 'error', text: result?.error || (ar ? 'تعذّر إنشاء الفئة.' : 'Could not create the category.') });
    }
  }, [newCategory, ar]);

  const categoryById = useMemo(
    () => new Map(allCategories.map((category) => [category.id, category])),
    [allCategories],
  );

  const label = useCallback(
    (id) => {
      const category = categoryById.get(id);
      if (!category) return id;
      return ar && category.nameAr ? category.nameAr : category.name;
    },
    [categoryById, ar],
  );

  /* ── Derived state ───────────────────────────────────────────────── */

  const totalBytes = useMemo(
    () => sources.reduce((sum, item) => sum + (item.size || 0), 0),
    [sources],
  );

  // More than one thing was chosen, so this is a batch unless told otherwise.
  const multiple = sources.length > 1;
  const isBatch = multiple && !combine;

  const batchItems = useMemo(
    () => (isBatch ? sources.map(deriveItem) : []),
    [isBatch, sources],
  );

  const isArchive = sources.length > 0 && sources.every((item) => ARCHIVE_EXT.test(item.ext || ''));

  // Several files that make up one program are installed by whichever can be.
  const by = sources.length > 0 ? sources.find((item) => item.by)?.by ?? null : undefined;
  const installsDirectly = isDirectTogether(choice, sources);

  const ableItems = batchItems.filter((item) => item.by);
  const directItems = batchItems.filter((item) => isDirect(choice, item));

  // What the library holds already.
  const able = useMemo(() => [...apps.values()].filter((app) => app.canInstall), [apps]);
  const directCount = able.filter((app) => app.directInstall).length;

  const placeholderDesc = useMemo(
    () => suggestDescription({
      name: form.name.trim() || (ar ? 'البرنامج' : 'This app'),
      categoryName: picked.length ? label(picked[0]) : '',
      kind: isArchive ? 'reveal' : 'install',
    }, lang),
    [form.name, picked, label, isArchive, lang, ar],
  );

  // What is still missing, in the order the form asks for it. Only the first
  // one is ever shown — a disabled button should say what to do next, not
  // present a scorecard. A batch never asks for a name: it derives one per app.
  const missing = [
    !writable && (ar
      ? 'مجلد البرامج للقراءة فقط — لا يمكن الإضافة إليه'
      : 'The software folder is read-only — nothing can be added to it'),
    sources.length === 0 && (ar ? 'اختر ملفات البرنامج أولاً' : 'Choose the program files first'),
    !isBatch && form.name.trim().length === 0 && (ar ? 'اكتب اسم البرنامج' : 'Give the app a name'),
    picked.length === 0 && (ar ? 'اختر فئة واحدة على الأقل' : 'Pick at least one category'),
  ].filter(Boolean);

  const canSubmit = missing.length === 0 && !busy;

  const reset = useCallback(() => {
    setSources([]);
    setForm(EMPTY_FORM);
    setIcon(null);
    setPicked([]);
    setProgress(null);
    setCombine(false);
    setChoice(NONE);
  }, []);

  const removeSource = useCallback((path) => {
    setSources((current) => current.filter((entry) => entry.path !== path));
  }, []);

  /* ── Submitting ──────────────────────────────────────────────────── */

  const categoryNames = useMemo(
    () => Object.fromEntries(allCategories.map((category) => [category.id, category.name])),
    [allCategories],
  );

  const submitOne = useCallback(async () => {
    const result = await window.serviceFlash?.library?.add?.({
      sources: sources.map((item) => item.path),
      name: form.name.trim(),
      nameAr: form.nameAr.trim(),
      version: form.version.trim(),
      // An empty box means "use the generic line" — store the suggestion so the
      // description is real text on disk, not something regenerated every run.
      desc: form.desc.trim() || placeholderDesc,
      categories: picked,
      categoryNames,
      iconPath: icon?.path || null,
      directInstall: installsDirectly,
    });

    if (result?.ok) {
      return {
        kind: 'ok',
        text: ar
          ? `أُضيف "${result.name}" وظهر في القائمة مباشرة (${picked.length} فئة).`
          : `“${result.name}” is in the list now — ${picked.length} ${picked.length === 1 ? 'category' : 'categories'}, no restart needed.`,
      };
    }
    return result;
  }, [sources, form, placeholderDesc, picked, categoryNames, icon, installsDirectly, ar]);

  const submitMany = useCallback(async () => {
    const shelf = label(picked[0]);
    const result = await window.serviceFlash?.library?.addMany?.({
      items: batchItems.map((item) => ({
        sources: [item.path],
        name: item.name,
        version: item.version,
        desc: suggestDescription({ name: item.name, categoryName: shelf, kind: item.kind }, lang),
        directInstall: isDirect(choice, item),
      })),
      categories: picked,
      categoryNames,
    });

    if (result?.cancelled) return result;

    const addedCount = result?.added?.length || 0;
    const failed = result?.failed || [];

    if (addedCount > 0 && failed.length === 0) {
      return {
        kind: 'ok',
        text: ar
          ? `أُضيف ${addedCount} برنامج إلى "${shelf}" — كلها ظهرت في القائمة.`
          : `${addedCount} apps added to “${shelf}” — all of them are in the list now.`,
      };
    }
    if (addedCount > 0) {
      return {
        kind: 'warn',
        keep: true,
        text: ar
          ? `أُضيف ${addedCount} من ${result.count}. تعذّرت إضافة: ${failed.map((f) => f.name).join('، ')}`
          : `${addedCount} of ${result.count} added. These could not be added: ${failed.map((f) => f.name).join(', ')}`,
      };
    }
    return { ok: false, error: failed[0]?.error || result?.error };
  }, [batchItems, choice, picked, categoryNames, label, lang, ar]);

  const submit = useCallback(async () => {
    if (!canSubmit) return;
    setBusy(true);
    setNotice(null);
    setProgress({ stage: 'preparing', percent: 0 });

    let outcome;
    try {
      outcome = isBatch ? await submitMany() : await submitOne();
    } catch (err) {
      outcome = { ok: false, error: err.message };
    }
    setBusy(false);

    if (outcome?.kind) {
      setNotice({ kind: outcome.kind, text: outcome.text });
      // A partial batch keeps the failures on screen so they can be retried
      // without hunting them down in Explorer again.
      if (!outcome.keep) reset();
      else setProgress(null);
    } else if (outcome?.cancelled) {
      setProgress(null);
    } else {
      setNotice({ kind: 'error', text: outcome?.error || (ar ? 'تعذّرت الإضافة.' : 'Could not add the app.') });
      setProgress(null);
    }
  }, [canSubmit, isBatch, submitMany, submitOne, reset, ar]);

  const preview = appIdentity(form.name.trim() || sources[0]?.suggestedName || '');

  return (
    <div
      className={`library${dragging ? ' is-dragging' : ''}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className="lib-head">
        <span className="lib-head__icon">
          <i className="ti ti-books" aria-hidden="true" />
        </span>
        <div className="lib-head__text">
          <h2 className="lib-head__title">{ar ? 'مكتبة البرامج' : 'Software library'}</h2>
          <bdi className="lib-head__path bidi" title={root || ''}>
            {root || (ar ? 'لم يُعثر على مجلد البرامج' : 'No software folder found')}
          </bdi>
        </div>
        <dl className="lib-head__stats">
          <div>
            <dt>{ar ? 'برنامج' : 'Apps'}</dt>
            <dd>{appCount}</dd>
          </div>
          <div>
            <dt>{ar ? 'فئة' : 'Categories'}</dt>
            <dd>{allCategories.length}</dd>
          </div>
        </dl>
        <div className="lib-head__actions">
          {able.length > 0 && (
            <button type="button" className="btn btn--quiet lib-direct" onClick={() => setManaging(true)}>
              <i className="ti ti-bolt" aria-hidden="true" />
              {ar ? 'التثبيت المباشر' : 'Direct install'}
              <span className="lib-direct__count">{`${directCount}/${able.length}`}</span>
            </button>
          )}
          <button type="button" className="btn btn--quiet" onClick={() => window.serviceFlash?.openSoftwareFolder?.()}>
            <i className="ti ti-folder-open" aria-hidden="true" />
            {ar ? 'فتح المجلد' : 'Open folder'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={rescan} disabled={loading}>
            <i className={`ti ${loading ? 'ti-loader-2 spin' : 'ti-refresh'}`} aria-hidden="true" />
            {ar ? 'إعادة فحص' : 'Rescan'}
          </button>
        </div>
      </header>

      {notice && (
        <div className={`lib-notice lib-notice--${notice.kind}`} role="status">
          <i className={`ti ${notice.kind === 'ok' ? 'ti-circle-check' : 'ti-alert-triangle'}`} aria-hidden="true" />
          <span>{notice.text}</span>
          <button type="button" className="lib-notice__close" onClick={() => setNotice(null)} aria-label={ar ? 'إغلاق' : 'Dismiss'}>
            <i className="ti ti-x" aria-hidden="true" />
          </button>
        </div>
      )}

      {!writable && root && (
        <div className="lib-notice lib-notice--warn" role="status">
          <i className="ti ti-lock" aria-hidden="true" />
          <span>
            {ar
              ? 'مجلد البرامج للقراءة فقط — يمكن التصفّح والتنزيل، لكن الإضافة تتطلّب فك حماية الكتابة أو تشغيل التطبيق كمسؤول.'
              : 'The software folder is read-only — browsing and downloading still work, but adding needs the drive unlocked or the app run as administrator.'}
          </span>
        </div>
      )}

      {skipped.length > 0 && (
        <div className="lib-notice lib-notice--warn" role="status">
          <i className="ti ti-folder-question" aria-hidden="true" />
          <span>
            {ar
              ? `${skipped.length} مجلد فارغ لم يظهر في القائمة: ${skipped.map((s) => s.folder).join('، ')}`
              : `${skipped.length} empty ${skipped.length === 1 ? 'folder is' : 'folders are'} not listed: ${skipped.map((s) => s.folder).join(', ')}`}
          </span>
        </div>
      )}

      {/* ── Steps ───────────────────────────────────────────────────── */}
      <div className="lib-main">
          {/* Step 1 — files */}
          <section className="lib-step lib-step--files">
            <header className="lib-step__head">
              <span className="lib-step__num">1</span>
              <h3 className="lib-step__title">{ar ? 'ملفات البرنامج' : 'Program files'}</h3>
              {sources.length > 0 && (
                <button type="button" className="lib-step__clear" onClick={() => setSources([])} disabled={busy}>
                  {ar ? 'إزالة الكل' : 'Remove all'}
                </button>
              )}
            </header>

            <div className={`dropzone${dragging ? ' is-over' : ''}${sources.length ? ' is-compact' : ''}`}>
              <i className={`ti ${dragging ? 'ti-package-import' : 'ti-cloud-upload'} dropzone__icon`} aria-hidden="true" />
              <p className="dropzone__title">
                {dragging
                  ? (ar ? 'أفلت هنا' : 'Drop them here')
                  : (ar ? 'اسحب أي ملفات أو مجلدات إلى هنا' : 'Drag any files or folders here')}
              </p>
              <p className="dropzone__sub">
                {ar
                  ? 'ملف واحد = برنامج واحد. عدة ملفات = عدة برامج تُضاف دفعة واحدة، ويكفي اختيار الفئة.'
                  : 'One item is one program. Several items become several programs in one go — all you pick is the category.'}
              </p>
              <div className="dropzone__actions">
                <button type="button" className="btn btn--ghost" onClick={chooseFiles} disabled={busy}>
                  <i className="ti ti-file-plus" aria-hidden="true" />
                  {ar ? 'اختيار ملفات' : 'Choose files'}
                </button>
                <button type="button" className="btn btn--ghost" onClick={chooseFolder} disabled={busy}>
                  <i className="ti ti-folder-plus" aria-hidden="true" />
                  {ar ? 'اختيار مجلد' : 'Choose a folder'}
                </button>
              </div>
            </div>

            {/* The different feedback a multi-item drop earns: it says what is
                about to happen, and offers the one alternative reading. */}
            {multiple && (
              <div className={`lib-mode${isBatch ? ' is-batch' : ''}`}>
                <i className={`ti ${isBatch ? 'ti-stack-2' : 'ti-package'} lib-mode__icon`} aria-hidden="true" />
                <div className="lib-mode__text">
                  <strong className="lib-mode__title">
                    {isBatch
                      ? (ar
                        ? `${sources.length} عناصر — سيُضاف كل عنصر كبرنامج مستقل`
                        : `${sources.length} items — each one becomes its own program`)
                      : (ar
                        ? `${sources.length} عناصر — ستُدمج في برنامج واحد`
                        : `${sources.length} items — combined into a single program`)}
                  </strong>
                  <span className="lib-mode__sub">
                    {isBatch
                      ? (ar
                        ? 'الاسم والإصدار والوصف تُؤخذ تلقائياً من أسماء الملفات، والفئة من اختيارك.'
                        : 'Name, version and description are taken from the file names. The category is yours to choose.')
                      : (ar
                        ? 'مناسب لمثبّت مع ملفاته المرافقة — املأ التفاصيل في الخطوة 2.'
                        : 'Right for an installer plus the files it needs — fill in the details in step 2.')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn--quiet"
                  onClick={() => setCombine((value) => !value)}
                  disabled={busy}
                >
                  <i className={`ti ${isBatch ? 'ti-package' : 'ti-stack-2'}`} aria-hidden="true" />
                  {isBatch
                    ? (ar ? 'دمجها كبرنامج واحد' : 'Combine into one')
                    : (ar ? 'فصلها كبرامج مستقلة' : 'Split into separate apps')}
                </button>
              </div>
            )}

            {sources.length > 0 && !isBatch && (
              <ul className="lib-files">
                {sources.map((item) => (
                  <li className="lib-file" key={item.path}>
                    <i className={`ti ${item.directory ? 'ti-folder' : 'ti-file'} lib-file__icon`} aria-hidden="true" />
                    <bdi className="lib-file__name bidi" title={item.path}>{item.name}</bdi>
                    <span className="lib-file__size">
                      {item.directory ? (ar ? 'مجلد' : 'folder') : formatSize(item.size)}
                    </span>
                    <button
                      type="button"
                      className="lib-file__remove"
                      onClick={() => removeSource(item.path)}
                      aria-label={ar ? 'إزالة' : 'Remove'}
                      disabled={busy}
                    >
                      <i className="ti ti-x" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* The batch list is the preview: exactly the rows that will appear
                in the catalog, with the names the scanner derived. */}
            {isBatch && (
              <ul className="lib-batch">
                {batchItems.map((item, index) => {
                  const identity = appIdentity(item.name);
                  return (
                    <li className="lib-batchrow" key={item.path}>
                      <span className="lib-batchrow__num">{index + 1}</span>
                      <span
                        className="app-icon app-icon--sm app-icon--letter"
                        style={{ '--avatar-h': identity.hue }}
                        aria-hidden="true"
                      >
                        {identity.initial}
                      </span>
                      <span className="lib-batchrow__body">
                        <bdi className="lib-batchrow__name bidi">{item.name}</bdi>
                        <bdi className="lib-batchrow__meta bidi" title={item.path}>
                          {[
                            item.version,
                            item.directory ? (ar ? 'مجلد' : 'folder') : formatSize(item.size),
                            item.kind === 'reveal' ? (ar ? 'أرشيف' : 'archive') : null,
                          ].filter(Boolean).join(' · ')}
                        </bdi>
                      </span>
                      {item.by && (
                        <button
                          type="button"
                          className="lib-bolt"
                          onClick={() => setChoice((current) => chooseOne(current, item.path))}
                          aria-pressed={isDirect(choice, item)}
                          aria-label={`${ar ? 'التثبيت مباشرة' : 'Install directly'}: ${item.name}`}
                          title={directText({ on: isDirect(choice, item), by: item.by }, lang)}
                          disabled={busy}
                        >
                          <i className="ti ti-bolt" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="lib-file__remove"
                        onClick={() => removeSource(item.path)}
                        aria-label={ar ? 'إزالة' : 'Remove'}
                        disabled={busy}
                      >
                        <i className="ti ti-x" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Step 2 — identity. A batch derives all of this, so the step is
              replaced by a one-line note rather than a wall of dead inputs. */}
          {isBatch ? (
            <section className="lib-step lib-step--auto lib-step--details">
              <header className="lib-step__head">
                <span className="lib-step__num">2</span>
                <h3 className="lib-step__title">{ar ? 'التفاصيل — تلقائية' : 'Details — automatic'}</h3>
                <span className="lib-step__note">
                  {ar ? `${batchItems.length} برنامج` : `${batchItems.length} apps`}
                </span>
              </header>
              <p className="lib-auto">
                <i className="ti ti-wand" aria-hidden="true" />
                <span>
                  {ar
                    ? 'يُشتق الاسم والإصدار من اسم كل ملف، وتُقرأ الأيقونة من المثبّت نفسه، ويُكتب وصف مناسب لكل برنامج. اضبط أي تفصيل لاحقاً من صفحة البرنامج.'
                    : 'Each name and version comes from its own file name, the icon is read out of the installer itself, and a description is written for each one. Anything can be adjusted afterwards from the app’s own page.'}
                </span>
              </p>
              <DirectOption
                several
                on={directItems.length > 0 && directItems.length === ableItems.length}
                mixed={directItems.length > 0 && directItems.length < ableItems.length}
                onChange={(on) => setChoice(chooseAll(on))}
                text={directSummary({ direct: directItems.length, able: ableItems.length, total: batchItems.length }, lang)}
                disabled={busy || ableItems.length === 0}
              />
            </section>
          ) : (
          <section className="lib-step lib-step--details">
            <header className="lib-step__head">
              <span className="lib-step__num">2</span>
              <h3 className="lib-step__title">{ar ? 'اسم البرنامج وتفاصيله' : 'Name and details'}</h3>
            </header>

            <div className="field">
              <label className="field__label" htmlFor="lib-name">
                {ar ? 'اسم البرنامج' : 'App name'} <span className="field__req">*</span>
              </label>
              <input
                id="lib-name"
                className="field__input"
                value={form.name}
                onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                placeholder={ar ? 'مثال: Adobe Photoshop' : 'e.g. Adobe Photoshop'}
                spellCheck="false"
                disabled={busy}
              />
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field__label" htmlFor="lib-name-ar">{ar ? 'الاسم بالعربية' : 'Arabic name'}</label>
                <input
                  id="lib-name-ar"
                  className="field__input"
                  value={form.nameAr}
                  onChange={(e) => setForm((c) => ({ ...c, nameAr: e.target.value }))}
                  placeholder={ar ? 'اختياري' : 'optional'}
                  dir="rtl"
                  disabled={busy}
                />
              </div>
              <div className="field field--narrow">
                <label className="field__label" htmlFor="lib-version">{ar ? 'الإصدار' : 'Version'}</label>
                <input
                  id="lib-version"
                  className="field__input"
                  value={form.version}
                  onChange={(e) => setForm((c) => ({ ...c, version: e.target.value }))}
                  placeholder="2026.1"
                  spellCheck="false"
                  disabled={busy}
                />
              </div>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="lib-desc">{ar ? 'الوصف' : 'Description'}</label>
              <textarea
                id="lib-desc"
                className="field__input field__input--area"
                value={form.desc}
                onChange={(e) => setForm((c) => ({ ...c, desc: e.target.value }))}
                placeholder={placeholderDesc}
                rows={3}
                disabled={busy}
              />
              <p className="field__hint">
                {ar
                  ? 'اتركه فارغاً ليُكتب الوصف العام الظاهر في المعاينة.'
                  : 'Leave it empty and the generic line shown in the preview is written instead.'}
              </p>
            </div>

            <div className="lib-iconpick">
              {icon?.dataUrl ? (
                <span className="app-icon app-icon--lg">
                  <img className="app-icon__img" src={icon.dataUrl} alt="" />
                </span>
              ) : (
                <span
                  className="app-icon app-icon--lg app-icon--letter"
                  style={{ '--avatar-h': preview.hue }}
                  aria-hidden="true"
                >
                  {preview.initial}
                </span>
              )}
              <div className="lib-iconpick__text">
                <span className="lib-iconpick__label">{ar ? 'الأيقونة' : 'Icon'}</span>
                <p className="lib-iconpick__hint">
                  {icon
                    ? (ar ? 'أيقونة مخصّصة مختارة.' : 'Using the image you chose.')
                    : (ar
                      ? 'بدون اختيار: تُؤخذ الأيقونة من ملف التثبيت، وإلا يُستخدم الحرف الأول من الاسم كما في المربّع المجاور.'
                      : 'With none chosen, the installer’s own icon is used — and failing that, the lettered tile shown here.')}
                </p>
              </div>
              <div className="lib-iconpick__buttons">
                <button type="button" className="btn btn--quiet" onClick={chooseIcon} disabled={busy}>
                  <i className="ti ti-photo" aria-hidden="true" />
                  {ar ? 'اختيار صورة' : 'Choose image'}
                </button>
                {icon && (
                  <button type="button" className="btn btn--quiet" onClick={() => setIcon(null)} disabled={busy}>
                    <i className="ti ti-x" aria-hidden="true" />
                    {ar ? 'إزالة' : 'Clear'}
                  </button>
                )}
              </div>
            </div>

            <DirectOption
              on={installsDirectly}
              onChange={(on) => setChoice(chooseAll(on))}
              text={directText({ on: installsDirectly, by }, lang)}
              disabled={busy || by === null}
            />
          </section>
          )}

          {/* Step 3 — categories */}
          <section className="lib-step lib-step--categories">
            <header className="lib-step__head">
              <span className="lib-step__num">3</span>
              <h3 className="lib-step__title">{ar ? 'الفئات' : 'Categories'}</h3>
              <span className="lib-step__note">
                {isBatch
                  ? (ar ? 'تُطبَّق على كل البرامج المحددة' : 'Applied to every app in this batch')
                  : (ar ? 'يمكن اختيار أكثر من فئة — نسخة واحدة فقط تُخزَّن' : 'More than one is fine — only one copy is stored')}
              </span>
            </header>

            <div className="chiprow chiprow--pick">
              {allCategories.map((category) => {
                const active = picked.includes(category.id);
                return (
                  <button
                    key={category.id}
                    type="button"
                    className={`chip${active ? ' is-active' : ''}`}
                    onClick={() => toggleCategory(category.id)}
                    aria-pressed={active}
                    disabled={busy}
                  >
                    <i className={`ti ${active ? 'ti-check' : category.icon || 'ti-folder'}`} aria-hidden="true" />
                    {ar && category.nameAr ? category.nameAr : category.name}
                    {category.count > 0 && <span className="chip__count">{category.count}</span>}
                  </button>
                );
              })}
            </div>

            {picked.length > 0 && (
              <div className="lib-picked">
                {picked.map((id, index) => (
                  <span key={id} className={`lib-pick${index === 0 ? ' is-primary' : ''}`}>
                    <i className={`ti ${index === 0 ? 'ti-folder-filled' : 'ti-link'}`} aria-hidden="true" />
                    <span className="lib-pick__name">{label(id)}</span>
                    <span className="lib-pick__role">
                      {index === 0
                        ? (ar ? 'يُحفظ هنا' : 'stored here')
                        : (ar ? 'يظهر أيضاً' : 'also shown')}
                    </span>
                    {index > 0 && (
                      <button
                        type="button"
                        className="lib-pick__btn"
                        onClick={() => makePrimary(id)}
                        title={ar ? 'اجعلها فئة التخزين' : 'Store the app here instead'}
                        disabled={busy}
                      >
                        <i className="ti ti-arrow-up" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="lib-pick__btn"
                      onClick={() => toggleCategory(id)}
                      aria-label={ar ? 'إزالة' : 'Remove'}
                      disabled={busy}
                    >
                      <i className="ti ti-x" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="lib-newcat">
              <input
                className="field__input"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addCategory()}
                placeholder={ar ? 'إنشاء فئة جديدة…' : 'Create a new category…'}
                disabled={busy}
              />
              <button type="button" className="btn btn--quiet" onClick={addCategory} disabled={!newCategory.trim() || busy}>
                <i className="ti ti-plus" aria-hidden="true" />
                {ar ? 'إضافة فئة' : 'Add category'}
              </button>
            </div>
          </section>
      </div>

      {/* ── Footer ──────────────────────────────────────────────────── */}
      <footer className="lib-footer">
        {busy && progress ? (
          <div className="lib-progress">
            <div className="lib-progress__top">
              <span>
                {progress.count > 1 && (
                  <span className="lib-progress__step">
                    {ar ? `${progress.index}/${progress.count}` : `${progress.index}/${progress.count}`}
                  </span>
                )}
                {progress.message || (ar ? 'جارٍ النسخ…' : 'Copying…')}
              </span>
              <span className="lib-progress__pct">{progress.percent ?? 0}%</span>
            </div>
            <div className="lib-progress__track">
              <div className="lib-progress__fill" style={{ width: `${progress.percent ?? 0}%` }} />
            </div>
            {progress.total > 0 && (
              <bdi className="lib-progress__bytes bidi">
                {formatSize(progress.copied)} / {formatSize(progress.total)}
              </bdi>
            )}
          </div>
        ) : (
          <p className={`lib-footer__status${canSubmit ? ' is-ready' : ''}`}>
            <i className={`ti ${canSubmit ? 'ti-circle-check' : 'ti-info-circle'}`} aria-hidden="true" />
            {canSubmit
              ? (isBatch
                ? (ar
                  ? `${batchItems.length} برنامج → ${picked.map(label).join('، ')}${totalBytes ? ` · ${formatSize(totalBytes)}` : ''}`
                  : `${batchItems.length} apps → ${picked.map(label).join(', ')}${totalBytes ? ` · ${formatSize(totalBytes)}` : ''}`)
                : (ar
                  ? `${form.name.trim()} → ${picked.map(label).join('، ')}${totalBytes ? ` · ${formatSize(totalBytes)}` : ''}`
                  : `${form.name.trim()} → ${picked.map(label).join(', ')}${totalBytes ? ` · ${formatSize(totalBytes)}` : ''}`))
              : missing[0]}
          </p>
        )}

        <div className="lib-footer__actions">
          {busy ? (
            <button type="button" className="btn btn--ghost" onClick={() => window.serviceFlash?.library?.cancelAdd?.()}>
              <i className="ti ti-x" aria-hidden="true" />
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={reset}
              disabled={sources.length === 0 && !form.name && picked.length === 0}
            >
              {ar ? 'تفريغ' : 'Clear'}
            </button>
          )}
          <button type="button" className="btn btn--primary btn--lg" onClick={submit} disabled={!canSubmit}>
            <i className={`ti ${busy ? 'ti-loader-2 spin' : 'ti-plus'}`} aria-hidden="true" />
            {isBatch
              ? (ar ? `إضافة ${batchItems.length} برنامج` : `Add ${batchItems.length} apps`)
              : (ar ? 'إضافة إلى المكتبة' : 'Add to library')}
          </button>
        </div>
      </footer>

      {managing && createPortal(
        <DirectInstalls onClose={() => setManaging(false)} />,
        document.querySelector('.app-shell'),
      )}
    </div>
  );
}
