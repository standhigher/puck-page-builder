import { Puck, usePuck } from "@puckeditor/core";
import { Badge, Banner, Button, ButtonGroup, Frame, Icon, InlineStack, Modal, Select, Text, TextField, Toast } from "@shopify/polaris";
import { DeleteIcon, DragHandleIcon, HideIcon, ViewIcon, ImageIcon, LayoutSectionIcon, ProductIcon, RedoIcon, TextIcon, UndoIcon, XIcon } from "@shopify/polaris-icons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CanvasSelectionContext, createPageDocumentPuckConfig } from "../../adapters/puck/page-document-config";
import { fromEngineData, toEngineData } from "../../adapters/puck/page-document";
import { parseProductReferences, toProductReferenceJson, validateFieldValue, validatePageDocumentWithRegistry, type ExtensionRegistry, type FieldConfig, type ValidationIssue } from "../../core/extensions";
import type { BlockNode, JsonValue, PageDocument } from "../../core/schema/page-document";
import { mergeThemeTokens, toThemeStyle, type ThemeTokenName, type ThemeTokens } from "../../core/theme";
import { EditorProvider, useEditorContext, type EditorLoadState } from "../context/EditorContext";
import { PageStatusCard } from "../components/PageStatusCard";
import type { AssetPickerAdapter, DraftPersistenceAdapter, DraftSaveResult, EditorSession, EditorSessionAdapter, EditorSessionState, PageStatus, ProductPickerAdapter, PublishAction } from "../contracts";
import { createAdminI18n, type AdminMessageKey } from "../i18n/admin";
import type { PageDocumentEditorPolicy } from "../policy";
import type { Device } from "../state/types";
import { CanvasLibraryDropTarget } from "./CanvasLibraryDropTarget";
import { AdaptiveIframe } from "./AdaptiveIframe";
import { beforeIdAfterPlacement, dropPlacement, libraryTypesInDocumentOrder } from "./drop-position";
import { scrollCanvasBlockIntoView } from "./canvas-scroll";

export type PageDocumentEditorShellProps = {
  initialDocument: PageDocument;
  iframe?: boolean;
  registry?: ExtensionRegistry;
  /** Limits the add-block library; existing document blocks remain editable. */
  availableBlockTypes?: readonly string[];
  /** Enables generic Variant and token-only style editing in the inspector. */
  appearanceControls?: boolean;
  /** Shows move, duplicate and delete buttons under the inspector; the block list keeps its own delete and drag controls. */
  inspectorActions?: boolean;
  /** Host rules that supplement block-declared operation and cardinality policies. */
  policy?: PageDocumentEditorPolicy;
  /** Copy or presentation overrides for the built-in, two-step deletion dialog. */
  deleteConfirmation?: DeleteConfirmationConfig;
  /** Presentation states are explicit so host applications can provide a consistent Admin experience. */
  loadState?: EditorLoadState;
  /** Language of editor controls only; does not translate or modify page content. */
  adminLocale?: string;
  onDocumentChange?: (document: PageDocument) => void;
  /** @deprecated Prefer draftPersistence so revision and edit-session metadata are preserved. */
  onSave?: (document: PageDocument) => Promise<void> | void;
  /** @deprecated Prefer publishAction so revision and edit-session metadata are preserved. */
  onPublish?: (document: PageDocument) => Promise<void> | void;
  /** Host-owned single-editor lock. Without this adapter the package stays backwards-compatible and editable. */
  sessionAdapter?: EditorSessionAdapter;
  onSessionStateChange?: (state: EditorSessionState) => void;
  /** Host-owned draft persistence used by the 800ms autosave path. */
  draftPersistence?: DraftPersistenceAdapter;
  draftRevision?: number;
  autoSave?: boolean;
  autoSaveDelayMs?: number;
  /** Host-owned atomic publish transaction. */
  publishAction?: PublishAction;
  /** Host-owned picker/uploader for shop-scoped assets. */
  assetPicker?: AssetPickerAdapter;
  /** External settings, keyed by block id (or block type for shared settings), outside document history and persistence. */
  inspectorSettings?: Record<string, {
    values: Record<string, JsonValue>;
    disabled?: boolean;
    onChange: (fieldName: string, value: JsonValue) => void;
    footer?: ReactNode;
  }>;
  /** Host-owned product picker. The shell only shows the selected snapshot and a button. */
  productPicker?: ProductPickerAdapter;
  /** Optional reusable page lifecycle summary. */
  pageStatus?: PageStatus;
  onBack?: () => void;
  onHistory?: (input: { document: PageDocument; draftRevision?: number; session?: EditorSession }) => void;
  onPreview?: (input: { document: PageDocument; draftRevision?: number; session?: EditorSession }) => Promise<void> | void;
  onAddToStore?: (input: { document: PageDocument; session?: EditorSession }) => Promise<void> | void;
};

export type DeleteConfirmationConfig = {
  title?: string;
  message?: (block: BlockNode) => ReactNode;
  cancelLabel?: string;
  confirmLabel?: string;
};

const deviceLabels: Record<Exclude<Device, "full">, "desktop" | "tablet" | "mobile"> = { desktop: "desktop", tablet: "tablet", mobile: "mobile" };
const compactLeftRailQuery = "(max-width: 1180px)";

function blockLabel(block: BlockNode, registry: ExtensionRegistry | undefined, i18n: ReturnType<typeof createAdminI18n>) {
  return blockTypeLabel(block.type, registry, i18n);
}

function blockTypeLabel(type: string, registry: ExtensionRegistry | undefined, i18n: ReturnType<typeof createAdminI18n>) {
  if (type === "core.text") return i18n.t("coreText");
  if (type === "core.image") return i18n.t("coreImage");
  return registry?.getBlock(type)?.label ?? type;
}

function validateDocumentBlocks(document: PageDocument, registry?: ExtensionRegistry): ValidationIssue[] {
  return registry ? validatePageDocumentWithRegistry(document, registry) : [];
}

type ManagedSession = { state: EditorSessionState; session?: EditorSession; message?: string; messageKey?: "lockLostHelp" | "lockAcquireFailed"; editorName?: string };

type CanvasZoom = "auto" | "50" | "70" | "100";

function canvasZoomValue(zoom: CanvasZoom, autoZoom: number) {
  return zoom === "auto" ? autoZoom : Number(zoom) / 100;
}

/** Apply the same transform-based zoom model used by Puck's canvas root. */
function CanvasNativeZoom({ zoom, frameRef, className, dataDevice, canvasThemeStyle, children }: { zoom: CanvasZoom; frameRef: RefObject<HTMLDivElement>; className: string; dataDevice: Device; canvasThemeStyle: React.CSSProperties; children: ReactNode }) {
  const scale = canvasZoomValue(zoom, 1);
  return <div ref={frameRef} className={className} data-device={dataDevice} data-zoom={zoom} data-puck-zoom={scale} style={{ ...canvasThemeStyle, transform: `scale(${scale})`, transformOrigin: "top center" }}>{children}</div>;
}

