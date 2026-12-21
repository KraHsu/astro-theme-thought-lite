import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { generate, parse, walk, type CssNode } from "css-tree";

export type FigureAlign = "left" | "center" | "right";

export interface FigureOptions {
	caption?: string;
	width?: string;
	align?: FigureAlign;
	framed?: boolean;
	light?: string;
	dark?: string;
	alt?: string;
	src?: string;
	height?: string;
	inline?: boolean;
	zoom?: boolean;
	title?: string;
	className?: string;
}

const SAFE_CSS_VALUE = /[;{}<>]|\/\*/;
const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|avif|gif|bmp|ico)(?:[?#].*)?$/i;
const SVG_EXTENSION = /\.svg(?:[?#].*)?$/i;
const ROOT_THEME_SELECTOR =
	/^((?::root|html|\[data-(?:theme|visual-theme|color-mode)[^\]]*\])(?:\[[^\]]+\]|:[a-zA-Z-]+(?:\([^)]*\))?)*)(?:\s+(.*))?$/i;

export function escapeHtml(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Validate a figure URL (allows root-relative, relative, or http/https). */
export function sanitizeFigureUrl(url: string): string {
	const trimmed = url.trim();
	if (!trimmed) throw new Error("Figure URL must not be empty");
	if (/^\/\//.test(trimmed)) throw new Error(`Protocol-relative URL is not allowed in figure: ${trimmed}`);
	if (/^(?:\/|\.{1,2}\/)/.test(trimmed)) return trimmed;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new Error(`Invalid figure URL: ${trimmed}`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error(`Unsupported figure URL protocol: ${parsed.protocol}`);
	}
	return trimmed;
}

export function sanitizeCssLength(value?: string): string | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	if (trimmed === "full") return "100%";
	if (SAFE_CSS_VALUE.test(trimmed)) throw new Error(`Invalid CSS length in figure: ${trimmed}`);
	return trimmed;
}

export function sanitizeClassList(value?: string): string[] {
	if (!value) return [];
	return value
		.split(/\s+/)
		.map(token => token.trim())
		.filter(token => /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(token));
}

export function createFigureUid(seed: string): string {
	return `bf-${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 10)}`;
}

/** Parse fenced code block meta attributes, e.g. `caption="Figure 1" width="640px" framed`. */
export function parseFigureMeta(meta?: string | null): FigureOptions {
	if (!meta?.trim()) return {};

	const options: FigureOptions = {};
	const pattern = /([a-zA-Z][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g;

	for (const match of meta.matchAll(pattern)) {
		const key = match[1].toLowerCase();
		const value = match[2] ?? match[3] ?? match[4];
		const boolValue = value === undefined ? true : value !== "false" && value !== "0";

		switch (key) {
			case "caption":
				if (value !== undefined) options.caption = value;
				break;
			case "width":
				if (value !== undefined) options.width = value;
				break;
			case "align":
				if (value === "left" || value === "center" || value === "right") options.align = value;
				break;
			case "framed":
				options.framed = boolValue;
				break;
			case "light":
				if (value !== undefined) options.light = value;
				break;
			case "dark":
				if (value !== undefined) options.dark = value;
				break;
			case "alt":
				if (value !== undefined) options.alt = value;
				break;
			case "src":
				if (value !== undefined) options.src = value;
				break;
			case "height":
				if (value !== undefined) options.height = value;
				break;
			case "inline":
				options.inline = boolValue;
				break;
			case "zoom":
				options.zoom = boolValue;
				break;
			case "title":
				if (value !== undefined) options.title = value;
				break;
			case "class":
			case "classname":
				if (value !== undefined) options.className = value;
				break;
		}
	}

	return options;
}

/** Scope CSS rules to `[data-figure-uid="..."]` while preserving `@keyframes`, `@media`, and theme selectors. */
export function scopeFigureCSS(css: string, uid: string): string {
	const scopeAttr = `[data-figure-uid="${uid}"]`;
	try {
		const ast = parse(css, { parseCustomProperty: true });

		const scopeRule = (ruleNode: CssNode) => {
			if (ruleNode.type !== "Rule" || ruleNode.prelude.type !== "SelectorList") return;
			const scopedSelectors: string[] = [];

			for (const selector of ruleNode.prelude.children) {
				const raw = generate(selector).trim();
				if (!raw) continue;

				if (/(?::host|:scope)\b/.test(raw)) {
					scopedSelectors.push(raw.replace(/(?::host|:scope)\b/g, scopeAttr));
				} else {
					const rootMatch = raw.match(ROOT_THEME_SELECTOR);
					if (rootMatch) {
						const [, rootPrefix, rest] = rootMatch;
						scopedSelectors.push(rest ? `${rootPrefix} ${scopeAttr} ${rest}` : `${rootPrefix} ${scopeAttr}`);
					} else {
						scopedSelectors.push(`${scopeAttr} ${raw}`);
					}
				}
			}

			if (scopedSelectors.length > 0) {
				ruleNode.prelude = parse(scopedSelectors.join(", "), { context: "selectorList" }) as typeof ruleNode.prelude;
			}
		};

		const skipAtrules = new Set(["keyframes", "-webkit-keyframes", "font-face", "property"]);

		walk(ast, function (node) {
			if (this.atrule && skipAtrules.has(this.atrule.name.toLowerCase())) return;
			if (node.type === "Rule") {
				scopeRule(node);
			}
		});

		return generate(ast);
	} catch {
		return `@scope (${scopeAttr}) {\n${css}\n}`;
	}
}

/** Scope inline `<style>` tags inside a figure block unless marked with `data-global`. */
export function scopeFigureStyles(html: string, uid: string): string {
	return html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (full, attrs: string, css: string) => {
		if (/\bdata-global\b/i.test(attrs)) return full;
		const scoped = scopeFigureCSS(css, uid);
		return `<style${attrs}>${scoped}</style>`;
	});
}

/**
 * Convert executable inline `<script>` tags to inert `<script type="application/x-blog-figure">` tags
 * so `<blog-figure>` executes them with scoped theme/lifecycle helpers across initial loads and Swup transitions.
 */
export function transformFigureScripts(html: string): string {
	return html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, rawAttrs: string, code: string) => {
		if (/\bsrc\s*=/i.test(rawAttrs)) return full;

		const typeMatch = rawAttrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
		const scriptType = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? "").trim().toLowerCase();

		if (
			scriptType &&
			scriptType !== "text/javascript" &&
			scriptType !== "application/javascript" &&
			scriptType !== "module" &&
			scriptType !== "application/x-blog-figure"
		) {
			// Preserve data scripts such as application/json untouched.
			return full;
		}

		const cleanedAttrs = rawAttrs.replace(/\s*\btype\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "").trim();
		const attrString = cleanedAttrs ? ` ${cleanedAttrs}` : "";
		return `<script type="application/x-blog-figure"${attrString}>${code}</script>`;
	});
}

