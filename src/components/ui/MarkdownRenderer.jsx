import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

/**
 * Normalizes LLM markdown/LaTeX output so remark-math and KaTeX parse it reliably
 * without turning prose red or logging strict-mode Unicode warnings.
 */
function normalizeMarkdownMath(raw) {
  if (typeof raw !== 'string') return '';

  // Replace Unicode non-breaking hyphens/spaces that trigger KaTeX unknownSymbol warnings
  const base = raw
    .replace(/\u2011|\u2010|\u2012/g, '-')
    .replace(/\u00a0/g, ' ');

  // Leave fenced code blocks and inline code untouched
  const segments = base.split(/(```[\s\S]*?```|`[^`\n]+`)/g);

  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;

      let out = seg;

      // Convert \[ ... \] display math to $$ ... $$ on its own lines
      out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => `\n\n$$\n${inner.trim()}\n$$\n\n`);

      // Convert \( ... \) inline math to $ ... $
      out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${inner.trim()}$`);

      // Ensure multi-line $$...$$ blocks have newlines around $$ so remark-math recognizes mathFlow
      out = out.replace(/\$\$([\s\S]*?)\$\$/g, (match, inner) => {
        if (inner.includes('\n')) {
          return `\n\n$$\n${inner.trim()}\n$$\n\n`;
        }
        return match;
      });

      return out;
    })
    .join('');
}

export const MarkdownRenderer = ({ content, className = '' }) => {
  if (!content) return null;
  const normalizedContent = normalizeMarkdownMath(content);

  return (
    <div className={`markdown-content text-xs sm:text-[13.5px] leading-relaxed text-zinc-700 space-y-2.5 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          h1: ({ node, ...props }) => <h1 className="font-display font-bold text-base sm:text-lg text-zinc-900 mt-3 mb-1" {...props} />,
          h2: ({ node, ...props }) => <h2 className="font-display font-bold text-sm sm:text-base text-zinc-900 mt-2.5 mb-1" {...props} />,
          h3: ({ node, ...props }) => <h3 className="font-display font-semibold text-xs sm:text-sm text-zinc-900 mt-2 mb-0.5" {...props} />,
          p: ({ node, ...props }) => <p className="leading-relaxed text-zinc-700 mb-2" {...props} />,
          strong: ({ node, ...props }) => <strong className="font-semibold text-zinc-900" {...props} />,
          em: ({ node, ...props }) => <em className="italic text-zinc-800" {...props} />,
          ul: ({ node, ...props }) => <ul className="list-disc list-outside pl-4 space-y-1 my-1.5" {...props} />,
          ol: ({ node, ...props }) => <ol className="list-decimal list-outside pl-4 space-y-1 my-1.5" {...props} />,
          li: ({ node, ...props }) => <li className="text-zinc-700 leading-normal" {...props} />,
          blockquote: ({ node, ...props }) => (
            <blockquote className="border-l-2 border-zinc-400 pl-3 py-1 my-2 italic text-zinc-600 bg-zinc-50/50 rounded-r" {...props} />
          ),
          pre: ({ node, children, ...props }) => (
            <pre
              className="my-2.5 rounded-xl border border-zinc-200/90 bg-zinc-900 text-zinc-100 p-3 overflow-x-auto font-mono text-xs shadow-2xs [&>code]:bg-transparent [&>code]:border-0 [&>code]:p-0 [&>code]:text-zinc-100 [&>code]:font-normal [&>code]:rounded-none"
              {...props}
            >
              {children}
            </pre>
          ),
          code: ({ node, className: codeClass, children, ...props }) => (
            <code
              className={`px-1.5 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/80 font-mono text-[11.5px] text-zinc-900 font-semibold ${codeClass || ''}`}
              {...props}
            >
              {children}
            </code>
          ),
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
};

export default MarkdownRenderer;
