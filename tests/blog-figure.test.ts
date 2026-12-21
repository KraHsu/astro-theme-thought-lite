import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import figure from "@tuyuritio/rehype-image-figure";
import { buildBlogFigureHtml, parseFigureMeta, sanitizeFigureUrl, scopeFigureCSS, transformFigureScripts } from "../src/lib/figure-shared";
import { buildThemeBridgeCSS, getBlogTheme, subscribeBlogTheme } from "../src/lib/figure-theme";
import remarkReading from "../src/lib/reading";
import remarkHtmlBlock from "../src/lib/remark/html-block";
import plain from "../src/lib/remark/plain";

test("parseFigureMeta parses quoted values, bare flags, and ignores invalid aligns", () => {
	const meta = parseFigureMeta('caption="图 1：贝尔曼方程" width="640px" align=left framed light="/a.png" dark="/b.png" zoom=false');
	assert.equal(meta.caption, "图 1：贝尔曼方程");
	assert.equal(meta.width, "640px");
	assert.equal(meta.align, "left");
	assert.equal(meta.framed, true);
	assert.equal(meta.light, "/a.png");
	assert.equal(meta.dark, "/b.png");
	assert.equal(meta.zoom, false);

	const invalidAlign = parseFigureMeta("align=diagonal inline=false framed=false");
	assert.equal(invalidAlign.align, undefined);
	assert.equal(invalidAlign.inline, false);
	assert.equal(invalidAlign.framed, false);
});

test("sanitizeFigureUrl allows safe relative and http(s) URLs and rejects unsafe protocols", () => {
	assert.equal(sanitizeFigureUrl("/rl/demo.html"), "/rl/demo.html");
	assert.equal(sanitizeFigureUrl("./diagram.svg"), "./diagram.svg");
	assert.equal(sanitizeFigureUrl("https://blog.krahsu.top/rl/demo.html"), "https://blog.krahsu.top/rl/demo.html");
	for (const bad of ["", "javascript:alert(1)", "//evil.example/a.svg", "data:text/html,<script>alert(1)</script>"]) {
		assert.throws(() => sanitizeFigureUrl(bad));
	}
});

test("scopeFigureCSS scopes normal, :host, theme-prefixed, and @media rules without corrupting @keyframes", () => {
	const css = `
		.card { color: var(--primary-color); }
		:host { padding: 12px; }
		[data-theme="dark"] .card { color: var(--accent-color); }
		:root:not([data-theme="light"]) .card { color: var(--info-color); }
		@media (max-width: 640px) { .card { font-size: 14px; } }
		@keyframes pulse { 0% { opacity: 0.4; } 100% { opacity: 1; } }
	`;
	const scoped = scopeFigureCSS(css, "bf-test123");
	assert.match(scoped, /\[data-figure-uid="bf-test123"\] \.card\{color:var\(--primary-color\)\}/);
	assert.match(scoped, /\[data-figure-uid="bf-test123"\]\{padding:12px\}/);
	assert.match(scoped, /\[data-theme="dark"\] \[data-figure-uid="bf-test123"\] \.card\{color:var\(--accent-color\)\}/);
	assert.match(scoped, /:root:not\(\[data-theme="light"\]\) \[data-figure-uid="bf-test123"\] \.card\{color:var\(--info-color\)\}/);
	assert.match(scoped, /@media \(max-width:640px\)\{\[data-figure-uid="bf-test123"\] \.card\{font-size:14px\}\}/);
	assert.match(scoped, /@keyframes pulse\{0%\{opacity:0\.4\}100%\{opacity:1\}\}/);
});

test("transformFigureScripts rewrites inline JS to application/x-blog-figure while preserving JSON scripts", () => {
	const input = `
		<script type="application/json" data-init>{"x":1}</script>
		<script>console.log(theme.scheme);</script>
		<script type="module">const n = root.querySelector("svg");</script>
	`;
	const out = transformFigureScripts(input);
	assert.match(out, /<script type="application\/json" data-init>\{"x":1\}<\/script>/);
	assert.equal((out.match(/type="application\/x-blog-figure"/g) ?? []).length, 2);
});

