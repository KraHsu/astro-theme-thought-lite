#!/usr/bin/env tsx

import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { cancel, confirm, intro, isCancel, log, multiselect, note, outro, select, spinner, text } from "@clack/prompts";
import { Temporal } from "temporal-polyfill";
import { parse, stringify } from "yaml";
import i18nit, { getTaxonomyKeys, localizeSeries, localizeTag, resolveTaxonomyKey } from "$i18n";
import config, { monolocale } from "../site.config";

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const CUSTOM_SERIES = "__custom__";

/**
 * Deduplicate strings case-insensitively while preserving the first occurrence's casing and order.
 */
function dedupeCaseInsensitive(values: Iterable<string>): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const value of values) {
		const key = value.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(value);
	}
	return result;
}

/**
 * Collect canonical series and tag keys from both `src/i18n/taxonomy.yaml` and existing content frontmatter.
 */
function collectExistingTaxonomy(contentRoot: string): { series: string[]; tags: string[] } {
	const series = new Set<string>(getTaxonomyKeys("series"));
	const tags = new Set<string>(getTaxonomyKeys("tags"));

	for (const section of ["note", "jotting"] as const) {
		const dir = join(contentRoot, section);
		if (!existsSync(dir)) continue;

		for (const file of globSync("**/*.md", { cwd: dir, exclude: ["**/_*", "**/_*/**"] })) {
			const raw = readFileSync(join(dir, file), "utf-8");
			const match = raw.match(FRONTMATTER);
			if (!match) continue;

			try {
				const data = parse(match[1]) as { series?: unknown; tags?: unknown } | null;
				if (typeof data?.series === "string" && data.series.trim()) {
					series.add(resolveTaxonomyKey("series", data.series, series));
				}
				if (Array.isArray(data?.tags)) {
					for (const tag of data.tags) {
						if (typeof tag === "string" && tag.trim()) {
							tags.add(resolveTaxonomyKey("tags", tag, tags));
						}
					}
				}
			} catch {
				// Ignore malformed frontmatter while scanning suggestions
			}
		}
	}

	return { series: dedupeCaseInsensitive(series), tags: dedupeCaseInsensitive(tags) };
}

const t = i18nit(config.i18n.defaultLocale, "script");

const CANCEL_MESSAGE = t("new.cancel");