function useEditorSession(adapter: EditorSessionAdapter | undefined, pageId: string): ManagedSession {
  const [managed, setManaged] = useState<ManagedSession>(() => adapter ? { state: "acquiring" } : { state: "active" });

  useEffect(() => {
    let cancelled = false;
    let session: EditorSession | undefined;
    let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
    const stopHeartbeat = () => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    };
    if (!adapter) return;
    void adapter.acquire({ pageId }).then((result) => {
      if (cancelled) return;
      if (result.state !== "active") {
        setManaged({ state: result.state, message: result.message, editorName: result.state === "locked" ? result.editorName : undefined });
        return;
      }
      session = result.session;
      setManaged({ state: "active", session });
      if (!adapter.heartbeat) return;
      const heartbeat = () => {
        if (typeof navigator !== "undefined" && !navigator.onLine) return;
        void adapter.heartbeat?.({ pageId, session: result.session }).catch(() => {
          if (!cancelled) {
            stopHeartbeat();
            setManaged({ state: "lost", messageKey: "lockLostHelp" });
          }
        });
      };
      heartbeatTimer = setInterval(heartbeat, adapter.heartbeatIntervalMs ?? 30_000);
    }).catch(() => {
      if (!cancelled) setManaged({ state: "lost", messageKey: "lockAcquireFailed" });
    });
    return () => {
      cancelled = true;
      stopHeartbeat();
      if (session) void adapter.release?.({ pageId, session });
    };
  }, [adapter, pageId]);

  return managed;
}

export function PageDocumentEditorShell(props: PageDocumentEditorShellProps) {
  const { sessionAdapter, initialDocument, onSessionStateChange } = props;
  const managedSession = useEditorSession(sessionAdapter, initialDocument.pageId);
  const i18n = createAdminI18n(props.adminLocale);
  const sessionMessage = managedSession.message ?? (managedSession.messageKey ? i18n.t(managedSession.messageKey) : managedSession.editorName ? i18n.t("editingBy", { name: managedSession.editorName }) : undefined);
  useEffect(() => { onSessionStateChange?.(managedSession.state); }, [managedSession.state, onSessionStateChange]);
  return <EditorProvider initialDocument={props.initialDocument} registry={props.registry} policy={props.policy} loadState={props.loadState} sessionState={managedSession.state} session={managedSession.session} sessionMessage={sessionMessage} leaveWarning={i18n.t("leaveWarning")} onDocumentChange={props.onDocumentChange}>
    <PageDocumentEditor {...props} />
  </EditorProvider>;
}

