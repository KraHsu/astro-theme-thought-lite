---
title: 国際化設定ガイド
timestamp: 2026-03-21 00:00:00+00:00
series: Guide
tags: [Configuration, Astro]
description: テーマの多言語サポートの設定方法の詳細ガイド、デフォルト言語の変更、新しい言語の追加、翻訳ファイルの管理、コンテンツディレクトリ構造の設定を含む。
toc: true
---

テーマには多言語サポートが組み込まれており、デフォルト言語は**英語（`en`）**です。

国際化のコア設定は `site.config.ts` の `i18n` フィールドにあり、ここで有効にする言語リストとデフォルト言語を指定します：

```ts
export default siteConfig({
  i18n: {
    // 配列の順序は言語ピッカーでの表示順序を決定します
    locales: ["en", "zh-cn", "ja"],
    // デフォルト言語は `locales` の値である必要があります
    defaultLocale: "ja"
  },
});
```

## 単一言語モード

単一の言語のみでサイトを構築する場合は、以下の手順でファイル構造を簡素化し、制作フローを最適化できます。

> [!Warning]
> `i18n` 設定フィールドを直接削除しないでください。テーマが正常に動作しなくなります！

`site.config.ts` の `i18n.locales` で必要な言語のみを保持し、他の項目を削除します：

```ts
export default siteConfig({
  i18n: {
    locales: ["ja"],
    defaultLocale: "ja"
  },
});
```

### コンテンツディレクトリの調整

単一言語モードでは、言語サブディレクトリは不要になります。コンテンツファイルを対応するセクションディレクトリに直接配置できます。

以下は「文記」セクションのディレクトリ構造の比較例です：

**多言語モードでは、セクションの下に言語ディレクトリで区切る必要があります：**

```
content/
└── note/
    ├── en/
    │   └── post.md
    ├── ja/
    │   └── post.md
    └── zh-cn/
        └── post.md
```

**単一言語ディレクトリ構造では、言語階層を省いてファイルを直接保存します：**

```
content/
└── note/
    └── post.md
```

> [!Tip]
> - 単一言語モードでは、言語切り替え機能が自動的に非表示になります。
> - `src/i18n/` にあるインターフェースの翻訳ファイルは残せます。

## 新しい言語の追加

プリセットされていない言語を追加するには、以下の手順で設定してください（クリンゴン語 `tlh` を例にします）：

### 1. 新しい言語の登録

`site.config.ts` の `i18n.locales` 配列に新しい言語を追加します：

```ts
export default siteConfig({
  i18n: {
    locales: ["en", "zh-cn", "ja", "tlh"],
    defaultLocale: "en"
  },
});
```

### 2. 翻訳ファイルの作成

`src/i18n/` ディレクトリに対応する **YAML** 翻訳ファイルを作成します。`i18n` ディレクトリ内の既存の翻訳ファイルの形式を参考にしてください：

```yaml
# src/i18n/tlh/index.yaml

# 注意：現在の言語の表示名として `language` フィールドを追加します
language: tlhIngan Hol
...
```

`src/i18n/index.ts` で新しい翻訳ファイルをインポートします：

```ts
import tlh from "./tlh/index.yaml";
import tlhScript from "./tlh/script.yaml";
import tlhLinkroll from "./tlh/linkroll.yaml";

const translations = {
  ...,
  tlh: {
    index: tlh,
    script: tlhScript,
    linkroll: tlhLinkroll
  }
};
```

### 3. コンテンツ言語サブディレクトリの作成

各コンテンツセクションの下に対応する言語ディレクトリを作成します：

```
content/
├── note/tlh/
├── jotting/tlh/
├── information/tlh/
└── preface/tlh/
```

### 4. フォントの追加

新しい言語に特定のフォントが必要な場合は、`astro.config.ts` の `fonts` に新しいフォントを登録してください：

```ts
{
  name: "Noto Serif TLH",
  provider: SpecificFontProvider(),
  weights: [400, 700],
  fallbacks: ["serif"],
  cssVariable: "--font-noto-serif-tlh"
}
```

そして、`src/layouts/App.astro` でフォントのマッピングを追加します：

```ts
// src/layouts/App.astro
const mainFonts: Record<string, CssVariable> = {
  ...,
  tlh: "--font-noto-serif-tlh"
};
```

その言語の Open Graph 画像生成をサポートする必要がある場合は、`src/graph/index.ts` にフォントファイルのリンクを追加してください：

```ts
// Locale-specific font URLs
const fonts: Record<string, string> = {
  ...,
  tlh: "https://....otf"
};
```

### 5. タグ・シリーズ・サイト情報の翻訳を追加

`src/i18n/taxonomy.yaml` に新しい言語のシリーズ・タグ翻訳を追加し、`site.config.ts` で言語ごとのマップを使用している `title`、`prologue`、`description` にも該当言語のエントリを追加します。

## タグ・シリーズ・サイト情報の国際化

### タグとシリーズ

記事の frontmatter 内の `series` と `tags` には共通の正規キー（例：`Guide`、`Configuration`）を使用することで、言語をまたいだシリーズグルーピングや URL フィルターパラメーター（`?series=&tag=`）の一貫性を保てます。

`src/i18n/taxonomy.yaml` に各言語の表示名をまとめて設定します：

```yaml
series:
  Guide:
    en: Guide
    zh-cn: 指南
    ja: ガイド

tags:
  Configuration:
    en: Configuration
    zh-cn: 配置
    ja: 設定
```

> [!Tip]
> - 翻訳の解決は `locale → defaultLocale → key` の順でフォールバックします（空文字列もフォールバック対象です）。そのため、該当言語の翻訳が未定義のキー（`Astro` や `GitHub` などの固有名詞）も自動的にフォールバックされます。
> - すべての言語で同じ表示名を使うキーは、`src/i18n/taxonomy.yaml` で文字列の省略記法（例：`Astro: Astro`）も使用できます。
> - `pnpm new` 実行時は、`taxonomy.yaml` と既存記事から収集したシリーズ・タグを選択できるほか、新しい項目を自由に入力することもできます。

### サイト情報

`site.config.ts` の `title`、`prologue`、`description` は、通常の文字列または言語ごとのマップオブジェクトの両方に対応しています：

```ts
export default siteConfig({
  title: "ThoughtLite",
  prologue: {
    en: "If you need a website\nthat loads fast and has great SEO, then Astro is for you.",
    ja: "高速に読み込まれ、優れた SEO を備えた\nウェブサイトが必要なら、Astro が最適です。"
  },
  description: {
    en: "A modern Astro theme focused on content creation.",
    ja: "コンテンツ制作に特化したモダンな Astro テーマ。"
  }
});
```

言語ごとのマップを使用した場合、値の解決は `locale → defaultLocale → 最初に定義された値 → ""` の順でフォールバックします（空文字列もフォールバック対象です）。
