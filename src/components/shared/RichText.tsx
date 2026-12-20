import { Fragment } from 'react';

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
}

/** Minimal, safe renderer for the assistant's text: **bold**, "- " bullets and "1. " lists. No HTML is ever interpreted. */
export function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-sm">
      {text.split('\n').map((line, i) => {
        const nested = /^\s{2,}- /.test(line); const bullet = /^\s*- /.test(line); const num = /^\d+\. /.exec(line);
        if (bullet) return <p key={i} className={`flex gap-2 ${nested ? 'ml-5' : ''}`}><span aria-hidden>•</span><span>{inline(line.replace(/^\s*- /, ''))}</span></p>;
        if (num) return <p key={i} className="flex gap-2"><span className="text-muted-foreground">{num[0]}</span><span>{inline(line.slice(num[0].length))}</span></p>;
        return line.trim() === '' ? null : <p key={i}>{inline(line)}</p>;
      })}
    </div>
  );
}
