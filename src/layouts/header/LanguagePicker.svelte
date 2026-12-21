<script lang="ts">
import { getRelativeLocaleUrl } from "astro:i18n";
import { onMount } from "svelte";
import config from "$config";
import i18nit from "$i18n";

let { locale }: { locale: string } = $props();

let path: string = $state("");
let search: string = $state("");

const currentPath = () => {
	path = window.location.pathname.slice(`/${locale === config.i18n.defaultLocale ? "" : locale}`.length) || "/";
	const params = new URLSearchParams(window.location.search);
	params.delete("page");
	const query = params.toString();
	search = query ? `?${query}` : "";
};

onMount(() => {
	// Initialize the current path and query string
	currentPath();

	/** Register route update hook */
	const register = () => window.swup?.hooks.on("content:replace", currentPath);

	// Register the hook immediately if swup is already enabled, otherwise wait for the enable event
	window.swup ? register() : document.addEventListener("swup:enable", register, { once: true });

	// Keep query string synchronized when list filters update URL via history.replaceState or browser navigation
	window.addEventListener("url:search", currentPath);
	window.addEventListener("popstate", currentPath);

	return () => {
		window.removeEventListener("url:search", currentPath);
		window.removeEventListener("popstate", currentPath);
	};
});
</script>

{#each config.i18n.locales as target}
	<a data-no-swup href={`${getRelativeLocaleUrl(target, path)}${search}`} lang={target} aria-current={locale === target ? "page" : undefined} class={locale === target ? "font-bold sm:bg-primary sm:text-background pointer-events-none" : ""}>{i18nit(target)("language")}</a>
{/each}
