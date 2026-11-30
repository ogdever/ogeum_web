import React, { useEffect, useRef, useState } from 'react';
import { Bold, Underline } from 'lucide-react';

/**
 * 본문 서식(굵게 + 밑줄 + 4가지 색상) 지원
 *
 * 저장 형식: 허용된 태그만 담은 HTML 문자열 (서식이 없으면 일반 텍스트 그대로 저장)
 *   - <b>        : 굵게
 *   - <u>        : 밑줄
 *   - <span style="color:#xxxxxx"> : 지정 팔레트 색상만 허용
 *   - <div>, <br>: 줄바꿈
 * 기존 일반 텍스트 데이터는 태그가 없으므로 그대로 텍스트로 표시된다.
 * 렌더링 시 항상 다시 정제(sanitize)하므로 DB에 임의 HTML이 들어가도 스크립트는 실행되지 않는다.
 */

/** 기본 글자색 (검정 = 서식 없음) */
export const DEFAULT_TEXT_COLOR = '#334155';

/** 선택 가능한 색상. hex가 null이면 기본색(색 지정 해제) */
export const RICH_TEXT_COLORS: { key: string; label: string; hex: string | null; swatch: string }[] = [
  { key: 'default', label: '검정(기본색)', hex: null, swatch: '#0f172a' },
  { key: 'sky', label: '진한 하늘색', hex: '#0284c7', swatch: '#0284c7' },
  { key: 'red', label: '빨강', hex: '#dc2626', swatch: '#dc2626' },
  { key: 'gray', label: '회색', hex: '#6b7280', swatch: '#6b7280' },
];

const ALLOWED_COLOR_HEXES = new Set(
  RICH_TEXT_COLORS.map((c) => c.hex).filter((hex): hex is string => Boolean(hex)),
);

const RICH_TAG_PATTERN = /<\/?(b|strong|u|br|div|p|span|font)(\s[^>]*)?\/?>/i;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** "rgb(2, 132, 199)" / "#0284c7" / "#08c" → "#0284c7" */
const normalizeColor = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    return `#${[rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1];
    return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h}`;
  }
  return null;
};

const isBoldWeight = (weight: string) => weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;

type SanitizeOptions = {
  /** 붙여넣기한 외부 HTML: 소스 코드의 줄바꿈/들여쓰기 공백을 일반 웹페이지처럼 정리 */
  collapseWhitespace?: boolean;
};

