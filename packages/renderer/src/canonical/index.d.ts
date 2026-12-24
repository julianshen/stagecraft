import type { CanonicalDocument, DocumentObject } from '@stagecraft/core/document';
export type CanonicalSceneReason = 'no-slide' | 'not-canonical' | 'unsupported-format' | 'unsupported-content' | 'unresolved-appearance' | 'inherited-appearance' | 'invalid-geometry' | 'fonts-unavailable';
export type CanonicalDiagnostic = { readonly code: string; readonly objectId?: string };
declare const canonicalNodeBrand: unique symbol;
/** Opaque, immutable painter input. Obtain nodes from buildCanonicalScene. */
export interface CanonicalNode {
 readonly [canonicalNodeBrand]: true;
 readonly id: string;
 readonly type: 'text' | 'shape' | 'image';
 readonly geometry: Readonly<NonNullable<DocumentObject['geometry']>>;
 /** CSS slide pixels, 9525 EMU/px; rotation in degrees about the frame center. */
 readonly frame: Readonly<{ x: number; y: number; width: number; height: number; rotation: number }>;
 /** Hit region stays the frame even when horizontal text spills outside it. */
 readonly hitShape: 'rect' | 'ellipse';
 /** Present for proved PPTX pictures; paint uses the decoded handle from the source-scoped cache. */
 readonly paint: { readonly image?: CanonicalImageNodeDescriptor; readonly shape?: string; readonly fill?: string | null; readonly text?: unknown };
 readonly textIds: readonly { readonly paragraphId: string; readonly runIds: readonly string[] }[];
}
export interface CanonicalScene {
 readonly slideId: string;
 readonly width: number;
 readonly height: number;
 readonly background: string;
 readonly nodes: readonly CanonicalNode[];
}
export interface FontAvailability {
 readonly isAvailable: (shorthand: string, text?: string) => boolean;
 watch?(): void;
 invalidate?(): void;
 dispose?(): void;
}
/** Paint-ready descriptor for a proved picture, in scene units; null when the object refuses. */
export interface CanonicalImageNodeDescriptor {
  readonly kind: 'image';
  readonly id: string;
  readonly assetId: string;
  readonly geometry: { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rotation?: number };
  readonly frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly rotation: number };
  /** a:srcRect inset as a fraction of the source on each side. */
  readonly crop: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  readonly flipH: boolean;
  readonly flipV: boolean;
  /** Source EXIF orientation; non-1 values remain refused by the browser decoder. */
  readonly orientation: number;
  readonly alpha: number;
  readonly hitShape: 'rect';
}
export function imageNodeDescriptor(object: DocumentObject): CanonicalImageNodeDescriptor | null;
export type CanonicalSceneResult = { status: 'ready'; scene: CanonicalScene } | { status: 'unsupported'; reason: CanonicalSceneReason; diagnostics: readonly CanonicalDiagnostic[] };
/** No source parsing; authored canonical content only. Unsupported content refuses the whole scene. */
export function buildCanonicalScene(document: CanonicalDocument, slideId: string | null, options?: { fontAvailability?: FontAvailability }): CanonicalSceneResult;
export interface CanonicalPaintEnvironment {
 readonly fontEpoch: number;
 invalidateFonts(): void;
 dispose(): void;
 getStats(): { layoutEntries: number; geometryEntries: number; layoutBuilds: number; measureEntries: number; measureHits: number; measureMisses: number; disposed: boolean };
}
export function createCanonicalPaintEnvironment(options?: { cacheLimit?: number }): CanonicalPaintEnvironment;
/** Local frame painting only: caller applies placement/center rotation and viewport/DPR transform. Node must come from buildCanonicalScene. */
export function paintCanonicalNode(ctx: CanvasRenderingContext2D, node: CanonicalNode, environment: CanonicalPaintEnvironment, options?: { omitText?: boolean }): void;
/** Use the canonical painter's text layout and font resolver for in-place editor alignment. */
export function layoutCanonicalTextBody(ctx: CanvasRenderingContext2D, body: unknown, width: number, height: number, theme?: unknown): { lines: readonly { readonly height: number; readonly baseline: number }[]; height: number };
/** First line height and baseline position from the canonical canvas text layout. */
export function canonicalInlineTextMetrics(ctx: CanvasRenderingContext2D, body: unknown, width: number, height: number, theme?: unknown): { baselinePx: number; lineHeightPx: number; firstLineTopPx: number; lastLineBottomPx: number } | null;
/** Background and ordered nodes including placement/center rotation; caller applies viewport/DPR transform. */
export function paintCanonicalScene(ctx: CanvasRenderingContext2D, scene: CanonicalScene, environment: CanonicalPaintEnvironment): void;
export type CanonicalFontReadiness = {status:'ready'} | {status:'skipped';reason:'fonts-unavailable'|'fonts-timeout'} | {status:'failed';reason:'error';message:string};
/** One bounded pass over scene fonts only. Host invalidates environment's font epoch after relevant font changes and suppresses obsolete completions. */
export function waitForCanonicalFonts(scene: CanonicalScene, options?: { fonts?: Pick<FontFaceSet,'load'|'check'>; timeoutMs?: number; fontAvailability?: FontAvailability; canvas?: HTMLCanvasElement }): Promise<CanonicalFontReadiness>;
/** Resolve the same writing-script font face used by the canvas painter. */
export function resolveCanonicalTextFamily(run: { text: string; fontFamily?: string; fontFamilyEastAsia?: string; fontFamilyComplexScript?: string; language?: string }, theme?: unknown): string;
/** Unique font stacks used by the canonical painter's text layout, including per-grapheme script selection. */
export function canonicalTextBodyFontFamilies(ctx: CanvasRenderingContext2D, body: unknown, width: number, height: number, theme?: unknown): readonly string[];
/** Resolve a draft's single painter face or ordered Latin/East Asian/complex-script stack for inline editing. */
export function canonicalInlineTextFontFamily(ctx: CanvasRenderingContext2D, body: unknown, width: number, height: number, theme: unknown, paragraphIndex: number, runIndex: number, draft: string): string | null;
