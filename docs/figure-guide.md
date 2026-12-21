# 博客 `<figure>` 配图与交互图表使用指南

博客现已支持在文章（`note` 与 `jotting`）中随时插入样式统一的 `<figure>` 配图，覆盖以下全部场景，并自动读取博客的 **CSS 主题变量**、**Catppuccin / ThoughtLite 配色** 与 **明暗模式实时切换**（兼容 Swup 无刷新路由切换与自动清理）：

- **`.md` 文章**：通过 ```` ```html-block ```` 代码块包裹
- **`.mdx` 文章**：直接导入 `<Figure>` 组件（`import Figure from "$components/Figure.astro"`）

---

## 1. 在 `.md` 中使用 ```` ```html-block ````

### 1.1 内联 SVG / HTML + 博客主题变量

直接在 ```` ```html-block ```` 中写 SVG 或 HTML，即可使用博客的全部 CSS 变量（如 `var(--primary-color)`、`var(--secondary-color)`、`var(--background-color)`、`var(--block-color)`、`var(--shadow-color)`、`var(--accent-color)`、`var(--link-color)`、`var(--info-color)`、`var(--warning-color)`、`var(--danger-color)`、`var(--font-body)`、`var(--font-mono)`）：

````markdown
```html-block caption="图 1：策略评估与策略改进循环" width="560px" framed
<svg viewBox="0 0 420 140" role="img" aria-label="Policy Iteration">
  <rect x="20" y="40" width="140" height="60" rx="10" fill="var(--background-color)" stroke="var(--accent-color)" stroke-width="2" />
  <text x="90" y="75" text-anchor="middle" fill="var(--primary-color)" font-size="14">Policy Evaluation</text>
  <rect x="260" y="40" width="140" height="60" rx="10" fill="var(--background-color)" stroke="var(--info-color)" stroke-width="2" />
  <text x="330" y="75" text-anchor="middle" fill="var(--primary-color)" font-size="14">Policy Improvement</text>
  <path d="M160 60 Q210 30 260 60" fill="none" stroke="var(--secondary-color)" stroke-width="2" />
  <path d="M260 80 Q210 110 160 80" fill="none" stroke="var(--secondary-color)" stroke-width="2" />
</svg>
```
````

> 也可以自己在块内手写完整的 `<figure>...</figure>`（含 `<figcaption>`），插件会自动识别并附加博客样式，不会重复嵌套 `<figure>`。

---

### 1.2 支持局部 CSS 与局部交互 JS（自动响应明暗切换 & Swup 清理）

- 块内的 `<style>` 会自动限定作用域到当前配图，不污染文章其余样式（支持 `[data-theme="dark"] .xxx`、`:host`、`@media`、`@keyframes`）。
- 块内的 `<script>` 会在配图挂载（含 Swup 切页进入）时以**独立异步作用域**执行，自动注入以下变量（支持顶层 `await`）：
  - `root` / `figure`：当前 `<figure>` 元素（使用 `root.querySelector(...)` 避免同页多图冲突）
  - `host`：外层 `<blog-figure>` 元素
  - `theme`：当前主题快照对象 `{ scheme, isDark, name, mode, colors, fonts, cssVar(name) }`
  - `getTheme()`：随时重新读取最新主题
  - `onThemeChange(cb)`：订阅明暗或主题变化（切页时自动取消订阅）
  - `signal`：`AbortSignal`，离开页面时自动 abort（可直接传给 `addEventListener(..., { signal })` 或 `fetch(..., { signal })`）
  - `onCleanup(fn)`：注册额外清理逻辑（如 `cancelAnimationFrame`、`clearInterval`）

````markdown
```html-block caption="图 2：可交互衰减率演示（自动适配明暗主题）" width="600px" framed
<style>
  .controls { display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.75rem; font-size: 0.875rem; }
  canvas { width: 100%; height: 180px; border-radius: 6px; }
</style>

<div class="controls">
  <label>折扣因子 γ = <strong data-val>0.90</strong></label>
  <input type="range" min="0.5" max="0.99" step="0.01" value="0.90" />
</div>
<canvas width="560" height="180"></canvas>