const DROP_TAGS = ['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'head', 'title', 'meta', 'link', 'xml'];
const BLOCK_TAGS = ['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'blockquote', 'pre'];

/** 허용된 서식만 남기고 새 노드로 재구성 */
const sanitizeChildren = (source: Node, doc: Document, target: Node, opts: SanitizeOptions) => {
  source.childNodes.forEach((child) => {
    const cleaned = sanitizeNode(child, doc, opts);
    if (cleaned) target.appendChild(cleaned);
  });
};

const sanitizeNode = (node: Node, doc: Document, opts: SanitizeOptions): Node | null => {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.textContent || '';
    if (!opts.collapseWhitespace) return doc.createTextNode(raw);
    // 태그 사이의 서식용 공백(줄바꿈 포함)은 제거, 나머지 연속 공백은 한 칸으로
    if (/^[\s]*$/.test(raw) && /[\r\n]/.test(raw)) return null;
    return doc.createTextNode(raw.replace(/[\t\n\r\f ]+/g, ' '));
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (DROP_TAGS.includes(tag)) {
    return null;
  }
  if (tag === 'br') return doc.createElement('br');

  if (BLOCK_TAGS.includes(tag)) {
    const div = doc.createElement('div');
    sanitizeChildren(el, doc, div, opts);
    return div;
  }

  // 표의 칸: 내용 뒤에 공백을 넣어 칸끼리 붙지 않게
  if (tag === 'td' || tag === 'th') {
    const fragment = doc.createDocumentFragment();
    sanitizeChildren(el, doc, fragment, opts);
    fragment.appendChild(doc.createTextNode(' '));
    return fragment;
  }

  // 공통: 굵게/밑줄/색상 판정 (b/strong/u 태그, font color, style 속성)
  let bold = tag === 'b' || tag === 'strong';
  let underline = tag === 'u';
  let color: string | null = null;
  if (tag === 'font') color = normalizeColor(el.getAttribute('color'));
  if (el.style) {
    if (el.style.color) color = normalizeColor(el.style.color) ?? color;
    if (el.style.fontWeight && isBoldWeight(el.style.fontWeight)) bold = true;
    const decoration = `${el.style.textDecoration || ''} ${el.style.textDecorationLine || ''}`;
    if (decoration.includes('underline')) underline = true;
  }

  let content: Node = doc.createDocumentFragment();
  sanitizeChildren(el, doc, content, opts);

  // 밑줄을 색상 안쪽에 두어 밑줄 색이 글자색을 따라가게 함
  if (underline) {
    const only = content.childNodes.length === 1 ? content.firstChild : null;
    if (!color && only && only.nodeType === Node.ELEMENT_NODE && (only as Element).tagName === 'SPAN') {
      // <u><span color>..</span></u> → <span color><u>..</u></span>
      const u = doc.createElement('u');
      while (only.firstChild) u.appendChild(only.firstChild);
      only.appendChild(u);
      content = only;
    } else {
      const u = doc.createElement('u');
      u.appendChild(content);
      content = u;
    }
  }
  if (color && ALLOWED_COLOR_HEXES.has(color)) {
    const span = doc.createElement('span');
    span.setAttribute('style', `color:${color}`);
    span.appendChild(content);
    content = span;
  }
  if (bold) {
    const b = doc.createElement('b');
    b.appendChild(content);
    content = b;
  }
  return content;
};

const parseAndSanitize = (html: string, opts: SanitizeOptions = {}) => {
  const parsed = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const out = document.implementation.createHTMLDocument('');
  const root = out.createElement('div');
  sanitizeChildren(parsed.body, out, root, opts);
  return root;
};

/**
 * 클립보드 HTML → 편집기에 넣을 안전한 HTML.
 * 허용 서식(굵게/밑줄/4색)이 하나도 없으면 null (호출 측에서 일반 텍스트로 붙여넣기)
 */
export const sanitizePastedHtml = (html: string): string | null => {
  // 이 앱처럼 줄바꿈을 그대로 보여주는(pre-wrap) 곳에서 복사한 경우에만 줄바꿈 문자를 유지
  const preserveNewlines = /white-space\s*:\s*pre/i.test(html);
  const root = parseAndSanitize(html, { collapseWhitespace: !preserveNewlines });
  if (!(root.textContent || '').trim()) return null;
  if (!root.querySelector('b, u, span')) return null;
  return root.innerHTML;
};

/** 저장된 본문 → 화면에 넣을 안전한 HTML (기존 일반 텍스트도 처리) */
export const contentToHtml = (content: string | null | undefined): string => {
  if (!content) return '';
  if (!RICH_TAG_PATTERN.test(content)) {
    return escapeHtml(content).replace(/\n/g, '<br>');
  }
  return parseAndSanitize(content).innerHTML;
};

/** 저장된 본문 → 서식 없는 일반 텍스트 (엑셀 등 내보내기용, 줄바꿈 유지) */
export const contentToPlainText = (content: string | null | undefined): string => {
  if (!content) return '';
  if (!RICH_TAG_PATTERN.test(content)) return content;
  const root = parseAndSanitize(content);
  const lines: string[] = [];
  let current = '';
  const walk = (node: Node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        current += child.textContent || '';
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as Element).tagName;
        if (tag === 'BR') {
          lines.push(current);
          current = '';
        } else if (tag === 'DIV') {
          if (current) {
            lines.push(current);
            current = '';
          }
          walk(child);
          lines.push(current);
          current = '';
        } else {
          walk(child);
        }
      }
    });
  };
  walk(root);
  if (current) lines.push(current);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

/** 편집기 HTML → 저장용 문자열 (서식이 없으면 일반 텍스트, 비어 있으면 "") */
export const normalizeEditorHtml = (html: string): string => {
  const root = parseAndSanitize(html);
  if (!(root.textContent || '').trim()) return '';
  // 태그가 하나도 없으면 일반 텍스트로 저장 (엔티티 디코딩된 원문)
  if (!root.querySelector('*')) return root.textContent || '';
  return root.innerHTML;
};

