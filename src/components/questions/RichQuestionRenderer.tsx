import React from 'react';

interface RichQuestionRendererProps {
  text: string;
  className?: string;
  inline?: boolean;
}

/**
 * Pure React AST inline parser (ZERO dangerouslySetInnerHTML).
 * Supports:
 * - **bold**, *italic*, __underline__, ~~strikethrough~~
 * - \frac{num}{den} (vertical mathematical fraction)
 * - \sqrt{val} and \sqrt[n]{val} (radical with overbar)
 * - ^{exp} (superscript / pangkat) and _{sub} (subscript / indeks)
 */
function parseInlineTokens(input: string, keyPrefix = 'in'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let textBuf = '';
  let tokenIdx = 0;

  const flushBuf = () => {
    if (textBuf) {
      nodes.push(textBuf);
      textBuf = '';
    }
  };

  const readBracedGroup = (str: string, startIdx: number): { content: string; endIdx: number } | null => {
    if (str[startIdx] !== '{') return null;
    let depth = 0;
    for (let j = startIdx; j < str.length; j += 1) {
      if (str[j] === '{') depth += 1;
      else if (str[j] === '}') {
        depth -= 1;
        if (depth === 0) {
          return { content: str.slice(startIdx + 1, j), endIdx: j + 1 };
        }
      }
    }
    return null;
  };

  while (i < input.length) {
    // 1. Fraction: \frac{num}{den}
    if (input.startsWith('\\frac{', i)) {
      const numGroup = readBracedGroup(input, i + 5);
      if (numGroup) {
        const denGroup = readBracedGroup(input, numGroup.endIdx);
        if (denGroup) {
          flushBuf();
          const k = `${keyPrefix}_frac_${tokenIdx++}`;
          nodes.push(
            <span
              key={k}
              className="inline-flex flex-col items-center align-middle mx-0.5 leading-none text-[0.88em] font-medium"
            >
              <span className="px-1 pb-0.5 border-b border-current text-center">
                {parseInlineTokens(numGroup.content, `${k}_n`)}
              </span>
              <span className="px-1 pt-0.5 text-center">
                {parseInlineTokens(denGroup.content, `${k}_d`)}
              </span>
            </span>
          );
          i = denGroup.endIdx;
          continue;
        }
      }
    }

    // 2. Square / N-th root: \sqrt{x} or \sqrt[n]{x}
    if (input.startsWith('\\sqrt', i)) {
      let cursor = i + 5;
      let rootDegree: string | null = null;
      if (input[cursor] === '[') {
        const closeBracket = input.indexOf(']', cursor + 1);
        if (closeBracket !== -1) {
          rootDegree = input.slice(cursor + 1, closeBracket);
          cursor = closeBracket + 1;
        }
      }
      const radGroup = readBracedGroup(input, cursor);
      if (radGroup) {
        flushBuf();
        const k = `${keyPrefix}_sqrt_${tokenIdx++}`;
        nodes.push(
          <span key={k} className="inline-flex items-baseline mx-0.5 whitespace-nowrap">
            {rootDegree && (
              <sup className="text-[0.65em] font-semibold mr-px -translate-y-1">
                {rootDegree}
              </sup>
            )}
            <span className="font-serif text-[1.08em] leading-none">√</span>
            <span className="border-t border-current px-0.5 pt-px leading-tight">
              {parseInlineTokens(radGroup.content, `${k}_r`)}
            </span>
          </span>
        );
        i = radGroup.endIdx;
        continue;
      }
    }

    // 3. Superscript: ^{...}
    if (input.startsWith('^{', i)) {
      const supGroup = readBracedGroup(input, i + 1);
      if (supGroup) {
        flushBuf();
        const k = `${keyPrefix}_sup_${tokenIdx++}`;
        nodes.push(
          <sup key={k} className="text-[0.75em] font-medium leading-none">
            {parseInlineTokens(supGroup.content, `${k}_c`)}
          </sup>
        );
        i = supGroup.endIdx;
        continue;
      }
    }

    // 4. Subscript: _{...}
    if (input.startsWith('_{', i)) {
      const subGroup = readBracedGroup(input, i + 1);
      if (subGroup) {
        flushBuf();
        const k = `${keyPrefix}_sub_${tokenIdx++}`;
        nodes.push(
          <sub key={k} className="text-[0.75em] font-medium leading-none">
            {parseInlineTokens(subGroup.content, `${k}_c`)}
          </sub>
        );
        i = subGroup.endIdx;
        continue;
      }
    }

    // 5. Bold: **...**
    if (input.startsWith('**', i)) {
      const end = input.indexOf('**', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const k = `${keyPrefix}_b_${tokenIdx++}`;
        nodes.push(
          <strong key={k} className="font-bold">
            {parseInlineTokens(input.slice(i + 2, end), `${k}_c`)}
          </strong>
        );
        i = end + 2;
        continue;
      }
    }

    // 6. Underline: __...__
    if (input.startsWith('__', i)) {
      const end = input.indexOf('__', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const k = `${keyPrefix}_u_${tokenIdx++}`;
        nodes.push(
          <span key={k} className="underline underline-offset-2">
            {parseInlineTokens(input.slice(i + 2, end), `${k}_c`)}
          </span>
        );
        i = end + 2;
        continue;
      }
    }

    // 7. Strikethrough: ~~...~~
    if (input.startsWith('~~', i)) {
      const end = input.indexOf('~~', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const k = `${keyPrefix}_s_${tokenIdx++}`;
        nodes.push(
          <span key={k} className="line-through">
            {parseInlineTokens(input.slice(i + 2, end), `${k}_c`)}
          </span>
        );
        i = end + 2;
        continue;
      }
    }

    // 8. Italic: *...* (single asterisk, not followed by space at start)
    if (input[i] === '*' && input[i + 1] !== '*' && input[i + 1] !== ' ') {
      const end = input.indexOf('*', i + 1);
      if (end !== -1 && end > i + 1 && input[end - 1] !== ' ') {
        flushBuf();
        const k = `${keyPrefix}_i_${tokenIdx++}`;
        nodes.push(
          <em key={k} className="italic">
            {parseInlineTokens(input.slice(i + 1, end), `${k}_c`)}
          </em>
        );
        i = end + 1;
        continue;
      }
    }

    textBuf += input[i];
    i += 1;
  }

  flushBuf();
  return nodes;
}

