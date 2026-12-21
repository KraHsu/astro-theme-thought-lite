import type { Code, Html, Parent, Root } from "mdast";
import type { Plugin } from "unified";
import { buildBlogFigureHtml, createFigureUid, extractFigureCaptionText, parseFigureMeta } from "../figure-shared";

export interface HtmlBlockOptions {
	/** Directory used to resolve root-relative inline SVG files at build time. */
	publicDir?: string;
}

/**
 * Remark plugin that transforms fenced ```` ```html-block ```` blocks into theme-aware `<blog-figure>` elements.
 * Supports inline SVG/HTML/Canvas, scoped `<style>`, Swup-safe local `<script>`, dual light/dark images, and standalone HTML/SVG files.
 */
const remarkHtmlBlock: Plugin<[HtmlBlockOptions?], Root> = (pluginOptions = {}) => {
	return (tree, file) => {
		let indexInFile = 0;

		const visitParent = (parent: Parent) => {
			for (let i = 0; i < parent.children.length; i++) {
				const node = parent.children[i];
				if (node.type === "code" && (node as Code).lang?.toLowerCase() === "html-block") {
					const code = node as Code;
					const meta = parseFigureMeta(code.meta);
					const uid = createFigureUid(`${file?.path ?? ""}:${indexInFile++}:${code.meta ?? ""}:${code.value}`);
					const html = buildBlogFigureHtml(code.value, meta, uid, pluginOptions.publicDir);
					const captionText = extractFigureCaptionText(meta, code.value);

					const replacement: Html = {
						type: "html",
						value: html,
						position: code.position,
						data: {
							// Store human-readable caption so word-count and search plugins can ignore raw SVG/JS/HTML.
							blogFigure: true,
							captionText
						} as Record<string, unknown>
					};

					parent.children[i] = replacement;
					continue;
				}

				if ("children" in node && Array.isArray((node as Parent).children)) {
					visitParent(node as Parent);
				}
			}
		};

		visitParent(tree);
	};
};

export default remarkHtmlBlock;
