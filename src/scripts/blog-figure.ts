import { buildThemeBridgeCSS, getBlogTheme, getBlogThemeSnapshot, subscribeBlogTheme, type BlogTheme } from "../lib/figure-theme";

type CleanupFn = () => void;
type ThemeListener = (theme: BlogTheme) => void;

type AsyncRunner = (
	root: HTMLElement,
	figure: HTMLElement,
	host: HTMLElement,
	theme: BlogTheme,
	getTheme: () => BlogTheme,
	onThemeChange: (cb: ThemeListener) => () => void,
	onCleanup: (fn: CleanupFn) => void,
	signal: AbortSignal
) => Promise<unknown>;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => AsyncRunner;

const IFRAME_STYLE_ATTR = "data-thought-lite-theme";

function getIframeOrigin(iframe: HTMLIFrameElement): string {
	try {
		return new URL(iframe.src, window.location.href).origin;
	} catch {
		return "*";
	}
}

/** Sync live blog theme variables, attributes, and events into a figure iframe. */
export function syncIframeTheme(iframe: HTMLIFrameElement, theme: BlogTheme = getBlogTheme()) {
	const snapshot = getBlogThemeSnapshot();

	// Same-origin iframes receive live CSS variables, data attributes, and a CustomEvent directly.
	try {
		const doc = iframe.contentDocument;
		// biome-ignore lint/style/useNamingConvention: Global bridge property exposed to standalone figure iframes.
		const win = iframe.contentWindow as (Window & { __BLOG_THEME__?: BlogTheme }) | null;
		if (doc?.documentElement && doc.head) {
			doc.documentElement.dataset.theme = snapshot.scheme;
			doc.documentElement.dataset.visualTheme = snapshot.name;
			doc.documentElement.dataset.colorMode = snapshot.mode;

			let styleEl = doc.head.querySelector<HTMLStyleElement>(`style[${IFRAME_STYLE_ATTR}]`);
			if (!styleEl) {
				styleEl = doc.createElement("style");
				styleEl.setAttribute(IFRAME_STYLE_ATTR, "");
				doc.head.prepend(styleEl);
			}
			styleEl.textContent = buildThemeBridgeCSS(snapshot);

			if (win) {
				win.__BLOG_THEME__ = theme;
				win.dispatchEvent(new CustomEvent("thought-lite:theme", { detail: snapshot }));
			}
			doc.dispatchEvent(new CustomEvent("thought-lite:theme", { detail: snapshot }));
		}
	} catch {
		// Cross-origin iframe: fall back to postMessage below.
	}

	try {
		iframe.contentWindow?.postMessage({ type: "thought-lite:theme", theme: snapshot }, getIframeOrigin(iframe));
	} catch {
		// Ignore detached or sandboxed frames that disallow postMessage.
	}
}

function attachIframeAutoHeight(iframe: HTMLIFrameElement, onCleanup: (fn: CleanupFn) => void) {
	try {
		const doc = iframe.contentDocument;
		if (!doc?.body) return;

		const updateHeight = () => {
			const next = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
			if (next > 0) iframe.style.height = `${next}px`;
		};

		updateHeight();

		if (typeof ResizeObserver !== "undefined") {
			const observer = new ResizeObserver(updateHeight);
			observer.observe(doc.body);
			observer.observe(doc.documentElement);
			onCleanup(() => observer.disconnect());
		}
	} catch {
		// Cross-origin iframes can resize via postMessage({ type: "thought-lite:resize", height }).
	}
}

async function mountInlineSvg(slot: HTMLElement, signal: AbortSignal) {
	const src = slot.dataset.inlineSvgSrc;
	if (!src) return;

	try {
		const response = await fetch(src, { signal });
		if (!response.ok || signal.aborted) return;
		const text = await response.text();
		if (signal.aborted) return;

		const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
		const svg = parsed.documentElement;
		if (svg.tagName.toLowerCase() !== "svg") return;

		if (svg.hasAttribute("viewBox")) {
			svg.removeAttribute("width");
			svg.removeAttribute("height");
		}
		const imported = document.importNode(svg, true);
		slot.replaceWith(imported);
	} catch (error) {
		if (!signal.aborted) console.error("[blog-figure] Failed to inline SVG:", src, error);
	}
}