function PageDocumentEditor({ iframe = true, registry, adminLocale, onSave, onPublish, draftPersistence, draftRevision: initialDraftRevision, autoSave = true, autoSaveDelayMs = 800, publishAction, assetPicker, inspectorSettings, productPicker, pageStatus, onBack, onHistory, onPreview, onAddToStore, deleteConfirmation, availableBlockTypes, appearanceControls = false, inspectorActions = true }: PageDocumentEditorShellProps) {
  const editor = useEditorContext();
  const editorRef = useRef(editor);
  useLayoutEffect(() => { editorRef.current = editor; }, [editor]);
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(compactLeftRailQuery);
    const collapseForNarrow = () => { if (media.matches) setLeftRailOpen(false); };
    collapseForNarrow();
    media.addEventListener("change", collapseForNarrow);
    return () => media.removeEventListener("change", collapseForNarrow);
  }, []);
  const [draggingLibraryType, setDraggingLibraryType] = useState<string | null>(null);
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const draggingBlockIdRef = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; edge: "before" | "after" } | null>(null);
  const canvasFrameRef = useRef<HTMLDivElement>(null);
  const [canvasMutationVersion, setCanvasMutationVersion] = useState(0);
  const [canvasResetVersion, setCanvasResetVersion] = useState(0);
  const [request, setRequest] = useState<"idle" | "saving" | "publishing">("idle");
  const [notice, setNotice] = useState<"saveFailed" | "publishFailed" | "published" | null>(null);
  const [draftRevision, setDraftRevision] = useState(initialDraftRevision);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [saveState, setSaveState] = useState<"dirty" | "saving" | "saved" | "failed" | "offline">("saved");
  const [zoom, setZoom] = useState<CanvasZoom>("auto");
  const [confirmBack, setConfirmBack] = useState(false);
  const i18n = createAdminI18n(adminLocale);
  const engineData = useMemo(() => toEngineData(editor.document, registry), [editor.document, registry]);
  const canvasThemeStyle = useMemo(() => {
    const template = editor.document.templateId ? registry?.getTemplate(editor.document.templateId) : undefined;
    return toThemeStyle(mergeThemeTokens(template?.theme, editor.document.theme));
  }, [editor.document, registry]);
  const validationIssues = useMemo(() => validateDocumentBlocks(editor.document, registry), [editor.document, registry]);
  const { confirmCanvasSelection, selectedBlockId, updateBlockProps, updateBlockPresentation } = editor;
  const updateFromCanvasInput = useCallback((id: string, props: Record<string, JsonValue>, preserveCanvasValue = false) => {
    // The DOM already contains this value. Sending it back through Puck would reset
    // the contenteditable caret after every keystroke.
    if (preserveCanvasValue) setCanvasMutationVersion((version) => version + 1);
    updateBlockProps(id, props);
  }, [updateBlockProps]);
  const resolveBlockPermissions = useCallback(({ id, type }: { id: string; type: string }) => ({
    duplicate: editorRef.current.canDuplicateBlock(id),
    delete: editorRef.current.canDeleteBlock(id),
    drag: editorRef.current.canDragBlock(id),
    edit: editorRef.current.isEditable,
    insert: editorRef.current.canAddBlock(type)
  }), []);
  // Keep the Puck config stable so active contenteditable nodes retain their caret.
  // eslint-disable-next-line react-hooks/refs
  const config = useMemo(() => createPageDocumentPuckConfig(confirmCanvasSelection, updateFromCanvasInput, registry, resolveBlockPermissions), [confirmCanvasSelection, registry, resolveBlockPermissions, updateFromCanvasInput]);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, []);

  const resolvedSaveState = !isOnline && editor.isDirty
    ? "offline"
    : saveState === "offline" && editor.isDirty
      ? "dirty"
      : saveState === "saved" && editor.isDirty
        ? "dirty"
        : saveState;

  const canPersistDraft = Boolean(draftPersistence || onSave);
  const save = useCallback(async () => {
    if (!canPersistDraft || request !== "idle" || validationIssues.length > 0) return;
    if (!isOnline) {
      setSaveState("offline");
      return;
    }
    const document = editor.document;
    setRequest("saving");
    setSaveState("saving");
    setNotice(null);
    try {
      const result: DraftSaveResult | void = draftPersistence
        ? await draftPersistence.saveDraft({ document, expectedRevision: draftRevision, session: editor.session })
        : await onSave?.(document);
      if (result?.revision !== undefined) setDraftRevision(result.revision);
      editor.markSaved(document);
      setSaveState("saved");
    } catch {
      setNotice("saveFailed");
      setSaveState(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "failed");
    } finally {
      setRequest("idle");
    }
  }, [canPersistDraft, draftPersistence, draftRevision, editor, isOnline, onSave, request, validationIssues.length]);

  useEffect(() => {
    if (!autoSave || !canPersistDraft || !editor.isDirty || (resolvedSaveState !== "dirty" && resolvedSaveState !== "failed") || !isOnline || request !== "idle" || validationIssues.length > 0 || editor.sessionState !== "active") return;
    const timer = window.setTimeout(() => { void save(); }, autoSaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [autoSave, autoSaveDelayMs, canPersistDraft, editor.isDirty, editor.sessionState, isOnline, request, resolvedSaveState, save, validationIssues.length]);

  const publish = async () => {
    if ((!publishAction && !onPublish) || request !== "idle" || validationIssues.length > 0 || !isOnline) return;
    const document = editor.document;
    setRequest("publishing");
    setNotice(null);
    try {
      if (publishAction) await publishAction.publish({ document, expectedRevision: draftRevision, session: editor.session, validationIssues });
      else await onPublish?.(document);
      editor.markSaved(document);
      setSaveState("saved");
      setNotice("published");
    } catch {
      setNotice("publishFailed");
    } finally {
      setRequest("idle");
    }
  };

  if (editor.loadState !== "ready" && editor.loadState !== "success") return <EditorStatus state={editor.loadState} i18n={i18n} />;
  if (editor.sessionState !== "active") return <EditorSessionStatus state={editor.sessionState} message={editor.sessionMessage} i18n={i18n} />;

  const allBlockTypes = ["core.text", "core.image", ...(registry?.blocks.map((block) => block.type) ?? [])];
  const blockTypes = availableBlockTypes ? allBlockTypes.filter((type) => availableBlockTypes.includes(type)) : allBlockTypes;
  const orderedBlockTypes = libraryTypesInDocumentOrder(blockTypes, editor.document.blocks);
  const addFromLibrary = (type: string, beforeId?: string) => {
    const id = editor.addBlock(type, beforeId);
    if (id) editor.requestCanvasSelection(id);
  };
  const clearLibraryDrag = () => {
    draggingBlockIdRef.current = null;
    setDraggingLibraryType(null);
    setDraggingBlockId(null);
    setDropTarget(null);
  };
  const cancelLibraryDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    clearLibraryDrag();
  };
  const applyListReorder = (sourceId: string, targetId: string, edge: "before" | "after") => {
    const beforeId = beforeIdAfterPlacement(editorRef.current.document.blocks.map((block) => block.id), targetId, edge);
    editorRef.current.reorderBlock(sourceId, beforeId);
    editorRef.current.requestCanvasSelection(sourceId);
    scrollCanvasBlockIntoView(sourceId, canvasFrameRef.current);
  };
  const saveBadgeTone = resolvedSaveState === "failed" ? "critical" : resolvedSaveState === "offline" || resolvedSaveState === "dirty" ? "attention" : "success";
  const saveBadgeLabel = resolvedSaveState === "saving" ? i18n.t("saving") : resolvedSaveState === "failed" ? i18n.t("saveFailed") : resolvedSaveState === "offline" ? i18n.t("offline") : resolvedSaveState === "dirty" ? i18n.t("unsaved") : i18n.t("saved");
  const requestBack = () => {
    if (!onBack) return;
    if (editor.isDirty || request === "saving") setConfirmBack(true);
    else onBack();
  };
  const dismissPublishedNotice = () => setNotice((current) => current === "published" ? null : current);
  return <>
  <CanvasSelectionContext.Provider value={selectedBlockId}>
  <Puck config={config} data={engineData} iframe={{ enabled: iframe }} dnd={{ behavior: "static" }} overrides={{ iframe: AdaptiveIframe, actionBar: CanvasSelectionActionBar }} onChange={(data) => {
    if (!editor.updateFromCanvas(fromEngineData(data, editor.document, registry))) setCanvasResetVersion((version) => version + 1);
  }}>
    <Puck.Layout>
      <CanvasSelectionBridge data={engineData} requestedBlockId={editor.canvasSelectionRequest} onCanvasSelected={confirmCanvasSelection} canvasMutationVersion={canvasMutationVersion} canvasResetVersion={canvasResetVersion} canvasFrameRef={canvasFrameRef} permissionsVersion={`${editor.isEditable}:${editor.document.blocks.map((block) => `${block.id}:${block.type}`).join("|")}`} />
      <div className="pb-shell pb-shell--v04" data-testid="page-document-editor" data-page-id={editor.document.pageId} data-dirty={editor.isDirty} data-editor-state={editor.loadState} data-editor-session-state={editor.sessionState} data-save-state={resolvedSaveState} data-left-panel={leftRailOpen ? "open" : "closed"} data-right-panel={rightPanelOpen ? "open" : "closed"}>
        <header className="pb-header">
          <div className="pb-header-content">
            <div className="pb-header-title-group">{onBack ? <Button variant="tertiary" onClick={requestBack}>{i18n.t("back")}</Button> : null}<div className="pb-page-title"><Text as="h1" variant="headingSm">{editor.document.settings.seoTitle ?? editor.document.pageId}</Text>{pageStatus ? <PageStatusCard status={pageStatus} sessionState={editor.sessionState} adminLocale={adminLocale} /> : null}</div></div>
            <div className="pb-header-controls">
              <div className="pb-header-device-toolbar"><ButtonGroup variant="segmented">{(Object.keys(deviceLabels) as Array<keyof typeof deviceLabels>).map((device) => <Button key={device} pressed={editor.device === device} onClick={() => editor.setDevice(device)}>{i18n.t(deviceLabels[device])}</Button>)}</ButtonGroup><div className="pb-zoom-control"><Select label={i18n.t("zoom")} labelHidden options={[{ label: i18n.t("zoomAuto"), value: "auto" }, { label: "50%", value: "50" }, { label: "70%", value: "70" }, { label: "100%", value: "100" }]} value={zoom} onChange={(value) => setZoom(value as typeof zoom)} /></div></div>
            </div>
            <div className="pb-header-actions"><InlineStack gap="150" blockAlign="center" wrap>
              <Button accessibilityLabel={i18n.t("undo")} icon={UndoIcon} variant="tertiary" disabled={!editor.actionState.canUndo} onClick={editor.undo} />
              <Button accessibilityLabel={i18n.t("redo")} icon={RedoIcon} variant="tertiary" disabled={!editor.actionState.canRedo} onClick={editor.redo} />
              {resolvedSaveState === "saved" ? null : <Badge tone={saveBadgeTone}>{saveBadgeLabel}</Badge>}
              {onHistory ? <span data-editor-history=""><Button disabled={request !== "idle"} onClick={() => onHistory({ document: editor.document, draftRevision, session: editor.session })}>{i18n.t("history")}</Button></span> : null}
              {onPreview ? <Button disabled={request !== "idle" || !isOnline} onClick={() => void onPreview({ document: editor.document, draftRevision, session: editor.session })}>{i18n.t("preview")}</Button> : null}
              {onAddToStore ? <Button disabled={request !== "idle" || pageStatus?.publicationStatus === "unpublished"} onClick={() => void onAddToStore({ document: editor.document, session: editor.session })}>{i18n.t("addToStore")}</Button> : null}
              {/* {canPersistDraft ? <Button disabled={request !== "idle" || validationIssues.length > 0 || !isOnline} onClick={() => void save()}>{request === "saving" ? i18n.t("saving") : i18n.t("save")}</Button> : null} */}
              <Button variant="primary" disabled={(!publishAction && !onPublish) || request !== "idle" || validationIssues.length > 0 || !isOnline} onClick={() => void publish()}>{request === "publishing" ? i18n.t("publishing") : i18n.t("publish")}</Button>
            </InlineStack></div>
          </div>
        </header>
        {editor.loadState === "success" ? <Banner tone="success">{i18n.t("success")}</Banner> : null}
        {notice && notice !== "published" ? <div className={`pb-editor-notice pb-editor-notice--${notice}`} data-testid="editor-notice" data-notice={notice}><Banner tone="critical">{i18n.t(notice)}</Banner></div> : null}
        <div className={`pb-workspace pb-workspace--document${leftRailOpen ? "" : " pb-workspace--left-closed"}${rightPanelOpen ? "" : " pb-workspace--right-closed"}`} data-left-panel={leftRailOpen ? "open" : "closed"} data-right-panel={rightPanelOpen ? "open" : "closed"}>
          <aside className={`pb-left-panel${leftRailOpen ? "" : " pb-left-panel--compact"}`} aria-label={i18n.t("blocks")}>
            <div className="pb-panel-header"><InlineStack align="space-between" blockAlign="center" wrap={false}>
              {leftRailOpen ? <Text as="h2" variant="headingSm">{i18n.t("blocks")}</Text> : null}
              <Button accessibilityLabel={i18n.t(leftRailOpen ? "collapseLeft" : "expandLeft")} ariaExpanded={leftRailOpen} icon={<svg className="pb-sidebar-toggle-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false"><rect x="3.25" y="3.25" width="13.5" height="13.5" rx="1.25" /><path d="M7.25 3.75v12.5" /><path d={leftRailOpen ? "m12.5 7.5-2.5 2.5 2.5 2.5" : "m10.5 7.5 2.5 2.5-2.5 2.5"} strokeLinecap="round" strokeLinejoin="round" /></svg>} variant="plain" onClick={() => setLeftRailOpen((open) => !open)} />
            </InlineStack>
              {leftRailOpen ? <p className="pb-block-reorder-hint">{i18n.t("blockReorderHint")}</p> : null}
            </div>
            <div className="pb-block-list" data-testid="blocks-view" aria-label={i18n.t("blockLibrary")} role="list" onDrop={cancelLibraryDrop}>
              {orderedBlockTypes.map((type) => {
                const instance = editor.document.blocks.find((item) => item.type === type);
                const canAdd = editor.canAddBlock(type);
                const canReorder = Boolean(instance && editor.canDragBlock(instance.id));
                const draggable = canAdd || canReorder;
                const selected = editor.selectedBlock?.type === type;
                const dropEdge = draggingBlockId && instance && dropTarget?.id === instance.id ? dropTarget.edge : undefined;
                const actionHint = canReorder && canAdd ? i18n.t("reorderOrAddHint") : canReorder ? i18n.t("reorderHint") : canAdd ? i18n.t("addHint") : "";
                const canDelete = instance && editor.canDeleteBlock(instance.id);
                const visibilityProp = registry?.getBlock(type)?.visibilityProp;
                const hidden = Boolean(visibilityProp && instance?.props[visibilityProp] === false);
                const label = blockTypeLabel(type, registry, i18n);
                const BlockIcon = blockTypeIcon(type, registry);
                const blockAction = canDelete ? <span className="pb-library-block-controls" draggable={false} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}>
                  {visibilityProp ? (
                    <Button icon={hidden ? HideIcon : ViewIcon} variant="tertiary"
                      accessibilityLabel={`${i18n.t(hidden ? "showBlock" : "hideBlock")} ${label}`}
                      onClick={() => editor.updateBlockProps(instance.id, { [visibilityProp]: hidden })} />
                  ) : (
                    <Button icon={DeleteIcon} variant="tertiary" tone="critical" accessibilityLabel={`${i18n.t("remove")} ${label}`} onClick={() => editor.requestDeleteBlock(instance.id)} />
                  )}
                </span> : null;
                return <div key={type} className={`pb-document-block-row pb-document-block-row--library${selected ? " pb-document-block-row--selected" : ""}${draggingBlockId === instance?.id ? " pb-document-block-row--dragging" : ""}${dropEdge === "before" ? " pb-document-block-row--drop-before" : ""}${dropEdge === "after" ? " pb-document-block-row--drop-after" : ""}`} data-block-type={type} data-selected={selected} data-drop-edge={dropEdge} role="listitem" draggable={draggable} aria-disabled={!draggable} aria-label={`${label}${actionHint}${selected ? i18n.t("selectedTypeHint") : ""}`} onClick={() => { if (!instance) return; editor.requestCanvasSelection(instance.id); scrollCanvasBlockIntoView(instance.id, canvasFrameRef.current); }} onDragStart={(event) => { if ((event.target as HTMLElement).closest(".pb-library-block-controls")) { event.preventDefault(); return; } if (!draggable) { event.preventDefault(); return; } event.dataTransfer.setData("application/x-page-document-block", type); if (instance && canReorder) { event.dataTransfer.setData("application/x-page-document-block-id", instance.id); event.dataTransfer.effectAllowed = canAdd ? "copyMove" : "move"; draggingBlockIdRef.current = instance.id; setDraggingBlockId(instance.id); } else event.dataTransfer.effectAllowed = "copy"; if (canAdd) setDraggingLibraryType(type); }} onDragOver={(event) => { const sourceId = draggingBlockIdRef.current; if (!sourceId || !instance || sourceId === instance.id) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "move"; const rect = event.currentTarget.getBoundingClientRect(); setDropTarget({ id: instance.id, edge: dropPlacement(event.clientY, rect.top, rect.height) }); }} onDragLeave={(event) => { if (instance && !event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget((current) => current?.id === instance.id ? null : current); }} onDrop={(event) => { const sourceId = draggingBlockIdRef.current; if (!sourceId || !instance || sourceId === instance.id) return; event.preventDefault(); event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); applyListReorder(sourceId, instance.id, dropPlacement(event.clientY, rect.top, rect.height)); clearLibraryDrag(); }} onDragEnd={clearLibraryDrag}>
                {!leftRailOpen ? <span className="pb-library-block-icon"><Button accessibilityLabel={label} pressed={selected} icon={BlockIcon} variant="tertiary" /></span> : <>
                <span className="pb-library-block-title">
                  <Text as="span" variant="bodySm" fontWeight="semibold">{label}</Text>
                  <span className="pb-library-block-controls">
                    {visibilityProp && blockAction}
                    <span className="pb-library-block-drag-hint" aria-hidden="true"><DragHandleIcon /></span>
                    {!visibilityProp && blockAction}
                  </span>
                </span>
                <Text as="span" variant="bodySm" tone="subdued">{type}</Text>
                </>}
              </div>;
              })}
            </div>
          </aside>
          <main className="pb-canvas-area">
            <div className="pb-canvas-stage">
              <CanvasNativeZoom frameRef={canvasFrameRef} className={`pb-canvas-frame pb-canvas-frame--${editor.device}${zoom === "auto" ? "" : ` pb-canvas-frame--zoom-${zoom}`}`} dataDevice={editor.device} canvasThemeStyle={canvasThemeStyle} zoom={zoom}>
                <Puck.Preview />
                {draggingLibraryType ? <CanvasLibraryDropTarget frameRef={canvasFrameRef} blocks={editor.document.blocks.map((block) => ({ id: block.id, label: blockLabel(block, registry, i18n) }))} label={blockTypeLabel(draggingLibraryType, registry, i18n)} adminLocale={adminLocale} onDrop={(beforeId) => { addFromLibrary(draggingLibraryType, beforeId); setDraggingLibraryType(null); }} onCancel={() => setDraggingLibraryType(null)} /> : null}
              </CanvasNativeZoom>
            </div>
            {!rightPanelOpen ? <div className="pb-collapsed-actions"><Button onClick={() => setRightPanelOpen(true)}>{i18n.t("expandRight")}</Button></div> : null}
          </main>
          <aside className={`pb-right-panel${rightPanelOpen ? "" : " pb-panel--closed"}`} aria-label={i18n.t("properties")}>
            <div className="pb-right-panel__header"><InlineStack align="space-between" blockAlign="center"><Text as="h2" variant="headingSm">{i18n.t("properties")}</Text><Button accessibilityLabel={i18n.t("collapseRight")} icon={XIcon} variant="tertiary" onClick={() => setRightPanelOpen(false)} /></InlineStack></div>
            {editor.selectedBlock ? <><DocumentInspector key={editor.selectedBlock.id} settings={inspectorSettings?.[editor.selectedBlock.id] ?? inspectorSettings?.[editor.selectedBlock.type]} pageId={editor.document.pageId} assetPicker={assetPicker} productPicker={productPicker} i18n={i18n} block={editor.selectedBlock} registry={registry} disabled={!editor.actionState.canEdit} appearanceControls={appearanceControls} onChange={(props) => editor.updateBlockProps(editor.selectedBlock!.id, props)} onPresentationChange={(presentation) => updateBlockPresentation(editor.selectedBlock!.id, presentation)} />{inspectorActions ? <InspectorActions block={editor.selectedBlock} canDuplicate={editor.actionState.canDuplicate} canDelete={editor.actionState.canDelete} canMove={editor.actionState.canReorder} canMoveUp={editor.document.blocks[0]?.id !== editor.selectedBlock.id} canMoveDown={editor.document.blocks.at(-1)?.id !== editor.selectedBlock.id} i18n={i18n} onDuplicate={() => editor.duplicateBlock(editor.selectedBlock!.id)} onDelete={() => editor.requestDeleteBlock(editor.selectedBlock!.id)} onMove={(direction) => editor.moveBlock(editor.selectedBlock!.id, direction)} /> : null}</> : <Text as="p" tone="subdued">{i18n.t("selectBlock")}</Text>}
          </aside>
        </div>
        {editor.pendingDeleteBlock ? <DeleteConfirmation block={editor.pendingDeleteBlock} config={deleteConfirmation} i18n={i18n} onCancel={editor.cancelDeleteBlock} onConfirm={editor.confirmDeleteBlock} /> : null}
        {confirmBack ? <LeaveConfirmation i18n={i18n} onCancel={() => setConfirmBack(false)} onConfirm={() => { setConfirmBack(false); onBack?.(); }} /> : null}
      </div>
    </Puck.Layout>
  </Puck>
  </CanvasSelectionContext.Provider>
  <div className="pb-toast-host" {...(notice === "published" ? { "data-testid": "editor-notice", "data-notice": "published" } : {})}>
    <Frame>
      {notice === "published" ? <Toast content={i18n.t("publishSuccessTitle")} onDismiss={dismissPublishedNotice} /> : null}
    </Frame>
  </div>
  </>;
}