test("remarkHtmlBlock works inside Astro's Markdown processor for inline SVG, explicit <figure>, dual images, and iframes", async () => {
	const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), "blog-figure-"));
	try {
		fs.writeFileSync(
			path.join(tmpPublic, "sample.svg"),
			'<?xml version="1.0"?><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="var(--accent-color)"/></svg>'
		);

		const processor = await createMarkdownProcessor({
			remarkPlugins: [[remarkHtmlBlock, { publicDir: tmpPublic }], remarkReading],
			rehypePlugins: [figure]
		});

		const md = [
			"Hello world.",
			"",
			'```html-block caption="图 1：内联交互图" width="640px" framed',
			"<style>.dot { fill: var(--accent-color); }</style>",
			'<svg viewBox="0 0 100 40"><circle class="dot" cx="20" cy="20" r="8"/></svg>',
			"<script>root.querySelector('.dot')?.setAttribute('r', theme.isDark ? '10' : '8');</script>",
			"```",
			"",
			'```html-block light="/light.png" dark="/dark.png" alt="明暗切换" caption="图 2：明暗双图"',
			"```",
			"",
			'```html-block src="/sample.svg" inline caption="图 3：内联独立 SVG"',
			"```",
			"",
			'```html-block src="/rl/demo.html" height="320px" caption="图 4：独立 HTML 交互"',
			"```",
			"",
			"```html-block",
			'<figure class="custom"><canvas width="200" height="100"></canvas><figcaption>自定义标签</figcaption></figure>',
			"```"
		].join("\n");

		const result = await processor.render(md);
		assert.match(
			result.code,
			/<blog-figure class="blog-figure-host" data-figure-uid="bf-[a-f0-9]{10}" data-align="center" style="--figure-width:640px">/
		);
		assert.match(result.code, /class="blog-figure blog-figure--framed"/);
		assert.match(result.code, /type="application\/x-blog-figure"/);
		assert.match(result.code, /data-theme-only="light"/);
		assert.match(result.code, /data-theme-only="dark"/);
		assert.match(result.code, /<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="var\(--accent-color\)"(?:><\/circle>|\/>)<\/svg>/);
		assert.match(result.code, /<iframe class="blog-figure__frame" data-figure-frame(?:="")? src="\/rl\/demo\.html"/);
		assert.match(result.code, /style="height:320px"/);
		// Explicit <figure> must not be double-nested.
		assert.doesNotMatch(result.code, /<figure[^>]*>\s*<div[^>]*>\s*<figure/i);
		assert.match(result.code, /<figure class="blog-figure custom">/);

		// Reading time counts prose + figure captions, NOT raw SVG/JS/CSS markup.
		const words = (result.metadata.frontmatter as { words?: number }).words ?? 0;
		const proseAndCaptionsOnly = await processor.render(
			"Hello world. 图 1：内联交互图 图 2：明暗双图 图 3：内联独立 SVG 图 4：独立 HTML 交互 自定义标签"
		);
		assert.equal(words, (proseAndCaptionsOnly.metadata.frontmatter as { words?: number }).words);
	} finally {
		fs.rmSync(tmpPublic, { recursive: true, force: true });
	}
});

test("plain search extractor indexes figure captions without leaking SVG/CSS/JS code", async () => {
	const md = [
		'import Figure from "$components/Figure.astro";',
		"",
		"正文中讨论策略评估。",
		"",
		'```html-block caption="收敛曲线示意"',
		'<svg viewBox="0 0 100 100"><path d="M0 0 L100 100"/></svg>',
		"<script>const secretTokenForCode = 12345;</script>",
		"```"
	].join("\n");

	const text = String(await plain.process(md));
	assert.match(text, /正文中讨论策略评估/);
	assert.match(text, /收敛曲线示意/);
	assert.doesNotMatch(text, /import Figure/);
	assert.doesNotMatch(text, /viewBox/);
	assert.doesNotMatch(text, /secretTokenForCode/);
});

