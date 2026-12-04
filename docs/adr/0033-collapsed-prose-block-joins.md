# 0033: Collapsed prose block joins

Status: Accepted

Date: 2026-10-11

## Context

The hybrid Backspace/Delete binding balanced nonempty selections only. At the beginning of `*CD*` after `**AB**`, ordinary character deletion removed the opening emphasis mark. At the end of the first visible label it removed a closing mark. Removing just the source newline could also make adjacent style delimiters ambiguous. This is an editing contract for MDEditor; it is not a claim that every boundary behaves identically in Typora.

## Decision

Recognize empty carets at the visible or raw edges of prose lines and adjacent paragraphs, headings, list items, quotes and tasks. Convert the boundary into an internal source selection and reuse the existing retained-fragment formatter. Dispatch only the composed deletion, without temporary selections or paragraph splits entering the document or history. Preserve both inline styles, independent link destinations/titles and shared reference definitions. Keep the first block's heading/container/task identity. Remove right-hand heading metadata; convert a retained Setext heading to the equivalent ATX level and remove optional closing ATX hashes when joining.

Keep adjacent style runs unambiguous with the established empty-comment boundary. Put the caret at the retained left content edge, inside its style or link label, so subsequent input continues there. Remove a nearby empty paragraph without discarding the enclosing styles/link. Do not jump across extra blank paragraphs to concatenate distant text.

At an adjacent complete top-level code, table, rule, raw HTML or block-math boundary, navigate into that block using the existing navigation anchor without flattening or deleting its source. Editing inside raw syntax continues through the existing commands. Images, complex nested structure endpoints and explicit hard breaks remain separate follow-up work.

For multiple carets, format all disjoint joins together and semantically park the other lanes. Map parked points within a converted Setext title to its retained text offset in the new ATX title. Apply subsequent ordinary-lane changes directly to those parked points, without round-tripping them through the inverse join mapping. Ordinary lanes use the existing Markdown-prefix and Unicode/indent-aware deletion commands; eligible nonempty selections retain the existing balanced deletion. Compose all lanes into one history item and retain the main selection. Deduplicate carets requesting the same join; CodeMirror then normalizes identical resulting carets. The command does not intercept composition or read-only content, and source mode keeps literal character deletion.

Check local prose edges before attempting a full parsed-tree traversal. Ordinary character deletion returns to the existing path without a whole-document traversal. Joining requires parsing within 50 ms and traversal of at most 50,000 nodes; overlapping unsupported plans or unavailable syntax return to the existing path. These guards do not establish large-document latency or safe behavior at every unsupported boundary.

## Consequences

Basic paragraph joining becomes reversible without damaging hidden style/link syntax. State tests compare independent rendered HTML, exact source, typing context, Unicode/CRLF, reference identity, mixed lanes, duplicate carets and original selection through undo. Browser and native WebView tests exercise application bindings and inspect source, styles, checkbox state and history. WebDriver setup uses complete navigation events for modifiers and real unmodified Backspace/Delete; it does not establish physical system keyboard or IME behavior.

Remaining work includes structural interior endpoints, arbitrary nesting and raw/prose mixed selections, explicit hard-break and whitespace preferences, large-document measurements, real system IME, copy preferences/RTF, output quality and release validation. The full Typora objective remains open.