/** Canvas selection chrome ("Query | Selected" and the duplicate/delete actions). Hidden until its zoom positioning is fixed. */
function CanvasSelectionActionBar({ label, children, parentAction }: { label?: string; children?: ReactNode; parentAction?: ReactNode }) {
  void label;
  void children;
  void parentAction;
  return <></>;
  // return (
  //   <>
  //     {parentAction}
  //     {label}
  //     {children}
  //   </>
  // );
}

/** Bridges list-originated selection requests into Puck, then waits for Puck's selected item before updating the inspector. */
export function CanvasSelectionBridge({ data, requestedBlockId, onCanvasSelected, canvasMutationVersion, canvasResetVersion, canvasFrameRef, permissionsVersion }: { data: ReturnType<typeof toEngineData>; requestedBlockId: string | null; onCanvasSelected: (id: string | null) => void; canvasMutationVersion: number; canvasResetVersion: number; canvasFrameRef?: RefObject<HTMLElement>; permissionsVersion: string }) {
  const puck = usePuck();
  const lastSelectedId = useRef<string | null>(null);
  const lastSyncedData = useRef<string | null>(null);
  const lastCanvasMutationVersion = useRef(0);
  const lastCanvasResetVersion = useRef(0);

  const serializedData = JSON.stringify(data);
  const refreshPermissions = puck.refreshPermissions;
  useEffect(() => {
    const forceReset = canvasResetVersion > lastCanvasResetVersion.current;
    if (lastSyncedData.current === serializedData && !forceReset) return;
    lastSyncedData.current = serializedData;
    if (forceReset) lastCanvasResetVersion.current = canvasResetVersion;
    if (canvasMutationVersion > lastCanvasMutationVersion.current) {
      lastCanvasMutationVersion.current = canvasMutationVersion;
      return;
    }
    puck.dispatch({ type: "setData", data });
  }, [canvasMutationVersion, canvasResetVersion, data, puck, serializedData]);

  useEffect(() => {
    refreshPermissions?.({}, true);
  }, [permissionsVersion, refreshPermissions]);

  const canvasContent = puck.appState.data.content;
  const canvasOrderMatches = canvasContent.length === data.content.length
    && data.content.every((item, index) => item.props.id === canvasContent[index]?.props.id);
  const selectedId = typeof puck.selectedItem?.props.id === "string" ? puck.selectedItem.props.id : null;
  useEffect(() => {
    // Puck retains a zone/index selector during setData. Wait for the new order before
    // resolving or acknowledging a request, otherwise that index can select another block.
    if (!canvasOrderMatches) return;
    // A pending request outranks Puck's current selection, which may still be an older block
    // until Puck receives the requested block's data; only the requested ID can acknowledge it.
    if (requestedBlockId) {
      if (selectedId !== requestedBlockId) {
        // Every setUi dispatch creates a new Puck state (and a new `puck`), which re-runs this effect.
        const selector = puck.getSelectorForId(requestedBlockId);
        if (selector) puck.dispatch({ type: "setUi", ui: { itemSelector: selector } });
        scrollCanvasBlockIntoView(requestedBlockId, canvasFrameRef?.current);
        return;
      }
      lastSelectedId.current = requestedBlockId;
      onCanvasSelected(requestedBlockId);
      scrollCanvasBlockIntoView(requestedBlockId, canvasFrameRef?.current);
      return;
    }
    // Track cleared selections too, so selecting the same block again is reported.
    if (lastSelectedId.current === selectedId) return;
    lastSelectedId.current = selectedId;
    if (selectedId) onCanvasSelected(selectedId);
  }, [canvasFrameRef, canvasOrderMatches, onCanvasSelected, puck, requestedBlockId, selectedId]);

  return null;
}