/** 화면 표시용 본문 */
export const RichContent: React.FC<{ content: string | null | undefined; className?: string }> = ({
  content,
  className,
}) => (
  <div
    className={`whitespace-pre-wrap break-words ${className || ''}`}
    dangerouslySetInnerHTML={{ __html: contentToHtml(content) }}
  />
);

type RichTextEditorProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
};

/** 드래그 후 굵게/색상 적용이 가능한 본문 입력기 */
export const RichTextEditor: React.FC<RichTextEditorProps> = ({ value, onChange, placeholder, className }) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string | null>(null);
  const [isEmpty, setIsEmpty] = useState(!value);

  // 외부에서 값이 바뀐 경우(부서 전환, 초기화 등)에만 편집기 내용을 교체
  useEffect(() => {
    const el = editorRef.current;
    if (!el || value === lastEmitted.current) return;
    el.innerHTML = contentToHtml(value);
    lastEmitted.current = value;
    setIsEmpty(!value);
  }, [value]);

  const emit = () => {
    const el = editorRef.current;
    if (!el) return;
    const next = normalizeEditorHtml(el.innerHTML);
    lastEmitted.current = next;
    setIsEmpty(!next);
    onChange(next);
  };

  const ensureSelectionInside = () => {
    const el = editorRef.current;
    const selection = window.getSelection();
    if (!el) return false;
    if (!selection || !selection.anchorNode || !el.contains(selection.anchorNode)) {
      el.focus();
      return false;
    }
    return true;
  };

  const runCommand = (command: 'bold' | 'underline' | 'foreColor', arg?: string) => {
    if (!ensureSelectionInside()) return;
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(command, false, arg);
    emit();
  };

  // 붙여넣기: 굵게/밑줄/4가지 색만 유지하고 나머지 서식은 제거 (Ctrl+Shift+V는 글자만)
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const safeHtml = html ? sanitizePastedHtml(html) : null;
    if (safeHtml) {
      document.execCommand('insertHTML', false, safeHtml);
    } else {
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    }
    emit();
  };

  return (
    <div className={`rounded-xl border border-[#e2e8f0] focus-within:ring-2 focus-within:ring-[#3b82f6] focus-within:border-transparent overflow-hidden ${className || ''}`}>
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-[#e2e8f0] bg-[#f8fafc]">
        <button
          type="button"
          title="굵게 (Ctrl+B)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runCommand('bold')}
          className="p-1.5 rounded-md text-[#0f172a] hover:bg-white border border-transparent hover:border-[#e2e8f0] transition-colors"
        >
          <Bold size={16} strokeWidth={3} />
        </button>
        <button
          type="button"
          title="밑줄 (Ctrl+U)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runCommand('underline')}
          className="p-1.5 rounded-md text-[#0f172a] hover:bg-white border border-transparent hover:border-[#e2e8f0] transition-colors"
        >
          <Underline size={16} strokeWidth={2.5} />
        </button>
        <div className="w-px h-5 bg-[#e2e8f0] mx-1" />
        {RICH_TEXT_COLORS.map((color) => (
          <button
            key={color.key}
            type="button"
            title={color.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('foreColor', color.hex ?? DEFAULT_TEXT_COLOR)}
            className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-[#475569] hover:bg-white border border-transparent hover:border-[#e2e8f0] transition-colors"
          >
            <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ backgroundColor: color.swatch }} />
            {color.label}
          </button>
        ))}
      </div>
      <div className="relative">
        {isEmpty && placeholder && (
          <div className="absolute top-4 left-4 text-lg text-[#94a3b8] pointer-events-none select-none">{placeholder}</div>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emit}
          onBlur={emit}
          onPaste={handlePaste}
          className="w-full h-64 p-4 overflow-y-auto outline-none text-lg leading-relaxed whitespace-pre-wrap break-words"
          style={{ color: DEFAULT_TEXT_COLOR }}
        />
      </div>
    </div>
  );
};