<script>
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const input = root.querySelector("input");
  const label = root.querySelector("[data-val]");

  function draw(currentTheme = getTheme()) {
    const gamma = Number(input.value);
    label.textContent = gamma.toFixed(2);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = currentTheme.colors.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = currentTheme.colors.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let t = 0; t <= 40; t++) {
      const x = 24 + (t / 40) * (canvas.width - 48);
      const y = canvas.height - 24 - Math.pow(gamma, t) * (canvas.height - 48);
      t === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  input.addEventListener("input", () => draw(), { signal });
  onThemeChange((nextTheme) => draw(nextTheme));
  draw(theme);
</script>
```
````

---

### 1.3 明暗双版本图片自动切换

无需写 JS，切页前即生效且支持 Medium Zoom 点击放大：

````markdown
```html-block light="/images/arch-light.png" dark="/images/arch-dark.png" alt="系统架构图" caption="图 3：随博客明暗自动切换" width="680px"
```
````

或者在自定义 HTML 中给任意元素加 `data-theme-only="light"` / `data-theme-only="dark"`。

---

### 1.4 独立静态 / 互动文件（`.svg` 与 `.html`）

1. **独立 `.svg` 文件内联渲染**（`inline` 会将 `public/` 下的 SVG 内联进 DOM，直接继承博客 CSS 变量）：
````markdown
```html-block src="/diagrams/mdp.svg" inline width="640px" caption="图 4：独立 SVG 自动适配主题色"
```
````

2. **独立互动 `.html` 文件**（如 `public/rl/gridworld.html`）：
````markdown
```html-block src="/rl/gridworld.html" height="360px" caption="图 5：独立 HTML 互动配图"
```
````

省略 `height` 或设为 `height="auto"` 时，同源 HTML 会自动根据内容高度撑开。博客运行时会自动向同源 iframe 注入：
- `html[data-theme="light" | "dark"]` 与 `data-visual-theme`
- 全部博客主题 CSS 变量（`--primary-color`、`--background-color`、`--accent-color`、`--font-body` 等）
- `window.__BLOG_THEME__` 以及 `thought-lite:theme` 自定义事件 / `postMessage`

独立 HTML 页面只需直接使用 CSS 变量或监听事件即可：

```js
window.addEventListener("thought-lite:theme", (e) => {
  const { scheme, isDark, colors } = e.detail;
  // 重绘图表
});
```

---

### 元属性速查（`html-block` 与 `<Figure>` 通用）

| 属性 | 说明 | 示例 |
| --- | --- | --- |
| `caption` | 图注（`<figcaption>`） | `caption="图 1：示意图"` |
| `width` | 最大宽度（`full` 等同 `100%`） | `width="640px"` / `width="80%"` |
| `align` | 对齐方式：`center`（默认）/ `left` / `right` | `align="left"` |
| `framed` | 是否显示主题配色卡片边框 | `framed` |
| `light` / `dark` | 明暗双图 URL | `light="/a.png" dark="/b.png"` |
| `alt` | 图片替代文本 | `alt="收敛曲线"` |
| `src` | 独立 `.html` / `.svg` / 图片路径 | `src="/rl/demo.html"` |
| `height` | iframe 高度（默认 `auto`） | `height="360px"` |
| `inline` | 将 `.svg` 内联到 DOM 继承主题变量 | `inline` |
| `zoom` | 图片是否启用放大镜（默认 `true`） | `zoom="false"` |
| `class` | 附加给 `<figure>` 的自定义类名 | `class="my-figure"` |

---

## 2. 在 `.mdx` 中使用 `<Figure>` 组件

`src/content/note/` 与 `src/content/jotting/` 现已同时支持 `.md` 和 `.mdx`（含全文搜索索引）。

```mdx
---
title: 示例 MDX 文章
timestamp: 2026-12-21 12:00:00+08:00
---

import Figure from "$components/Figure.astro";

<Figure caption="图 1：组件式内联配图" width="600px" framed>
  <svg viewBox="0 0 300 100">
    <rect width="300" height="100" rx="8" fill="var(--background-color)" stroke="var(--shadow-color)" />
    <text x="150" y="55" text-anchor="middle" fill="var(--primary-color)">Hello ThoughtLite</text>
  </svg>
</Figure>

<Figure
  light="/images/author.png"
  dark="/images/author-d.png"
  alt="明暗双图"
  caption="图 2：明暗双图自动切换"
  width="320px"
/>

<Figure
  src="/rl/demo.html"
  height="360px"
  caption="图 3：独立互动 HTML"
/>

<Figure
  caption="图 4：通过 script/style prop 添加局部交互"
  width="480px"
  framed
  style=".btn { padding: 4px 10px; border: 1px solid var(--shadow-color); border-radius: 6px; }"
  script={`
    let n = 0;
    const btn = root.querySelector(".btn");
    const render = (t) => { btn.textContent = \`Clicks: \${n} (\${t.scheme})\`; };
    btn.addEventListener("click", () => { n++; render(getTheme()); }, { signal });
    onThemeChange(render);
    render(theme);
  `}
>
  <button type="button" class="btn">Clicks: 0</button>
</Figure>
```

如果要在 `.mdx` 里嵌套自定义 **Svelte 交互组件**，可直接导入主题工具读取并订阅主题变化：

```ts
import { onMount } from "svelte";
import { getBlogTheme, subscribeBlogTheme, type BlogTheme } from "$lib/figure-theme";

let theme: BlogTheme = $state(getBlogTheme());
onMount(() => subscribeBlogTheme(next => (theme = next)));
```