test("buildBlogFigureHtml escapes caption HTML and preserves explicit figcaption without duplication", () => {
	const html = buildBlogFigureHtml("<svg></svg>", { caption: 'A < B & "C"' }, "bf-escape");
	assert.match(html, /<figcaption>A &lt; B &amp; &quot;C&quot;<\/figcaption>/);

	const explicit = buildBlogFigureHtml("<figure><svg></svg><figcaption>Existing</figcaption></figure>", { caption: "Ignored" }, "bf-exist");
	assert.equal((explicit.match(/<figcaption>/g) ?? []).length, 1);
	assert.match(explicit, /<figcaption>Existing<\/figcaption>/);
});

test("getBlogTheme, buildThemeBridgeCSS, and subscribeBlogTheme react to live theme updates", () => {
	let dark = false;
	const cssVars: Record<string, string> = {
		"--primary-color": "#4c4f69",
		"--secondary-color": "#6c6f85",
		"--weak-color": "#9ca0b0",
		"--background-color": "#eff1f5",
		"--block-color": "#e6e9ef",
		"--shadow-color": "#ccd0da",
		"--selection-color": "#acb0be80",
		"--accent-color": "#40a02b",
		"--link-color": "#209fb5",
		"--heatmap-color": "#40a02b",
		"--success-color": "#40a02b",
		"--info-color": "#1e66f5",
		"--warning-color": "#df8e1d",
		"--danger-color": "#d20f39",
		"--code-background-color": "#e6e9ef",
		"--font-body": "serif",
		"--font-mono": "monospace",
		"--font-cursive": "cursive"
	};

	let observerCallback: (() => void) | undefined;
	const origMO = globalThis.MutationObserver;
	globalThis.MutationObserver = class MockMutationObserver {
		constructor(cb: MutationCallback) {
			observerCallback = () => cb([], this as unknown as MutationObserver);
		}
		observe() {}
		disconnect() {
			observerCallback = undefined;
		}
		takeRecords() {
			return [];
		}
	} as unknown as typeof MutationObserver;

	try {
		const dataset: Record<string, string> = { theme: "light", visualTheme: "catppuccin", colorMode: "system" };
		const mockDoc = {
			documentElement: { dataset },
			defaultView: {
				getComputedStyle: () => ({
					getPropertyValue: (name: string) => cssVars[name] ?? ""
				}),
				matchMedia: () => ({
					matches: dark,
					addEventListener() {},
					removeEventListener() {}
				})
			}
		} as unknown as Document;

		const initial = getBlogTheme(mockDoc);
		assert.equal(initial.scheme, "light");
		assert.equal(initial.isDark, false);
		assert.equal(initial.name, "catppuccin");
		assert.equal(initial.colors.accent, "#40a02b");
		assert.equal(initial.cssVar("background-color"), "#eff1f5");

		const bridgeCss = buildThemeBridgeCSS(initial);
		assert.match(bridgeCss, /color-scheme:light/);
		assert.match(bridgeCss, /--accent-color:#40a02b/);

		const seen: string[] = [];
		const unsubscribe = subscribeBlogTheme(next => seen.push(`${next.scheme}:${next.colors.background}`), mockDoc);

		dark = true;
		dataset.theme = "dark";
		cssVars["--background-color"] = "#1e1e2e";
		observerCallback?.();

		assert.deepEqual(seen, ["dark:#1e1e2e"]);

		unsubscribe();
		dataset.theme = "light";
		observerCallback?.();
		assert.deepEqual(seen, ["dark:#1e1e2e"]);
	} finally {
		globalThis.MutationObserver = origMO;
	}
});