/** Custom element managing lifecycle, scoped local JS, and theme synchronization for blog figures. */
class BlogFigureElement extends HTMLElement {
	private controller?: AbortController;
	private cleanups: CleanupFn[] = [];
	private themeListeners = new Set<ThemeListener>();
	private unsubscribeTheme?: () => void;
	private generation = 0;

	connectedCallback() {
		this.teardown();
		const generation = ++this.generation;
		const controller = new AbortController();
		this.controller = controller;
		const { signal } = controller;

		const figure = this.querySelector<HTMLElement>("figure") ?? this;
		const addCleanup = (fn: CleanupFn) => {
			if (typeof fn === "function") this.cleanups.push(fn);
		};

		const applyHostTheme = (theme: BlogTheme) => {
			this.dataset.theme = theme.scheme;
			this.dataset.visualTheme = theme.name;
		};

		const initialTheme = getBlogTheme();
		applyHostTheme(initialTheme);

		this.unsubscribeTheme = subscribeBlogTheme(nextTheme => {
			if (generation !== this.generation || signal.aborted) return;
			applyHostTheme(nextTheme);
			for (const iframe of this.querySelectorAll<HTMLIFrameElement>("iframe[data-figure-frame]")) {
				syncIframeTheme(iframe, nextTheme);
			}
			for (const listener of this.themeListeners) {
				try {
					listener(nextTheme);
				} catch (error) {
					console.error("[blog-figure] Theme change listener failed:", error);
				}
			}
		});

		// Hydrate any inline SVG placeholders that were not inlined at build time.
		for (const slot of this.querySelectorAll<HTMLElement>("[data-inline-svg-src]")) {
			void mountInlineSvg(slot, signal);
		}

		// Connect theme bridge and auto-height for standalone HTML figure iframes.
		const iframes = Array.from(this.querySelectorAll<HTMLIFrameElement>("iframe[data-figure-frame]"));
		for (const iframe of iframes) {
			const onLoad = () => {
				if (generation !== this.generation || signal.aborted) return;
				syncIframeTheme(iframe, getBlogTheme());
				if (iframe.hasAttribute("data-auto-height")) {
					attachIframeAutoHeight(iframe, addCleanup);
				}
			};
			iframe.addEventListener("load", onLoad, { signal });
			try {
				if (iframe.contentDocument?.readyState === "complete" && iframe.contentDocument.URL !== "about:blank") {
					onLoad();
				}
			} catch {
				// Wait for the load event on cross-origin iframes.
			}
		}

		if (iframes.length > 0) {
			window.addEventListener(
				"message",
				event => {
					const data = event.data as { type?: string; height?: number } | null;
					if (data?.type !== "thought-lite:resize" || typeof data.height !== "number" || data.height <= 0) return;
					const target = iframes.find(frame => frame.contentWindow === event.source);
					if (target) target.style.height = `${Math.ceil(data.height)}px`;
				},
				{ signal }
			);
		}

		// Execute scoped local figure scripts.
		const onThemeChange = (cb: ThemeListener) => {
			this.themeListeners.add(cb);
			return () => {
				this.themeListeners.delete(cb);
			};
		};

		const scripts = Array.from(this.querySelectorAll<HTMLScriptElement>('script[type="application/x-blog-figure"]'));
		for (const scriptEl of scripts) {
			const code = scriptEl.textContent?.trim();
			if (!code) continue;
			try {
				const runner = new AsyncFunction("root", "figure", "host", "theme", "getTheme", "onThemeChange", "onCleanup", "signal", code);
				void runner(figure, figure, this, getBlogTheme(), getBlogTheme, onThemeChange, addCleanup, signal).catch(error => {
					if (!signal.aborted) console.error("[blog-figure] Script execution failed:", error);
				});
			} catch (error) {
				console.error("[blog-figure] Script syntax error:", error);
			}
		}
	}

	disconnectedCallback() {
		this.teardown();
	}

	private teardown() {
		this.generation++;
		this.controller?.abort();
		this.controller = undefined;
		this.unsubscribeTheme?.();
		this.unsubscribeTheme = undefined;
		this.themeListeners.clear();

		while (this.cleanups.length > 0) {
			const cleanup = this.cleanups.pop();
			try {
				cleanup?.();
			} catch (error) {
				console.error("[blog-figure] Cleanup callback failed:", error);
			}
		}
	}
}

if (typeof customElements !== "undefined" && !customElements.get("blog-figure")) {
	customElements.define("blog-figure", BlogFigureElement);
}

export { BlogFigureElement };
