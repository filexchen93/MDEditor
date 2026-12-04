# 0006: Preview security model

- Status: Accepted
- Date: 2026-08-23

## Context

Markdown may contain raw HTML, dangerous URLs, remote media and diagram programs. Preview convenience must not become filesystem, network or script authority.

## Decision

Treat all document content as untrusted. Sanitize preview HTML with an explicit allowlist, reject scripts, event attributes and dangerous URL protocols, and enforce a restrictive CSP. Open approved external protocols in the system browser. Preview transformations never write back to source. Complex renderers run with bounded inputs and stable error fallbacks.

KaTeX runs with trust disabled, strict errors and bounded expansion and sizing.
Mermaid runs at the strict security level with bounded source and graph size;
its generated SVG is parsed as XML and stripped of scripts, event handlers and
non-fragment links before it enters the live document. Both renderers are loaded
on demand behind an abortable editor interface. A renderer exception changes
only that preview to a text-only error state and never dispatches an editor
transaction.

Standalone HTML and print/PDF export pass rendered GFM through an explicit HTML
element and attribute allowlist, then revalidate link and image protocols. The
result contains no script, embeds a restrictive CSP, and is written through a
user-selected native path with atomic replacement. Export is a disposable
derivative and never advances the document revision or saved revision.

### M6 output-pipeline amendment — 2026-09-14

Styled HTML, unstyled HTML and print/PDF share one sanitized semantic body.
Unstyled output contains no presentation `<style>` and sets `style-src 'none'`;
styled and print output add only the application-owned static stylesheet.

Relative local images are eligible for embedding only when the source document
belongs to the active explicitly authorized workspace. Resolution reuses the
native path-containment, symlink, supported-raster-type and 16 MiB read boundary;
remote and existing data sources never enter that filesystem path. Returned data
URLs are revalidated before insertion. Export additionally limits embedded image
occurrences and aggregate serialized data, and a failed authorized read aborts
before any output is written.

Mermaid export reuses the same strict renderer and parsed-SVG sanitizer as live
preview. The sanitizer removes scripts, event attributes, non-fragment links and
remote CSS references. The resulting SVG is serialized into a validated base64
data URL and placed in an `<img>`, rather than adding renderer-owned SVG markup or
styles directly to the standalone HTML body. Diagram count and aggregate data
are bounded. Invalid or failed diagrams abort before output is written while the
canonical Markdown remains unchanged.

The 2026-09-15 output-fidelity slice renders Mermaid labels as SVG text instead
of `foreignObject`. SVG styles may reference only fragments within the same SVG;
imports, remote/data URLs and script-like CSS remain forbidden. KaTeX export uses
the same trust-disabled, strict, bounded configuration as live preview but emits
native MathML so styled, unstyled and print output do not require executable code
or KaTeX CSS. Generated math must be one `katex` wrapper with MathML-only
descendants and no active or remote attributes. Formula count and aggregate
markup are bounded, and any validation or render failure aborts before writing.

PNG export consumes only that already-sanitized styled document in a sandboxed,
off-screen frame. It accepts only embedded `data:image/*` sources and rejects
remote image loading, so rasterization does not gain ambient network authority.
The disposable raster copy may replace validated MathML with strict,
trust-disabled KaTeX HTML for browser painting, without changing the standalone
HTML or canonical Markdown. Frame loading has a timeout, output height and total
pixels are bounded, and a failed rasterization produces no file. The desktop
command independently accepts only a bounded byte sequence with a PNG signature
and uses the same atomic replacement discipline as other exports.

Pagination is presentation-only. A document may contain the inert, sanitized
`<div class="page-break"></div>` marker, and the editor inserts that exact text
through the ordinary undoable Markdown transaction path. Application-owned CSS
hides the marker outside print media and applies only `break-after: page` there.
The automatic top-level-heading option similarly emits a fixed selector for later
H1 elements and the generated footnote section; document content cannot inject
CSS or choose a broader selector through this setting.

PDF headers and footers are also presentation-only. Persisted templates are
limited to 200 characters, reject control characters and recognize only the
fixed `${title}`, `${pageNo}`, `${pageCount}` and `${totalPages}` variables. The
renderer converts page variables to the browser-owned `page`/`pages` counters and
escapes quotes, backslashes and HTML style terminators before placing literals in
`@page` margin boxes. Empty templates emit no margin-box rule, and unstyled HTML
never receives the print stylesheet.

The optional Pandoc DOCX adapter is a separate capability boundary. Before the
native command is reached, the UI creates an unstyled derivative and rejects
scripts, frames, plugin elements, and every remote or relative image source;
only validated embedded image data URLs may cross the boundary. The desktop side
detects the external executable, reports the official installation guide when it
is missing, runs `pandoc --sandbox` from a temporary directory, bounds HTML and
DOCX sizes, validates the DOCX ZIP signature, and atomically replaces the chosen
destination. Pandoc is therefore never a core runtime dependency and cannot turn
DOCX export into ambient workspace or network authority.

### M6 document-style and HTML-preview amendment — 2026-09-16

Installed document themes are parsed as CSS, bounded and rewritten under a
document-only selector for both editor and styled export. Remote imports and
resource URLs are rejected. Advanced local CSS is stored separately and applied
only after the user explicitly enables it; it is still scoped to the document
surface. Unstyled HTML never receives either stylesheet.

Hybrid HTML previews originate only from complete Markdown parser ranges. The
editor accepts a conservative inline/block tag set and a small attribute set,
then passes the fragment through the existing export sanitizer before mounting
it. Script, iframe, style, event-handler and media-source markup stays visible
as editable source. Links inside the preview have navigation attributes removed;
activating the preview instead reveals the exact original range. Preview widgets
cannot write to Markdown or grant network/filesystem capabilities.

## Alternatives considered

- Disable all raw HTML in source: rejected because preservation is required for lossless editing.
- Trust local files: rejected because downloaded or shared local files remain attacker-controlled.
- Rely on CSP alone: rejected because defense in depth requires sanitization and capability isolation.

## Consequences

Some embedded content will be blocked or require explicit user action. Sanitizer, protocol and capability policies become security-sensitive dependencies with regression tests.

## Review conditions

Review for every new renderer, embeddable media type, external protocol or permission-bearing Tauri command.
