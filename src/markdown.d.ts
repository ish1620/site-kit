import type { SatteriProcessorOptions } from '@astrojs/markdown-satteri';

// One entry of the processor's `mdastPlugins` option, as the processor itself types it.
type Entry = NonNullable<SatteriProcessorOptions['mdastPlugins']>[number];
// A rule: an entry in its object form (a name, and a handler for each kind of node it reads).
// The type is the processor's own, so a rule here and the processor a site installs cannot
// disagree unnoticed.
type Rule = Exclude<Entry, Function | readonly unknown[] | null | undefined | false>;
// A rule that has these handlers, each typed as the processor types it.
type RuleWith<Handler extends keyof Rule> = Rule & { [H in Handler]-?: NonNullable<Rule[H]> };

export declare const lineBreaks: RuleWith<'text'>;

export declare const newTabLinks: RuleWith<'link' | 'linkReference'>;

export declare const noRawHtml: RuleWith<'before' | 'html'>;

// An image that is a figure, as the Markdown wrote it, and the path of its document.
export interface FigureImage {
  src: string;
  alt: string | null;
  // null when there is none (and when the Markdown wrote "").
  title: string | null;
  file: string;
}

// What the site writes for a figure: the <figure>'s class, and the image's address and size.
export interface Figure {
  class: string;
  src: string;
  width: number;
  height: number;
}

export declare function figures(figure: (image: FigureImage) => Figure): RuleWith<'before' | 'image' | 'imageReference'>;