export function hasRichFormatting(text: string): boolean {
  if (!text) return false;
  return (
    /\*\*[^*]+\*\*|\*[^*\s][^*]*\*|__[^_]+__|~~[^~]+~~|\\frac\{|\\sqrt|\^\{|_\{|^(\d+[.)]\s|[-•]\s|>\s|\|)/m.test(
      text
    )
  );
}

/**
 * Strips markup cleanly for compact plain-text previews or Excel exports.
 */
export function stripRichMarkup(text: string): string {
  if (!text) return '';
  return text
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1/$2')
    .replace(/\\sqrt\[([^\]]+)\]\{([^}]+)\}/g, '$1√($2)')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\^\{([^}]+)\}/g, '^$1')
    .replace(/_\{([^}]+)\}/g, '_$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*\s][^*]*)\*/g, '$1')
    .replace(/^>\s?/gm, '');
}

export function RichQuestionRenderer({
  text,
  className = '',
  inline = false,
}: RichQuestionRendererProps) {
  if (!text) return null;

  if (inline) {
    return <span className={className}>{parseInlineTokens(text, 'inl')}</span>;
  }

  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let idx = 0;
  let blockKey = 0;

  while (idx < lines.length) {
    const line = lines[idx];

    // Table block: lines starting and ending with |
    if (/^\s*\|.+\|\s*$/.test(line)) {
      const tableLines: string[] = [];
      while (idx < lines.length && /^\s*\|.+\|\s*$/.test(lines[idx])) {
        tableLines.push(lines[idx].trim());
        idx += 1;
      }
      const parsedRows = tableLines
        .filter((row) => !/^\|[\s\-:|]+\|$/.test(row))
        .map((row) =>
          row
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim())
        );

      if (parsedRows.length > 0) {
        const [headRow, ...bodyRows] = parsedRows;
        const bk = `tbl_${blockKey++}`;
        blocks.push(
          <div key={bk} className="overflow-x-auto my-2">
            <table className="min-w-[260px] text-xs sm:text-sm border-collapse border border-slate-300 rounded-lg overflow-hidden">
              <thead className="bg-slate-100">
                <tr>
                  {headRow.map((cell, ci) => (
                    <th
                      key={`${bk}_h_${ci}`}
                      className="border border-slate-300 px-3 py-1.5 text-left font-semibold text-slate-800"
                    >
                      {parseInlineTokens(cell, `${bk}_hc_${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, ri) => (
                    <tr key={`${bk}_r_${ri}`} className="bg-white even:bg-slate-50/70">
                      {row.map((cell, ci) => (
                        <td
                          key={`${bk}_r_${ri}_c_${ci}`}
                          className="border border-slate-300 px-3 py-1.5 text-slate-700"
                        >
                          {parseInlineTokens(cell, `${bk}_rc_${ri}_${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
        continue;
      }
    }

    // Ordered List: 1. ..., 2. ...
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: { num: number; content: string }[] = [];
      while (idx < lines.length && /^\s*\d+\.\s+/.test(lines[idx])) {
        const m = lines[idx].match(/^\s*(\d+)\.\s+(.*)$/);
        if (m) {
          items.push({ num: Number(m[1]), content: m[2] });
        }
        idx += 1;
      }
      const bk = `ol_${blockKey++}`;
      const startNum = items[0]?.num || 1;
      blocks.push(
        <ol
          key={bk}
          start={startNum}
          className="list-decimal pl-5 my-1.5 space-y-1"
        >
          {items.map((item, li) => (
            <li key={`${bk}_${li}`} className="pl-0.5">
              {parseInlineTokens(item.content, `${bk}_li_${li}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Unordered List: - ... or • ...
    if (/^\s*[-•]\s+/.test(line)) {
      const items: string[] = [];
      while (idx < lines.length && /^\s*[-•]\s+/.test(lines[idx])) {
        items.push(lines[idx].replace(/^\s*[-•]\s+/, ''));
        idx += 1;
      }
      const bk = `ul_${blockKey++}`;
      blocks.push(
        <ul key={bk} className="list-disc pl-5 my-1.5 space-y-1">
          {items.map((item, li) => (
            <li key={`${bk}_${li}`} className="pl-0.5">
              {parseInlineTokens(item, `${bk}_li_${li}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Reading Passage / Stimulus Box: > ...
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (idx < lines.length && /^\s*>\s?/.test(lines[idx])) {
        quoteLines.push(lines[idx].replace(/^\s*>\s?/, ''));
        idx += 1;
      }
      const bk = `qt_${blockKey++}`;
      blocks.push(
        <div
          key={bk}
          className="my-2 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={`${bk}_${qi}`} className="leading-relaxed">
              {parseInlineTokens(ql, `${bk}_q_${qi}`)}
            </p>
          ))}
        </div>
      );
      continue;
    }

    // Blank line spacing
    if (line.trim() === '') {
      blocks.push(<div key={`sp_${blockKey++}`} className="h-2" />);
      idx += 1;
      continue;
    }

    // Regular paragraph line
    const bk = `p_${blockKey++}`;
    blocks.push(
      <p key={bk} className="leading-relaxed">
        {parseInlineTokens(line, bk)}
      </p>
    );
    idx += 1;
  }

  return <div className={`space-y-1 ${className}`}>{blocks}</div>;
}