function EditorStatus({ state, i18n }: { state: Exclude<EditorLoadState, "ready" | "success">; i18n: ReturnType<typeof createAdminI18n> }) {
  const tone = state === "error" ? "critical" : state === "disabled" ? "warning" : "info";
  const message = state === "loading" ? i18n.t("loading") : state === "empty" ? i18n.t("empty") : state === "error" ? i18n.t("error") : i18n.t("disabled");
  return <div className="pb-editor-status" data-testid="page-document-editor-state" data-editor-state={state}><Banner tone={tone} title={message}>{state === "disabled" ? i18n.t("disabled") : message}</Banner></div>;
}

function EditorSessionStatus({ state, message, i18n }: { state: Exclude<EditorSessionState, "active">; message?: string; i18n: ReturnType<typeof createAdminI18n> }) {
  const tone = state === "locked" ? "warning" : state === "readonly" ? "info" : "critical";
  const title = state === "acquiring" ? i18n.t("acquiringLock") : state === "locked" ? i18n.t("locked") : state === "readonly" ? i18n.t("readonly") : i18n.t("lockLost");
  return <div className="pb-editor-status" data-testid="page-document-editor-session-state" data-editor-session-state={state}><Banner tone={tone} title={title}>{message ?? title}</Banner></div>;
}

