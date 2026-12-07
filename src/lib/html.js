import sanitizeHtml from 'sanitize-html';

// Rich text from the admin editor is cleaned before it is saved, so a stolen admin
// account (or a pasted snippet) can never put scripts on the public website.

const RICH_TEXT = {
  allowedTags: [
    ...sanitizeHtml.defaults.allowedTags, // p, a, ul, li, h1-h6, table, blockquote, ...
    'img',
    'figure',
    'figcaption',
    'iframe',
    'span',
    'u',
    's',
  ],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
    iframe: ['src', 'width', 'height', 'allowfullscreen', 'title'],
    '*': ['class', 'style'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  // Only YouTube / Google Maps embeds
  allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'www.google.com', 'maps.google.com'],
  allowedStyles: {
    '*': {
      'text-align': [/^(left|right|center|justify)$/],
      color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(/],
      'font-weight': [/^(bold|normal|\d{3})$/],
    },
  },
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: attribs.target === '_blank' ? { ...attribs, rel: 'noopener noreferrer' } : attribs,
    }),
  },
};

// Email templates may use inline styles everywhere (email clients need them) but no scripts.
const EMAIL = {
  ...RICH_TEXT,
  allowedTags: [...RICH_TEXT.allowedTags, 'html', 'head', 'body', 'center', 'font'],
  allowedAttributes: { ...RICH_TEXT.allowedAttributes, '*': ['class', 'style', 'align', 'width', 'bgcolor'] },
  allowedStyles: undefined, // keep all inline CSS
  allowVulnerableTags: false,
};

export const cleanRichText = (html) => (html ? sanitizeHtml(html, RICH_TEXT) : html);
export const cleanEmailHtml = (html) => (html ? sanitizeHtml(html, EMAIL) : html);

// Only entities that cannot form markup are decoded (the text may be shown inside HTML somewhere).
const ENTITIES = { '&amp;': '&', '&nbsp;': ' ' };

/**
 * Plain text only: removes every tag (used for inbound messages and text fallbacks).
 * Links keep their address ("Choose a new password: https://…") so plain-text emails still work,
 * and paragraphs / line breaks become new lines.
 */
export const toPlainText = (html) => {
  if (!html) return '';
  const withBreaks = html
    .replace(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (_m, _q, href, label) => {
      const text = label.replace(/<[^>]+>/g, '').trim();
      return text && text !== href ? `${text}: ${href}` : href;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table)>/gi, '\n');
  return sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(amp|nbsp);/g, (e) => ENTITIES[e])
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