/** Safely read an SVG file from `public/` at build time for zero-FOUC inline rendering. */
export function readPublicInlineSvg(src: string, publicDir: string = path.join(process.cwd(), "public")): string | undefined {
	const cleanPath = src.split(/[?#]/)[0];
	if (!cleanPath.startsWith("/") || cleanPath.startsWith("//") || !SVG_EXTENSION.test(cleanPath)) return undefined;

	const resolvedRoot = path.resolve(publicDir);
	const resolvedFile = path.resolve(resolvedRoot, `.${cleanPath}`);
	if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)) return undefined;
	if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) return undefined;

	const raw = fs.readFileSync(resolvedFile, "utf-8");
	return raw
		.replace(/^\uFEFF/, "")
		.replace(/<\?xml[\s\S]*?\?>/gi, "")
		.replace(/<!DOCTYPE[\s\S]*?>/gi, "")
		.trim();
}

/** Build inner media markup for shorthand `light`/`dark` or `src` options. */
export function buildShorthandMediaHtml(options: FigureOptions, publicDir?: string): string {
	const noZoom = options.zoom === false ? " data-nozoom" : "";
	const alt = escapeHtml(options.alt ?? options.caption ?? "");

	if (options.light || options.dark) {
		const parts: string[] = [];
		if (options.light) {
			const url = escapeHtml(sanitizeFigureUrl(options.light));
			parts.push(`<img src="${url}" alt="${alt}" data-theme-only="light" loading="lazy" decoding="async"${noZoom} />`);
		}
		if (options.dark) {
			const url = escapeHtml(sanitizeFigureUrl(options.dark));
			parts.push(`<img src="${url}" alt="${alt}" data-theme-only="dark" loading="lazy" decoding="async"${noZoom} />`);
		}
		return parts.join("\n");
	}

	if (options.src) {
		const safeSrc = sanitizeFigureUrl(options.src);
		const escapedSrc = escapeHtml(safeSrc);

		if (SVG_EXTENSION.test(safeSrc) && options.inline) {
			const inlined = readPublicInlineSvg(safeSrc, publicDir);
			if (inlined) return inlined;
			return `<div class="blog-figure__svg-slot" data-inline-svg-src="${escapedSrc}" role="img" aria-label="${alt}"></div>`;
		}

		if (IMAGE_EXTENSION.test(safeSrc) || SVG_EXTENSION.test(safeSrc)) {
			return `<img src="${escapedSrc}" alt="${alt}" loading="lazy" decoding="async"${noZoom} />`;
		}

		const height = sanitizeCssLength(options.height);
		const autoHeight = !height || height === "auto";
		const frameStyle = !autoHeight ? ` style="height:${height}"` : "";
		const autoAttr = autoHeight ? " data-auto-height" : "";
		const title = escapeHtml(options.title ?? options.caption ?? "Interactive figure");
		return `<iframe class="blog-figure__frame" data-figure-frame src="${escapedSrc}" title="${title}" loading="lazy"${autoAttr}${frameStyle}></iframe>`;
	}

	return "";
}