function InspectorSection({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return <details className="pb-inspector-section" open={defaultOpen}>
    <summary><span>{title}</span><span aria-hidden="true">⌄</span></summary>
    <div className="pb-inspector-section__body">{children}</div>
  </details>;
}

const HEX_COLOR = /^#[\da-f]{6}$/i;

function blockTypeIcon(type: string, registry?: ExtensionRegistry) {
  return type === "core.text" ? TextIcon : type === "core.image" ? ImageIcon : registry?.getBlock(type)?.icon ?? LayoutSectionIcon;
}

function InspectorResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="pb-inspector-field__reset" aria-label={label} title={label} onClick={onClick}>
    <svg viewBox="0 0 16 16" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.4-3.45" />
      <path d="M12.2 2.4v2.7h-2.7" />
    </svg>
  </button>;
}

function InspectorColorControl({ label, value, defaultValue, disabled, i18n, onChange }: { label: string; value: unknown; defaultValue: unknown; disabled: boolean; i18n: ReturnType<typeof createAdminI18n>; onChange: (value: string) => void }) {
  const stringValue = typeof value === "string" ? value : "";
  const fallback = typeof defaultValue === "string" && HEX_COLOR.test(defaultValue) ? defaultValue : undefined;
  const savedColor = HEX_COLOR.test(stringValue) ? stringValue : undefined;
  const changed = stringValue.trim() !== "" && fallback !== undefined && stringValue.toLowerCase() !== fallback.toLowerCase();
  const color = savedColor ?? fallback;
  return <div className="pb-inspector-field__color">
    <span>{label}</span>
    <label>
      <input aria-label={label} type="color" value={color ?? "#000000"} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)} />
      <span aria-hidden="true">{color ?? "—"}</span>
    </label>
    {changed && !disabled ? <InspectorResetButton label={i18n.t("resetToDefault")} onClick={() => onChange(fallback)} /> : null}
  </div>;
}

function InspectorTextControl({ label, value, control, maxLength, disabled, i18n, onChange }: { i18n: ReturnType<typeof createAdminI18n>; label: string; value: unknown; control: Exclude<NonNullable<FieldConfig["control"]>, "products" | "asset" | "color">; maxLength?: number; disabled: boolean; onChange: (value: string) => void }) {
  const stringValue = typeof value === "string" ? value : "";
  const length = Array.from(stringValue).length;
  const field = <TextField label={label} labelHidden value={stringValue} onChange={(next) => onChange(maxLength === undefined ? next : Array.from(next).slice(0, maxLength).join(""))} autoComplete="off" disabled={disabled} multiline={control === "textarea" ? 4 : false} type={control === "url" ? "url" : "text"} maxLength={maxLength} />;
  if (maxLength === undefined) return field;
  return <div className="pb-inspector-field__limited">{field}<span className="pb-inspector-field__limit" aria-label={i18n.t("limit", { max: maxLength })}>{length}/{maxLength}</span></div>;
}

