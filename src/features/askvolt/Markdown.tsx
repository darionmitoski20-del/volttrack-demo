import { Fragment } from 'react';
import { Link } from 'react-router-dom';

/** Small, safe markdown for Ask Volt answers: paragraphs, **bold**, lists, tables and links to app pages. */
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) {
        const cells = lines[i]!.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={`t${i}`} className="my-2 overflow-x-auto">
          <table className="w-full text-[13px]">
            {head && <thead><tr>{head.map((c, j) => <th key={j} className="border-b border-navy-100 px-2 py-1.5 text-left font-semibold text-ink-muted">{inline(c)}</th>)}</tr></thead>}
            <tbody>{body.map((r, k) => <tr key={k} className="border-b border-navy-50">{r.map((c, j) => <td key={j} className="px-2 py-1.5">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!)) { items.push(lines[i]!.replace(/^\s*([-*•]|\d+[.)])\s+/, '')); i++; }
      const L = ordered ? 'ol' : 'ul';
      blocks.push(<L key={`l${i}`} className={`my-1.5 space-y-0.5 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items.map((it, k) => <li key={k}>{inline(it)}</li>)}</L>);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(<p key={`p${i}`} className={h ? 'mt-2 font-semibold' : 'my-1'}>{inline(h ? h[1]! : line)}</p>);
    i++;
  }
  return <div className="leading-relaxed">{blocks}</div>;
}

const SAFE = /^\/(app|me)(\/[A-Za-z0-9/_?=&-]*)?$/;

function inline(s: string): React.ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((p, k) => {
    const b = p.match(/^\*\*([^*]+)\*\*$/);
    if (b) return <strong key={k}>{b[1]}</strong>;
    const l = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (l) return SAFE.test(l[2]!) ? <Link key={k} to={l[2]!} className="font-semibold text-blue-700 hover:underline">{l[1]}</Link> : <Fragment key={k}>{l[1]}</Fragment>;
    return <Fragment key={k}>{p}</Fragment>;
  });
}

/** Plain text of an answer, for copying and reading aloud. */
export function plainText(md: string) {
  return md.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*\|?\s*:?-{2,}.*$/gm, '').replace(/\|/g, ' ').replace(/[ \t]+/g, ' ').trim();
}
