import type { ComponentType, FunctionComponent, ReactNode, SVGProps } from "react";
import type { JsonValue, PageDocument, RenderTarget } from "../schema/page-document";
import type { ThemeTokens } from "../theme";

export type ExtensionTarget = RenderTarget | "all";
export type EditorActionPosition = "left" | "center" | "right";
export type UISlotName = "toolbar.left" | "toolbar.center" | "toolbar.right" | "inspector.content";

export type ValidationIssue = { path: string; message: string };

/** Operations that can be enabled globally or constrained for one block type. */
export type BlockOperation = "add" | "delete" | "duplicate" | "drag";

/**
 * Reusable limits for a block type.
 *
 * `required` is shorthand for `minInstances: 1`; `singleton` is shorthand for
 * `maxInstances: 1`. Explicit numeric limits can be used when a page needs
 * more than one required instance.
 */
export type BlockPolicy = Partial<Record<`allow${Capitalize<BlockOperation>}`, boolean>> & {
  required?: boolean;
  singleton?: boolean;
  minInstances?: number;
  maxInstances?: number;
};

/** Global editor switches. Per-block policies can only further specialize them. */
export type EditorOperationPolicy = Partial<Record<`allow${Capitalize<BlockOperation>}`, boolean>>;

/**
 * Field validation for string controls. URL controls accept same-origin paths
 * by default and HTTP(S) URLs; color controls accept CSS hexadecimal colors.
 */
export type FieldValidation = {
  minLength?: number;
  maxLength?: number;
  allowRelativeUrl?: boolean;
  /** Allows HTTP only for an explicit local development host. */
  allowLocalhost?: boolean;
  allowedUrlProtocols?: Array<"http:" | "https:">;
};

export type FieldConfig = {
  field: string;
  label?: string;
  /** Product-facing editor metadata. Custom field components remain supported. */
  control?: "text" | "textarea" | "url" | "color" | "products" | "asset";
  description?: string;
  group?: string;
  /** Controls inspector visibility only. Saved values and validation are unchanged. */
  visibleInInspector?: (blockProps: Readonly<Record<string, JsonValue>>) => boolean;
  /** Host-owned setting; never written to PageDocument props. */
  persist?: boolean;
  /** Kept for compatibility; it participates in the built-in validation. */
  required?: boolean;
  validation?: FieldValidation;
  /** Switch rendered in this field's heading row. */
  toggle?: FieldToggle;
};

/**
 * A boolean block prop edited from another field's heading, such as whether a
 * section is shown. An unset prop counts as on so existing documents keep
 * their current output.
 */
export type FieldToggle = {
  prop: string;
  label: string;
  /** Disables the owning field's control while the switch is off. */
  disablesField?: boolean;
};

export type FieldProps<T = unknown> = {
  value: T;
  /** Default from the block definition, for display fallbacks and reset controls. */
  defaultValue?: T;
  /** Saved sibling props for compatibility fallbacks; custom fields must not mutate them. */
  blockProps?: Readonly<Record<string, JsonValue>>;
  onChange(value: T): void;
  /** Inspector context for accessible custom controls and read-only sessions. */
  label?: string;
  disabled?: boolean;
  /** Inspector language, independent of storefront content. */
  adminLocale?: string;
  /** Localized accessible name for a reset-to-default button, in the inspector's admin language. */
  resetLabel?: string;
};

/**
 * Props available only to an extension's editor-canvas renderer.
 * They are separate from Web rendering so editor interaction cannot invoke a
 * host Runtime or become persisted operational data.
 */
export type BlockEditorProps<P = Record<string, unknown>> = P & {
  blockId: string;
  selected: boolean;
  onPropsChange(props: Record<string, JsonValue>): void;
};

export interface BlockDefinition<P = Record<string, unknown>> {
  type: string;
  version: number;
  label: string;
  /** Editor library icon, including the collapsed sidebar. Never persisted in PageDocument. */
  icon?: FunctionComponent<SVGProps<SVGSVGElement>>;
  category: string;
  targets: ExtensionTarget[];
  defaultProps: P;
  fields: Record<string, FieldConfig>;
  render: Partial<Record<RenderTarget, ComponentType<P>>> & {
    /** Optional edit-mode renderer. WebRenderer never uses this surface. */
    editor?: ComponentType<BlockEditorProps<P>>;
  };
  defaultVariant?: string;
  variants?: BlockVariantDefinition[];
  /** Default interaction and cardinality rules for this block type. */
  policy?: BlockPolicy;
  /** Boolean prop controlled by the library eye button. Missing values mean visible. */
  visibilityProp?: string;
  dataSources?: string[];
  validate?: (props: P) => ValidationIssue[];
}

export interface BlockVariantDefinition {
  id: string;
  label: string;
  theme?: ThemeTokens;
}

export interface FieldDefinition<T = unknown> {
  type: string;
  component: ComponentType<FieldProps<T>>;
  /** The component draws the field label itself; the inspector then shows only the description, below the component. */
  rendersLabel?: boolean;
  normalize?: (value: T) => T;
  validate?: (value: T) => ValidationIssue[];
}

export type ExtensionActionContext = {
  document: PageDocument;
  pageId: string;
  notify?(message: string): void;
};

export interface EditorAction {
  id: string;
  label: string;
  position: EditorActionPosition;
  order?: number;
  variant?: "default" | "primary" | "danger";
  hidden?: (context: ExtensionActionContext) => boolean;
  disabled?: (context: ExtensionActionContext) => boolean;
  execute(context: ExtensionActionContext): Promise<void> | void;
}

export interface RendererDefinition {
  id: string;
  target: RenderTarget;
  render(document: PageDocument): ReactNode | string;
}

/**
 * `P` defaults to `any` so an extension may contribute a narrower, validated
 * parameter type while the framework-independent registry remains generic.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface DataSourceDefinition<P = any, R = unknown> {
  key: string;
  mock: (params: P) => Promise<R>;
  live: (params: P) => Promise<R>;
  validateParams?: (params: P) => ValidationIssue[];
}

export type TemplateSource = "built-in" | "marketplace" | "custom";

export interface TemplateDefinition {
  id: string;
  version: number;
  name: string;
  target: RenderTarget;
  source: TemplateSource;
  thumbnail?: string;
  create(): PageDocument;
  /** Block types that must be registered before this template can be used. */
  requiredBlocks?: string[];
  theme?: ThemeTokens;
}

export interface LifecycleHooks {
  onChange?(document: PageDocument): void;
  beforeSave?(document: PageDocument): Promise<PageDocument>;
  afterSave?(result: unknown): Promise<void>;
  beforePublish?(document: PageDocument): Promise<PageDocument>;
  afterPublish?(result: unknown): Promise<void>;
  onError?(error: Error): void;
}

export interface UISlotContribution {
  id: string;
  slot: UISlotName;
  order?: number;
  component: ComponentType;
}

export interface PageBuilderExtension {
  /** Namespaced, stable extension identifier, such as `besttrack.tracking`. */
  name: string;
  version: string;
  order?: number;
  dependsOn?: string[];
  blocks?: BlockDefinition[];
  fields?: FieldDefinition[];
  actions?: EditorAction[];
  renderers?: RendererDefinition[];
  dataSources?: DataSourceDefinition[];
  templates?: TemplateDefinition[];
  hooks?: LifecycleHooks;
  slots?: UISlotContribution[];
}

export type ExtensionRegistryOptions = {
  disabled?: string[];
};
