import read from "reading-time";
import type { Code, Html, Parent, Root, RootContent } from "mdast";
// biome-ignore lint/suspicious/noShadowRestrictedNames: toString is a named import from mdast-util-to-string library
import { toString } from "mdast-util-to-string";
import type { Plugin } from "unified";
import { extractFigureCaptionText, parseFigureMeta } from "./figure-shared";

function extractReadableText(node: Root | RootContent): string {
	if (node.type === "code" && (node as Code).lang?.toLowerCase() === "html-block") {
		const code = node as Code;
		return extractFigureCaptionText(parseFigureMeta(code.meta), code.value);
	}
	if (node.type === "html") {
		const meta = (node as Html).data as { blogFigure?: boolean; captionText?: string } | undefined;
		if (meta?.blogFigure) return meta.captionText ?? "";
	}
	if ("children" in node && Array.isArray((node as Parent).children)) {
		return (node as Parent).children.map(child => extractReadableText(child)).join(" ");
	}
	return toString(node);
}

/**
 * Remark plugin to calculate reading time and word count for markdown content.
 *
 * The word count can be accessed in Astro components via frontmatter.words
 */
const remarkReading: Plugin<[], Root> = () => {
	return (tree, { data }) => {
		// Extract text content from the markdown AST (excluding raw html-block markup)
		const reading = read(extractReadableText(tree));

		// Add word count to Astro frontmatter if available
		data.astro?.frontmatter && (data.astro.frontmatter.words = reading.words);
	};
};

export default remarkReading;