function InspectorAssetControl({ value, disabled, picker, pageId, blockId, i18n, onChange }: { value: unknown; disabled: boolean; picker?: AssetPickerAdapter; pageId: string; blockId: string; i18n: ReturnType<typeof createAdminI18n>; onChange: (value: JsonValue) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  useEffect(() => { active.current = !disabled; return () => { active.current = false; }; }, [disabled]);
  const url = typeof value === "string" && validateFieldValue({ field: "", control: "asset" }, value).length === 0 ? value : "";
  return <div className="pb-asset-picker" data-testid="asset-picker">
    {url ? <img src={url} alt="" className="pb-asset-picker__preview" /> : <Text as="p" variant="bodySm" tone="subdued">{i18n.t("emptyAsset")}</Text>}
    {url ? <Button fullWidth variant="tertiary" disabled={disabled || busy} onClick={() => onChange("")}>{i18n.t("removeAsset")}</Button> : null}
    <Button fullWidth disabled={disabled || busy || !picker} onClick={() => void (async () => {
      if (!picker) return;
      setBusy(true);
      setError(null);
      try {
        const asset = await picker.selectAsset({ pageId, blockId, current: { url } });
        if (asset && active.current) {
          if (validateFieldValue({ field: "", control: "asset", required: true }, asset.url).length) throw new Error("Invalid image URL");
          onChange(asset.url);
        }
      } catch {
        setError(i18n.t("selectAssetFailed"));
      } finally {
        setBusy(false);
      }
    })()}>{busy ? i18n.t("selectingAsset") : i18n.t("selectAsset")}</Button>
    {error ? <Text as="p" variant="bodySm" tone="critical">{error}</Text> : null}
  </div>;
}

function InspectorProductsControl({ value, disabled, picker, pageId, blockId, i18n, onChange }: { value: unknown; disabled: boolean; picker?: ProductPickerAdapter; pageId: string; blockId: string; i18n: ReturnType<typeof createAdminI18n>; onChange: (value: JsonValue) => void }) {
  const products = parseProductReferences(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = products.slice(0, 8);
  return <div className="pb-product-picker" data-testid="product-picker">
    <div className="pb-product-picker__summary">
      {preview.length ? <span className="pb-product-picker__thumbs" aria-hidden="true">{preview.map((product, index) => <span key={product.id} className="pb-product-picker__thumb" style={{ zIndex: preview.length - index }}>{product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span className="pb-product-picker__thumb-fallback" />}</span>)}</span> : null}
      <Text as="p" variant="bodySm">{products.length ? `${products.length} ${i18n.t("productCountSuffix")}` : i18n.t("emptyProducts")}</Text>
    </div>
    <Button fullWidth icon={ProductIcon} variant="secondary" disabled={disabled || busy || !picker} onClick={() => void (async () => {
      if (!picker) return;
      setBusy(true);
      setError(null);
      try {
        const next = await picker.selectProducts({ pageId, blockId, current: products, multiple: true });
        if (next) onChange(parseProductReferences(next).map(toProductReferenceJson));
      } catch {
        setError(i18n.t("selectProductsFailed"));
      } finally {
        setBusy(false);
      }
    })()}>{busy ? i18n.t("selectingProducts") : i18n.t("selectProducts")}</Button>
    {error ? <Text as="p" variant="bodySm" tone="critical">{error}</Text> : null}
  </div>;
}

function InspectorToggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  return <button type="button" role="switch" className="pb-inspector-field__toggle" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
    <span className="pb-inspector-field__toggle-track" aria-hidden="true"><span className="pb-inspector-field__toggle-thumb" /></span>
  </button>;
}

function InspectorField({ name, field, value, defaultValue, blockProps, toggleValue, registry, disabled, assetPicker, productPicker, pageId, blockId, i18n, onChange, onToggleChange }: { name: string; field: FieldConfig; value: unknown; defaultValue?: unknown; blockProps?: Readonly<Record<string, JsonValue>>; toggleValue?: unknown; registry?: ExtensionRegistry; disabled: boolean; assetPicker?: AssetPickerAdapter; productPicker?: ProductPickerAdapter; pageId: string; blockId: string; i18n: ReturnType<typeof createAdminI18n>; onChange: (value: JsonValue) => void; onToggleChange?: (checked: boolean) => void }) {
  const label = field.label ?? name;
  const issues = validateFieldValue(field, value, i18n.t);
  const fieldDefinition = registry?.getField(field.field);
  const Field = fieldDefinition?.component;
  const toggleOn = toggleValue !== false;
  const controlDisabled = disabled || Boolean(field.toggle?.disablesField && !toggleOn);
  const controlOwnsLabel = field.control === "color" || (!field.control && Boolean(fieldDefinition?.rendersLabel));
  const description = field.description ? <Text as="p" variant="bodySm" tone="subdued">{field.description}</Text> : null;
  return <div className="pb-inspector-field" data-control={field.control ?? "custom"}>
    {controlOwnsLabel ? null : <div className="pb-inspector-field__heading"><Text as="p" variant="bodySm" fontWeight="semibold">{label}</Text>{description}</div>}
    {field.toggle && onToggleChange ? <InspectorToggle label={field.toggle.label} checked={toggleOn} disabled={disabled} onChange={onToggleChange} /> : null}
    {field.control === "products" ? <InspectorProductsControl value={value} disabled={controlDisabled} picker={productPicker} pageId={pageId} blockId={blockId} i18n={i18n} onChange={onChange} /> : field.control === "asset" ? <InspectorAssetControl value={value} disabled={controlDisabled} picker={assetPicker} pageId={pageId} blockId={blockId} i18n={i18n} onChange={onChange} /> : field.control === "color" ? <InspectorColorControl label={label} value={value} defaultValue={defaultValue} disabled={controlDisabled} i18n={i18n} onChange={(next) => onChange(next)} /> : field.control ? <InspectorTextControl i18n={i18n} label={label} value={value} control={field.control} maxLength={field.validation?.maxLength} disabled={controlDisabled} onChange={(next) => onChange(next)} /> : Field ? <Field value={value} defaultValue={defaultValue} blockProps={blockProps} onChange={onChange} label={label} disabled={controlDisabled} adminLocale={i18n.locale} resetLabel={i18n.t("resetToDefault")} /> : null}
    {controlOwnsLabel ? description : null}
    {issues.map((issue) => <Text key={issue.message} as="p" variant="bodySm" tone="critical">{issue.message}</Text>)}
  </div>;
}

function InspectorActions({ block, canDuplicate, canDelete, canMove, canMoveUp, canMoveDown, i18n, onDuplicate, onDelete, onMove }: { block: BlockNode; canDuplicate: boolean; canDelete: boolean; canMove: boolean; canMoveUp: boolean; canMoveDown: boolean; i18n: ReturnType<typeof createAdminI18n>; onDuplicate: () => void; onDelete: () => void; onMove: (direction: -1 | 1) => void }) {
  return <div className="pb-inspector-actions" aria-label={i18n.t("blockActions", { id: block.id })}><ButtonGroup><Button disabled={!canMove || !canMoveUp} onClick={() => onMove(-1)}>{i18n.t("moveUp")}</Button><Button disabled={!canMove || !canMoveDown} onClick={() => onMove(1)}>{i18n.t("moveDown")}</Button><Button disabled={!canDuplicate} accessibilityLabel={canDuplicate ? i18n.t("duplicate") : i18n.t("duplicateUnavailable")} onClick={onDuplicate}>{i18n.t("duplicate")}</Button><Button disabled={!canDelete} tone="critical" onClick={onDelete}>{i18n.t("remove")}</Button></ButtonGroup>{!canDuplicate ? <Text as="p" variant="bodySm" tone="subdued">{i18n.t("duplicateUnavailable")}</Text> : null}</div>;
}

function DeleteConfirmation({ block, config, i18n, onCancel, onConfirm }: { block: BlockNode; config?: DeleteConfirmationConfig; i18n: ReturnType<typeof createAdminI18n>; onCancel: () => void; onConfirm: () => void }) {
  const message = config?.message?.(block) ?? i18n.t("confirmDeleteMessage");
  return <Modal open onClose={onCancel} title={config?.title ?? i18n.t("confirmDeleteTitle")} primaryAction={{ content: config?.confirmLabel ?? i18n.t("confirm"), destructive: true, onAction: onConfirm }} secondaryActions={[{ content: config?.cancelLabel ?? i18n.t("cancel"), onAction: onCancel }]}><Modal.Section>{typeof message === "string" ? <Text as="p" variant="bodyMd">{message}</Text> : message}</Modal.Section></Modal>;
}

function LeaveConfirmation({ i18n, onCancel, onConfirm }: { i18n: ReturnType<typeof createAdminI18n>; onCancel: () => void; onConfirm: () => void }) {
  return <Modal open onClose={onCancel} title={i18n.t("confirmLeaveTitle")} primaryAction={{ content: i18n.t("leave"), destructive: true, onAction: onConfirm }} secondaryActions={[{ content: i18n.t("cancel"), onAction: onCancel }]}><Modal.Section><Text as="p" variant="bodyMd">{i18n.t("leaveWarning")}</Text></Modal.Section></Modal>;
}

function inspectorFieldConfig(name: string, field: FieldConfig, i18n: ReturnType<typeof createAdminI18n>): FieldConfig {
  const key = name.toLowerCase();
  const group = /(?:href|url)/.test(key) ? "Links" : /(?:default|shipment|query|hide)/.test(key) ? "Tracking settings" : /(?:id|variant|theme)/.test(key) ? "Advanced" : "Content";
  const description = field.description ?? (field.control === "textarea"
    ? i18n.t("longTextHelp")
    : field.control === "url"
      ? i18n.t("urlHelp")
      : key.includes("shipment")
        ? i18n.t("shipmentHelp")
        : key.includes("default")
          ? i18n.t("defaultHelp")
          : undefined);
  return { ...field, group: field.group ?? group, description };
}

const appearanceTokens: Array<[ThemeTokenName, AdminMessageKey]> = [["color.primary", "primaryColor"], ["color.surface", "surfaceColor"], ["radius", "radius"], ["spacing", "spacing"]];

const inspectorGroupKeys: Record<string, AdminMessageKey> = {
  Content: "content", Style: "style", Advertisement: "advertisement", Links: "links",
  "Tracking settings": "trackingSettings", Advanced: "advanced", Resource: "resource"
};

function inspectorGroupLabel(group: string, i18n: ReturnType<typeof createAdminI18n>) {
  const key = Object.prototype.hasOwnProperty.call(inspectorGroupKeys, group) ? inspectorGroupKeys[group] : undefined;
  return key ? i18n.t(key) : group;
}

function DocumentInspector({ settings, pageId, assetPicker, productPicker, i18n, block, registry, disabled, appearanceControls, onChange, onPresentationChange }: { settings?: NonNullable<PageDocumentEditorShellProps["inspectorSettings"]>[string]; pageId: string; assetPicker?: AssetPickerAdapter; productPicker?: ProductPickerAdapter; i18n: ReturnType<typeof createAdminI18n>; block: BlockNode; registry?: ExtensionRegistry; disabled: boolean; appearanceControls: boolean; onChange: (props: Record<string, JsonValue>) => void; onPresentationChange: (presentation: Pick<BlockNode, "variant" | "style">) => void }) {
  const [assetError, setAssetError] = useState<string | null>(null);
  const [selectingAsset, setSelectingAsset] = useState(false);
  const definition = registry?.getBlock(block.type);
  const visibleFields = Object.entries(definition?.fields ?? {}).filter(([, field]) => field.visibleInInspector?.(block.props) !== false);
  const groupedFields = visibleFields.reduce<Record<string, Array<[string, FieldConfig]>>>((groups, entry) => {
    const [name, field] = entry;
    const configuredField = inspectorFieldConfig(name, field, i18n);
    const group = configuredField.group ?? "Content";
    (groups[group] ??= []).push([name, configuredField]);
    return groups;
  }, {});
  return <div className="pb-inspector" data-testid="document-inspector">
    <header className="pb-inspector__header" title={block.type}><span className="pb-inspector__icon" aria-hidden="true"><Icon source={blockTypeIcon(block.type, registry)} /></span><div><Text as="p" variant="headingSm">{blockLabel(block, registry, i18n)}</Text><Text as="p" variant="bodySm" tone="subdued">{definition?.category ?? i18n.t("coreBlock")}</Text></div></header>
    {block.type === "core.text" ? <InspectorSection title={i18n.t("content")}><InspectorField name="content" field={{ field: "", label: i18n.t("textContent"), control: "textarea", description: i18n.t("longTextHelp") }} value={block.props.content} registry={registry} disabled={disabled} productPicker={productPicker} pageId={pageId} blockId={block.id} i18n={i18n} onChange={(content) => onChange({ content })} /></InspectorSection> : null}
    {block.type === "core.image" ? <InspectorSection title={i18n.t("coreImage")}><InspectorField name="src" field={{ field: "", label: i18n.t("imageUrl"), control: "url", description: i18n.t("imageUrlHelp") }} value={block.props.src} registry={registry} disabled={disabled} productPicker={productPicker} pageId={pageId} blockId={block.id} i18n={i18n} onChange={(src) => onChange({ src })} /><InspectorField name="alt" field={{ field: "", label: i18n.t("imageAlt"), control: "text", description: i18n.t("imageAltHelp") }} value={block.props.alt} registry={registry} disabled={disabled} productPicker={productPicker} pageId={pageId} blockId={block.id} i18n={i18n} onChange={(alt) => onChange({ alt })} />{assetPicker ? <><Button disabled={disabled || selectingAsset} onClick={() => void (async () => {
      setSelectingAsset(true);
      setAssetError(null);
      try {
        const asset = await assetPicker.selectAsset({ pageId, blockId: block.id, current: { id: typeof block.props.assetId === "string" ? block.props.assetId : undefined, url: typeof block.props.src === "string" ? block.props.src : undefined, alt: typeof block.props.alt === "string" ? block.props.alt : undefined } });
        if (asset) onChange({ ...block.props, assetId: asset.id, src: asset.url, alt: asset.alt ?? (typeof block.props.alt === "string" ? block.props.alt : "") });
      } catch {
        setAssetError(i18n.t("selectAssetFailed"));
      } finally {
        setSelectingAsset(false);
      }
    })()}>{selectingAsset ? i18n.t("selectingAsset") : i18n.t("selectAsset")}</Button>{assetError ? <Text as="p" variant="bodySm" tone="critical">{assetError}</Text> : null}</> : null}</InspectorSection> : null}
    {Object.entries(groupedFields).map(([group, fields]) => <InspectorSection key={group} title={inspectorGroupLabel(group, i18n)} defaultOpen={group !== "Advanced"}>{fields.map(([name, field]) => <InspectorField key={name} name={name} field={field} value={field.persist === false ? settings?.values[name] : block.props[name]} defaultValue={field.persist === false ? undefined : definition?.defaultProps[name]} blockProps={field.persist === false ? undefined : block.props} toggleValue={field.toggle ? block.props[field.toggle.prop] : undefined} onToggleChange={field.toggle ? (checked) => onChange({ [field.toggle!.prop]: checked }) : undefined} registry={registry} disabled={disabled || (field.persist === false && (!settings || Boolean(settings.disabled)))} assetPicker={assetPicker} productPicker={productPicker} pageId={pageId} blockId={block.id} i18n={i18n} onChange={(value) => field.persist === false ? settings?.onChange(name, value) : onChange({ [name]: value })} />)}</InspectorSection>)}
    {visibleFields.some(([, field]) => field.persist === false) ? settings?.footer : null}
    {appearanceControls && definition?.variants?.length ? <InspectorSection title={i18n.t("appearance")}><Select label={i18n.t("variant")} options={definition.variants.map((variant) => ({ label: variant.label, value: variant.id }))} value={block.variant} disabled={disabled} onChange={(variant) => onPresentationChange({ variant, style: block.style })} /></InspectorSection> : null}
    {appearanceControls && definition ? <InspectorSection title={i18n.t("styleOverrides")} defaultOpen={false}>{appearanceTokens.map(([token, label]) => <TextField key={token} label={i18n.t(label)} value={block.style[token] ?? ""} placeholder={i18n.t("inheritStyle")} autoComplete="off" disabled={disabled} onChange={(value) => {
      const style: ThemeTokens = { ...block.style };
      if (value.trim()) style[token] = value;
      else delete style[token];
      onPresentationChange({ variant: block.variant, style });
    }} />)}</InspectorSection> : null}
  </div>;
}
