// Import translation files for different locales
import config from "$config";
import { type LocalizedText, resolveLocalized } from "$lib/config";
import taxonomy from "./taxonomy.yaml";
import en from "./en/index.yaml";
import enScript from "./en/script.yaml";
import enLinkroll from "./en/linkroll.yaml";
import enEmail from "./en/email.yaml";
import zhCN from "./zh-cn/index.yaml";
import zhCNScript from "./zh-cn/script.yaml";
import zhCNLinkroll from "./zh-cn/linkroll.yaml";
import zhCNEmail from "./zh-cn/email.yaml";
import ja from "./ja/index.yaml";
import jaScript from "./ja/script.yaml";
import jaLinkroll from "./ja/linkroll.yaml";
import jaEmail from "./ja/email.yaml";

// Translation object mapping locale codes to their respective translation data
const translations = {
	en: {
		index: en,
		script: enScript,
		linkroll: enLinkroll,
		email: enEmail
	},
	"zh-cn": {
		index: zhCN,
		script: zhCNScript,
		linkroll: zhCNLinkroll,
		email: zhCNEmail
	},
	ja: {
		index: ja,
		script: jaScript,
		linkroll: jaLinkroll,
		email: jaEmail
	}
};

// Define Language type based on available translations
type Language = keyof typeof translations;

// Define Namespace type based on keys in the translation objects
type TranslationNamespace = keyof (typeof translations)[Language];

/**
 * Validate if the provided language is supported
 * @param language - The target language/locale code
 * @throws Error if the language is not supported
 */
function validateLanguage(language: string): asserts language is Language {
	if (!(language in translations)) throw new Error(`Unsupported language: ${language}. Available: ${Object.keys(translations).join(", ")}`);
}

/**
 * Create an internationalization function for a specific language
 * @param language - The target language/locale code
 * @param namespace - Optional namespace prefix to prepend to all translation keys
 * @returns Translation function that can translate keys with parameter substitution
 */
export default function i18nit(
	language: string,
	namespace?: TranslationNamespace
): (key: string, params?: Record<string, string | number>) => string {
	// Ensure the provided language is valid
	validateLanguage(language);

	// Select the appropriate translation dictionary based on language and namespace
	const dictionary = translations[language][namespace ?? "index"];

	// Initialize pluralization rules for the specified language
	const rules = new Intl.PluralRules(language);

	/**
	 * Main translation function with parameter interpolation
	 * Navigates through nested translation object using dot notation and supports parameter substitution
	 * @param key - Dot-separated key path to look up translation
	 * @param params - Optional parameters for string interpolation (replaces {paramName} placeholders)
	 * @returns Translated and interpolated string, or the original key if translation not found
	 */
	function t(key: string, params?: Record<string, string | number>): string {
		const keys = key.split(".");
		let value: any = dictionary;

		// Navigate through the nested translation object
		for (const key of keys) {
			if (value === undefined || value === null) break;
			value = value[key];
		}

		// Handle pluralization if value is an object and 'count' parameter is provided
		if (value && typeof value === "object" && params?.count !== undefined && typeof params.count === "number") {
			// Determine the pluralization rule for the given count
			const rule = rules.select(params.count);

			// Select the appropriate plural form or fallback to 'other'
			const plural = value[rule] || value.other;
			if (typeof plural === "string") value = plural;
		}

		// Return the original key if translation not found
		if (value === undefined || typeof value !== "string") return key;

		// Perform parameter interpolation
		if (params) return value.replace(/\{(\w+)\}/g, (_, param) => String(params[param] ?? `{${param}}`));

		return value;
	}

	return t;
}

export type TaxonomyType = "series" | "tags";
type TaxonomyEntry = string | Record<string, string | undefined>;
type TaxonomyDictionary = Partial<Record<TaxonomyType, Record<string, TaxonomyEntry> | null>>;

/**
 * Translate a taxonomy key (`series` or `tags`) into the target locale.
 * Uses direct property lookup (safe for keys containing dots such as `Node.js`)
 * and falls back to the default locale or the original key when no entry is defined.
 * @param type - Taxonomy category (`"series"` or `"tags"`)
 * @param key - Canonical key from frontmatter / URL query parameters
 * @param locale - Target locale code
 * @returns Localized display label
 */
export function localizeTaxonomy(type: TaxonomyType, key: string, locale: string): string {
	const group = (taxonomy as TaxonomyDictionary | null | undefined)?.[type];
	if (!group || !Object.hasOwn(group, key)) return key;

	const entry = group[key];
	if (!entry) return key;
	if (typeof entry === "string") return entry;

	return entry[locale] || entry[config.i18n.defaultLocale] || key;
}

/**
 * Translate a series key into the target locale, falling back to the original key.
 */
export function localizeSeries(series: string, locale: string): string {
	return localizeTaxonomy("series", series, locale);
}

/**
 * Translate a tag key into the target locale, falling back to the original key.
 */
export function localizeTag(tag: string, locale: string): string {
	return localizeTaxonomy("tags", tag, locale);
}

/**
 * Resolve a localized site config value (`title`, `prologue`, `description`, etc.) for the target locale.
 * Falls back to `config.i18n.defaultLocale`, then the first non-empty translation, or an empty string.
 */
export function localize(value: LocalizedText<typeof config.i18n.locales> | undefined, locale: string = config.i18n.defaultLocale): string {
	return resolveLocalized(value, locale, config.i18n.defaultLocale);
}

/**
 * Return all canonical keys configured in `taxonomy.yaml` for the given taxonomy type.
 */
export function getTaxonomyKeys(type: TaxonomyType): string[] {
	const group = (taxonomy as TaxonomyDictionary | null | undefined)?.[type];
	return group ? Object.keys(group) : [];
}

/**
 * Resolve user-entered taxonomy input (canonical key, case variant, or localized label in any locale)
 * back to its canonical key.
 * Checks canonical keys and localized labels in `taxonomy.yaml` first, then falls back to
 * case-insensitive matching against `existingKeys` (e.g. scanned from content frontmatter).
 * Returns the trimmed input unchanged if no match is found.
 */
export function resolveTaxonomyKey(type: TaxonomyType, input: string, existingKeys: Iterable<string> = []): string {
	const trimmed = input.trim();
	if (!trimmed) return "";

	const lower = trimmed.toLowerCase();
	const group = (taxonomy as TaxonomyDictionary | null | undefined)?.[type];

	if (group) {
		if (Object.hasOwn(group, trimmed)) return trimmed;

		for (const key of Object.keys(group)) {
			if (key.toLowerCase() === lower) return key;
		}

		for (const [key, entry] of Object.entries(group)) {
			if (!entry) continue;
			if (typeof entry === "string") {
				if (entry.trim().toLowerCase() === lower) return key;
			} else {
				for (const label of Object.values(entry)) {
					if (typeof label === "string" && label.trim().toLowerCase() === lower) return key;
				}
			}
		}
	}

	for (const key of existingKeys) {
		if (key.toLowerCase() === lower) return key;
	}

	return trimmed;
}
