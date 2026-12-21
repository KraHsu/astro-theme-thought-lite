export type BlogColorScheme = "light" | "dark";

export interface BlogThemeColors {
	primary: string;
	secondary: string;
	weak: string;
	background: string;
	block: string;
	shadow: string;
	selection: string;
	accent: string;
	link: string;
	heatmap: string;
	success: string;
	info: string;
	warning: string;
	danger: string;
	codeBackground: string;
}

export interface BlogThemeFonts {
	body: string;
	mono: string;
	display: string;
}

/** Plain, JSON/postMessage-serializable snapshot of the active blog theme. */
export interface BlogThemeSnapshot {
	scheme: BlogColorScheme;
	isDark: boolean;
	name: string;
	mode: string;
	colors: BlogThemeColors;
	fonts: BlogThemeFonts;
}

/** Live theme handle provided to interactive figures and components. */
export interface BlogTheme extends BlogThemeSnapshot {
	/** Read any CSS custom property from `:root` (leading `--` optional). */
	cssVar: (name: string) => string;
}

export const THEME_COLOR_VARS: ReadonlyArray<readonly [keyof BlogThemeColors, string]> = [
	["primary", "--primary-color"],
	["secondary", "--secondary-color"],
	["weak", "--weak-color"],
	["background", "--background-color"],
	["block", "--block-color"],
	["shadow", "--shadow-color"],
	["selection", "--selection-color"],
	["accent", "--accent-color"],
	["link", "--link-color"],
	["heatmap", "--heatmap-color"],
	["success", "--success-color"],
	["info", "--info-color"],
	["warning", "--warning-color"],
	["danger", "--danger-color"],
	["codeBackground", "--code-background-color"]
];

export const THEME_FONT_VARS: ReadonlyArray<readonly [keyof BlogThemeFonts, string]> = [
	["body", "--font-body"],
	["mono", "--font-mono"],
	["display", "--font-cursive"]
];

function readScheme(root: HTMLElement): BlogColorScheme {
	const attr = root.dataset.theme;
	if (attr === "dark" || attr === "light") return attr;
	if (root.dataset.colorMode === "dark") return "dark";
	if (root.dataset.colorMode === "light") return "light";
	return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Read a serializable snapshot of the blog's active theme and CSS variables. */
export function getBlogThemeSnapshot(doc: Document = document): BlogThemeSnapshot {
	const root = doc.documentElement;
	const computed = (doc.defaultView ?? window).getComputedStyle(root);
	const readVar = (cssName: string) => computed.getPropertyValue(cssName).trim();
	const scheme = readScheme(root);

	const colors = {} as BlogThemeColors;
	for (const [key, cssName] of THEME_COLOR_VARS) {
		colors[key] = readVar(cssName);
	}

	const fonts = {} as BlogThemeFonts;
	for (const [key, cssName] of THEME_FONT_VARS) {
		fonts[key] = readVar(cssName);
	}

	return {
		scheme,
		isDark: scheme === "dark",
		name: root.dataset.visualTheme || "thought-lite",
		mode: root.dataset.colorMode || "system",
		colors,
		fonts
	};
}

/** Read the blog's active theme, including a `cssVar()` helper for custom properties. */
export function getBlogTheme(doc: Document = document): BlogTheme {
	const snapshot = getBlogThemeSnapshot(doc);
	const root = doc.documentElement;
	const win = doc.defaultView ?? window;

	return {
		...snapshot,
		cssVar(name: string) {
			const key = name.startsWith("--") ? name : `--${name}`;
			return win.getComputedStyle(root).getPropertyValue(key).trim();
		}
	};
}

/** Build a `:root` CSS block mirroring the blog's active theme variables (for standalone iframes). */
export function buildThemeBridgeCSS(theme: BlogThemeSnapshot): string {
	const declarations: string[] = [`color-scheme:${theme.scheme}`];
	for (const [key, cssName] of THEME_COLOR_VARS) {
		const value = theme.colors[key];
		if (value) declarations.push(`${cssName}:${value}`);
	}
	for (const [key, cssName] of THEME_FONT_VARS) {
		const value = theme.fonts[key];
		if (value) declarations.push(`${cssName}:${value}`);
	}
	return `:root{${declarations.join(";")};}`;
}

/** Subscribe to light/dark or theme palette changes on `document.documentElement`. */
export function subscribeBlogTheme(listener: (theme: BlogTheme) => void, doc: Document = document): () => void {
	const root = doc.documentElement;
	const win = doc.defaultView ?? window;
	let lastKey = "";

	const notify = () => {
		const theme = getBlogTheme(doc);
		const key = `${theme.scheme}|${theme.name}|${theme.colors.background}|${theme.colors.primary}`;
		if (key === lastKey) return;
		lastKey = key;
		listener(theme);
	};

	// Record initial state so only actual changes fire the callback.
	const initial = getBlogTheme(doc);
	lastKey = `${initial.scheme}|${initial.name}|${initial.colors.background}|${initial.colors.primary}`;

	const observer = new MutationObserver(notify);
	observer.observe(root, {
		attributes: true,
		attributeFilter: ["data-theme", "data-visual-theme", "data-color-mode"]
	});

	const media = win.matchMedia?.("(prefers-color-scheme: dark)");
	media?.addEventListener("change", notify);

	return () => {
		observer.disconnect();
		media?.removeEventListener("change", notify);
	};
}