// Main function: Interactive CLI script for creating new articles
!(async () => {
	console.clear();
	intro(`📝 ${t("new.welcome")}`);

	// Determine the base content directory path
	const contentRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "content");
	let path = contentRoot;

	// Select content type: Note, Jotting, or Preface
	const contentType = await select({
		message: t("new.step.type"),
		options: [
			{ label: t("new.note.name"), value: "note", hint: t("new.note.description") },
			{ label: t("new.jotting.name"), value: "jotting", hint: t("new.jotting.description") },
			{ label: t("new.preface.name"), value: "preface", hint: t("new.preface.description") }
		]
	});

	// Exit if user cancels the selection
	isCancel(contentType) && (cancel(CANCEL_MESSAGE), process.exit(0));

	// Update path based on selected content type
	path = join(path, contentType);

	// Select language for the article (skip if single language mode)
	let locale = config.i18n.defaultLocale;
	if (!monolocale) {
		const selected = await select({
			message: t("new.step.language"),
			options: config.i18n.locales.map(locale => ({ label: i18nit(locale)("language"), value: locale })),
			initialValue: config.i18n.defaultLocale
		});

		// Exit if user cancels the selection
		isCancel(selected) && (cancel(CANCEL_MESSAGE), process.exit(0));
		locale = selected;

		// Update path based on selected locale
		path = join(path, locale);
	}

	// Generate timestamp in ISO format with timezone
	let content = "";
	const now = Temporal.Now.zonedDateTimeISO().toString({ smallestUnit: "second", timeZoneName: "never" });
	const timestamp = new Date(now);

	// Generate frontmatter metadata based on content type
	let information: {
		title?: string;
		timestamp: Date;
		series?: string;
		tags?: string[];
		description?: string;
		sensitive?: boolean;
		toc?: boolean;
		top?: number;
		draft?: boolean;
	};
	if (contentType === "preface") {
		// Preface uses timestamp as filename
		information = { timestamp };

		content += i18nit(locale, "script")("new.preface.start");
		// Generate filename from timestamp (e.g., 1970-01-01-00-00-00.md)
		path = join(path, `${now.substring(0, 19).replace(/[T:]/g, "-")}.md`);
	} else {
		// Note and Jotting require additional metadata
		content += i18nit(locale, "script")("new.article.start");

		// Prompt user to input article title
		const title = await text({
			message: t("new.step.title.name"),
			placeholder: t("new.step.title.placeholder"),
			validate: value => (value ? undefined : t("new.step.title.validate"))
		});

		// Exit if user cancels the input
		isCancel(title) && (cancel(CANCEL_MESSAGE), process.exit(0));

		information = { title, timestamp };

		// Slugify function: Convert title to URL-friendly slug
		// Normalizes Unicode, removes special characters, converts to lowercase and hyphens
		const slugify = (text: string) =>
			text
				.toLowerCase()
				.normalize("NFKC")
				.replace(/[^\p{L}\p{N}\s-]+/gu, "")
				.trim()
				.replace(/\s+/g, "-")
				.replace(/-+/g, "-")
				.replace(/^-+|-+$/g, "");

		// Prompt user to input content ID (filename)
		const id = await text({
			message: t("new.step.id.name"),
			placeholder: t("new.step.id.placeholder"),
			initialValue: slugify(title),
			validate: value => (value && value === slugify(value) ? undefined : t("new.step.id.validate"))
		});

		// Exit if user cancels the input
		isCancel(id) && (cancel(CANCEL_MESSAGE), process.exit(0));

		const existingTaxonomy = collectExistingTaxonomy(contentRoot);

		// If content type is Note, allow user to specify a series
		if (contentType === "note") {
			let seriesValue: string | undefined;

			if (existingTaxonomy.series.length > 0) {
				const seriesOptions = existingTaxonomy.series
					.sort((a, b) => localizeSeries(a, locale).localeCompare(localizeSeries(b, locale), locale))
					.map(key => {
						const label = localizeSeries(key, locale);
						return { label, value: key, hint: label !== key ? key : undefined };
					});

				const selectedSeries = await select({
					message: t("new.step.series.name"),
					options: [
						{ label: t("new.step.series.none"), value: "" },
						...seriesOptions,
						{ label: t("new.step.series.custom"), value: CUSTOM_SERIES }
					],
					maxItems: 10
				});

				// Exit if user cancels the selection
				isCancel(selectedSeries) && (cancel(CANCEL_MESSAGE), process.exit(0));

				if (selectedSeries === CUSTOM_SERIES) {
					const customSeries = await text({
						message: t("new.step.series.customPrompt"),
						placeholder: t("new.step.series.placeholder")
					});

					isCancel(customSeries) && (cancel(CANCEL_MESSAGE), process.exit(0));
					seriesValue = resolveTaxonomyKey("series", customSeries, existingTaxonomy.series) || undefined;
				} else if (selectedSeries) {
					seriesValue = selectedSeries;
				}
			} else {
				// Prompt user to input series name (optional)
				const series = await text({
					message: t("new.step.series.name"),
					placeholder: t("new.step.series.placeholder")
				});

				// Exit if user cancels the input
				isCancel(series) && (cancel(CANCEL_MESSAGE), process.exit(0));
				seriesValue = resolveTaxonomyKey("series", series, existingTaxonomy.series) || undefined;
			}

			// Add series to frontmatter if provided
			if (seriesValue) information.series = seriesValue;
		}

		// Collect tags from existing suggestions and/or free-text input
		const selectedTags: string[] = [];
		if (existingTaxonomy.tags.length > 0) {
			const tagOptions = existingTaxonomy.tags
				.sort((a, b) => localizeTag(a, locale).localeCompare(localizeTag(b, locale), locale))
				.map(key => {
					const label = localizeTag(key, locale);
					return { label, value: key, hint: label !== key ? key : undefined };
				});

			const pickedTags = await multiselect({
				message: t("new.step.tags.select"),
				options: tagOptions,
				maxItems: 10,
				required: false
			});

			isCancel(pickedTags) && (cancel(CANCEL_MESSAGE), process.exit(0));
			selectedTags.push(...pickedTags);
		}

		// Prompt user to input additional tags (comma-separated)
		const tags = await text({
			message: existingTaxonomy.tags.length > 0 ? t("new.step.tags.extra") : t("new.step.tags.name"),
			placeholder: t("new.step.tags.placeholder")
		});

		// Exit if user cancels the input
		isCancel(tags) && (cancel(CANCEL_MESSAGE), process.exit(0));

		// Merge selected and custom tags, resolving canonical keys and deduplicating case-insensitively
		const resolvedExtra = tags
			.split(",")
			.map(tag => resolveTaxonomyKey("tags", tag, existingTaxonomy.tags))
			.filter(Boolean);
		const tagList = dedupeCaseInsensitive([...selectedTags, ...resolvedExtra]);
		if (tagList.length > 0) information.tags = tagList;

		// Prompt user to input description (optional)
		const description = await text({
			message: t("new.step.description.name"),
			placeholder: t("new.step.description.placeholder")
		});

		// Exit if user cancels the input
		isCancel(description) && (cancel(CANCEL_MESSAGE), process.exit(0));

		// Add description to frontmatter if provided
		if (description) information.description = description;

		// Prompt user to select additional options (draft, toc, top, sensitive)
		const options = await multiselect({
			message: t("new.step.options.name"),
			options: [
				{ label: t("new.step.options.draft"), value: "draft" },
				...(contentType === "note" ? [{ label: t("new.step.options.toc"), value: "toc" }] : []),
				{ label: t("new.step.options.top"), value: "top" },
				{ label: t("new.step.options.sensitive"), value: "sensitive" }
			],
			initialValues: ["draft"],
			required: false
		});

		// Exit if user cancels the selection
		isCancel(options) && (cancel(CANCEL_MESSAGE), process.exit(0));

		// Add selected options to frontmatter
		if (options.includes("sensitive")) information.sensitive = true;
		if (options.includes("toc")) information.toc = true;
		if (options.includes("top")) information.top = 1;
		if (options.includes("draft")) information.draft = true;

		// Prompt user to choose file structure: flat (single .md file) or folder (with index.md)
		const folder = await select({
			message: t("new.step.structure.name"),
			options: [
				{ label: t("new.step.structure.flat"), value: "flat", hint: `${id}.md` },
				{ label: t("new.step.structure.folder"), value: "folder", hint: `${id}/index.md` }
			],
			initialValue: "flat"
		});

		// Exit if user cancels the selection
		isCancel(folder) && (cancel(CANCEL_MESSAGE), process.exit(0));

		// Set file path based on selected structure
		if (folder === "folder") {
			// Folder structure: content-type/locale/ID/index.md
			path = join(path, id, "index.md");
		} else {
			// Flat structure: content-type/locale/ID.md
			path = join(path, `${id}.md`);
		}
	}

	// Match Astro's YAML schema so timestamps remain dates and date-like text remains a string.
	const frontmatter = stringify(information, { customTags: ["timestamp"] });
	content = `---
${frontmatter}---

${content}
`;

	// Display the generated content to the user for review
	note(content, t("new.preview", { path }));

	// Confirm with user to proceed with file creation
	const proceed = await confirm({
		message: t("new.step.confirm"),
		initialValue: true
	});

	// Exit if user cancels or chooses not to proceed
	(isCancel(proceed) || !proceed) && (cancel(CANCEL_MESSAGE), process.exit(0));

	// Check if file already exists and prompt for confirmation to overwrite
	if (existsSync(path)) {
		const overwrite = await confirm({
			message: t("new.step.overwrite", { path })
		});

		// Exit if user cancels or chooses not to overwrite
		(isCancel(overwrite) || !overwrite) && (cancel(CANCEL_MESSAGE), process.exit(0));
	}

	// Create parent directories if they don't exist
	mkdirSync(dirname(path), { recursive: true });

	// Write the file to disk
	const waiting = spinner();
	waiting.start(t("new.creating"));

	writeFileSync(path, content, "utf-8");
	waiting.stop(`✅ ${t("new.created")}`);

	// Ask if user wants to open the file in VS Code
	const openInVSCode = await confirm({
		message: `🖥️ ${t("new.open.message")}`,
		initialValue: true
	});

	// Open file in VS Code if confirmed
	if (!isCancel(openInVSCode) && openInVSCode) {
		const { exec } = await import("node:child_process");
		exec(`code "${path}"`, error => error && log.error(`${t("new.open.error")}: ${error.message}`));
	}

	outro(`🎉 ${t("new.done")}`);
})().catch(error => {
	// Handle any errors that occur during execution
	log.error(`${t("new.error")}:`);
	log.error(error);
	process.exit(1);
});
