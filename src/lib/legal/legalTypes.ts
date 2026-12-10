/**
 * Legal documents (Privacy Policy / Terms of Use). Paragraph syntax inside `p`:
 *  - "• text"  → list item;
 *  - "### text" → sub-heading;
 *  - anything else → paragraph.
 */
export type LegalSection = { h: string; p: string[] };
export type LegalDoc = { title: string; intro: string; sections: LegalSection[] };
