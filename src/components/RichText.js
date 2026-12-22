import React from "react";
import katex from "katex";

// công thức $...$ / $$...$$, ảnh ⟦imgN⟧, gạch chân U+E000..U+E001
const TOKEN = /(\$\$[^$]+\$\$|\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$(?!\d)|⟦img\d+⟧|\uE000|\uE001)/;

export default function RichText({ text, images = [] }) {
  const out = [];
  let under = false;
  String(text || "")
    .split(TOKEN)
    .forEach((part, i) => {
      if (part === "\uE000") under = true;
      else if (part === "\uE001") under = false;
      else if (!part) return;
      else if (part.startsWith("⟦img")) {
        const src = images[+part.slice(4, -1)];
        out.push(src ? <img key={i} className="fig" src={src} alt="Hình trong đề" /> : <i key={i}>[Hình]</i>);
      } else if (part.length > 2 && part.startsWith("$") && part.endsWith("$")) {
        const display = part.startsWith("$$");
        const tex = part.slice(display ? 2 : 1, display ? -2 : -1);
        const html = katex.renderToString(tex, { throwOnError: false, displayMode: display });
        out.push(<span key={i} dangerouslySetInnerHTML={{ __html: html }} />);
      } else out.push(under ? <u key={i}>{part}</u> : <React.Fragment key={i}>{part}</React.Fragment>);
    });
  return <span className="rich">{out}</span>;
}
