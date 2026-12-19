/**
 * The single HTML sink (parity item 3). Formatted HTML is only ever inserted through the
 * `sanitizedHtml` Svelte action: native `setHTML` with active content removed, otherwise a
 * DOMPurify fragment, otherwise `textContent`. Links are normalised afterwards.
 */
export { sanitizedHtml, setSanitizedHtml } from './sanitize'
