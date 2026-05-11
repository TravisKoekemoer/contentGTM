// Strip AI-tells from any text that will appear in slides or captions.
// Em dashes, en dashes, curly quotes, non-breaking spaces, lowercase sentence starts, etc.
export function sanitizeText(input) {
  if (!input) return '';
  let out = String(input)
    // em dash → comma+space (preserves sentence flow)
    .replace(/\u2014/g, ', ')
    // en dash → hyphen
    .replace(/\u2013/g, '-')
    // curly double quotes → straight
    .replace(/[\u201c\u201d]/g, '"')
    // curly single quotes → straight apostrophe
    .replace(/[\u2018\u2019]/g, "'")
    // non-breaking spaces / weird spaces → normal space
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    // collapse multiple spaces
    .replace(/ {2,}/g, ' ')
    // clean up any "word ,  word" we created via em-dash replacement
    .replace(/\s+,/g, ',')
    .trim();

  // Capitalize the first letter of each sentence (after . ! ? followed by space)
  out = out.replace(/([.!?])\s+([a-z])/g, (_, punct, letter) => `${punct} ${letter.toUpperCase()}`);

  // Capitalize the very first character of the whole string
  if (out.length > 0) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }

  return out;
}
