import type { Code, Parent, Root, RootContent } from "mdast";
// biome-ignore lint/suspicious/noShadowRestrictedNames: toString is a named import from mdast-util-to-string library
import { toString } from "mdast-util-to-string";
import { type Plugin, unified } from "unified";
import parse from "remark-parse";
import GFM from "remark-gfm";
import ins from "remark-ins";
import mark from "remark-flexible-markers";
import mathDisplay from "@tuyuritio/remark-math-display";
import spoiler from "@tuyuritio/remark-spoiler";
import CJK from "remark-cjk-friendly";
import CJKStrikethrough from "remark-cjk-friendly-gfm-strikethrough";
import ruby from "@tuyuritio/remark-ruby";
import attr from "@tuyuritio/remark-attribute";
import math from "remark-math";
import gemoji from "remark-gemoji";
import footnote from "remark-footnotes-extra";
import abbr from "@tuyuritio/remark-abbreviation";
import { remarkExtendedTable as table } from "remark-extended-table";
import alerts from "@tuyuritio/remark-github-alert";
import { extractFigureCaptionText, parseFigureMeta } from "../figure-shared";

function extractSearchableText(node: Root | RootContent): string {
	if (node.type === "code" && (node as Code).lang?.toLowerCase() === "html-block") {
		const code = node as Code;
		return extractFigureCaptionText(parseFigureMeta(code.meta), code.value);
	}
	if (node.type === "html") return "";
	if ("children" in node && Array.isArray((node as Parent).children)) {
		return (node as Parent).children.map(child => extractSearchableText(child)).join(" ");
	}
	return toString(node);
}

const stripMdxStatements: Plugin<[], Root> = () => {
	return tree => {
		tree.children = tree.children.filter(node => {
			if (node.type !== "paragraph") return true;
			const text = toString(node).trim();
			return !/^(?:import|export)\s+/.test(text);
		});
	};
};

const stringifyPlain: Plugin<[], Root, string> = function () {
	this.compiler = tree =>
		extractSearchableText(tree as Root)
			.replace(/\s+/g, " ")
			.trim();
};

export default unified()
	.use(parse)
	.use(GFM, { singleTilde: false })
	.use(ins)
	.use(mark)
	.use(spoiler)
	.use(CJK)
	.use(CJKStrikethrough, { singleTilde: false })
	.use(ruby)
	.use(attr)
	.use(math)
	.use(mathDisplay)
	.use(gemoji)
	.use(footnote)
	.use(abbr)
	.use(table, { colspanWithEmpty: true })
	.use(alerts, { typeFormat: "capitalize" })
	.use(stripMdxStatements)
	.use(stringifyPlain);