function hasTopLevelFigure(html: string): boolean {
	const stripped = html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
		.trim();
	return /^<figure\b/i.test(stripped) && /<\/figure>$/i.test(stripped);
}

function mergeFigureClasses(figureHtml: string, extraClasses: string[]): string {
	const classText = extraClasses.join(" ");
	return figureHtml.replace(/<figure\b([^>]*)>/i, (_match, attrs: string) => {
		if (/\bclass\s*=\s*"([^"]*)"/i.test(attrs)) {
			return `<figure${attrs.replace(/\bclass\s*=\s*"([^"]*)"/i, (_c, existing: string) => `class="${classText} ${existing}"`)}>`;
		}
		if (/\bclass\s*=\s*'([^']*)'/i.test(attrs)) {
			return `<figure${attrs.replace(/\bclass\s*=\s*'([^']*)'/i, (_c, existing: string) => `class="${classText} ${existing}"`)}>`;
		}
		return `<figure class="${classText}"${attrs}>`;
	});
}

/** Extract only readable caption text from an `html-block` for search indexing and word count. */
export function extractFigureCaptionText(meta: FigureOptions, rawHtml: string): string {
	if (meta.caption?.trim()) return meta.caption.trim();
	const captionMatch = rawHtml.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
	if (!captionMatch) return "";
	return captionMatch[1]
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** Build the complete `<blog-figure>` HTML output for a markdown `html-block`. */
export function buildBlogFigureHtml(rawHtml: string, options: FigureOptions, uid: string, publicDir?: string): string {
	const width = sanitizeCssLength(options.width);
	const align: FigureAlign = options.align ?? "center";
	const extraClasses = sanitizeClassList(options.className);
	const figureClasses = ["blog-figure", ...(options.framed ? ["blog-figure--framed"] : []), ...extraClasses];

	const shorthand = buildShorthandMediaHtml(options, publicDir);
	const combinedBody = [shorthand, rawHtml.trim()].filter(Boolean).join("\n");
	const processed = transformFigureScripts(scopeFigureStyles(combinedBody, uid));

	const hostStyle = width ? ` style="--figure-width:${width}"` : "";

	if (hasTopLevelFigure(processed)) {
		let enhanced = mergeFigureClasses(processed, figureClasses);
		if (options.caption && !/<figcaption\b/i.test(enhanced)) {
			enhanced = enhanced.replace(/<\/figure>\s*$/i, `<figcaption>${escapeHtml(options.caption)}</figcaption></figure>`);
		}
		return `<blog-figure class="blog-figure-host" data-figure-uid="${uid}" data-align="${align}"${hostStyle}>${enhanced}</blog-figure>`;
	}

	const captionHtml = options.caption ? `<figcaption>${escapeHtml(options.caption)}</figcaption>` : "";
	return [
		`<blog-figure class="blog-figure-host" data-figure-uid="${uid}" data-align="${align}"${hostStyle}>`,
		`<figure class="${figureClasses.join(" ")}">`,
		`<div class="blog-figure__content">${processed}</div>`,
		captionHtml,
		`</figure>`,
		`</blog-figure>`
	].join("");
}
