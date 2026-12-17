# AUIN interface design

**Product** — AUIN runs open-weight AI models on older PCs and lets people share faster machines with trusted users.

**Character** — Calm, exact, and understated.

**World** — An anodized aluminum shortwave receiver. The Braun T 1000 uses a rectangular enclosure, grouped controls, a tuning scale, and selective orange coding. AUIN borrows those material and hierarchy cues for a distinct digital interface. [Museum Angewandte Kunst collection](https://sammlung-digital.museumangewandtekunst.de/detailpage/collection/becfeb67-8b99-4245-9d31-5375af6eb7cf) · [Powerhouse collection](https://collection.powerhouse.com.au/object/474059)

**Moments** — The connection signal changes when a model host becomes available. The reply rate appears in a fixed-width readout after generation finishes.

**Signature** — A single amber dot in the connection readout. The adjacent text names the state so the color never carries the message alone.

## Visual decisions

1. Give each screen one focal point. The console leads with the conversation, Settings leads with the most common action, and the site leads with one headline and a primary Windows download.
2. Use the 4 px spacing scale for controls, with larger steps between groups. The shared baseline makes relationships visible without wrapping every section in a box.
3. Use a rail and a transcript with one shared edge. The site uses download rows and a separate routing section so links can be scanned by platform.
4. Use IBM Plex Sans for reading and IBM Plex Mono for connection state, worker codes, and rates. Reserve heavier weights for headings and decisions. [IBM Plex](https://github.com/IBM/plex)
5. Use warm charcoal, graphite, and warm white with one amber accent. Reserve the accent for the main action, focus, links, and the connection signal.
6. Concentrate fine grain on the shell and header. Keep the transcript and fields visually quiet, with consistent one-pixel lines and a small corner radius.
7. Show actual model names, reachable workers, errors, and verified application status. The website links to real downloads and gives a practical recommendation for live mode. [NN/G usability heuristics for complex apps](https://www.nngroup.com/articles/usability-heuristics-complex-applications/)
8. Give motion a source and a purpose. Settings opens toward the trigger on wide screens, closing clears it immediately, and reduced-motion mode skips the transition. The kiosk curtain changes immediately on a key press.

## Interaction decisions

9. Keep frequently used controls close to the task. Download options and public registry actions open on demand. [NN/G progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/)
10. Use verbs that tell users what happens next. Examples include **Scan**, **Download model**, **Stop**, and **Hide console**. When Ollama is unreachable, the app tells users what to start. [GOV.UK error messages](https://design-system.service.gov.uk/components/error-message/)
11. Make the empty conversation actionable. **Choose a model** jumps to the compute panel, including on a narrow screen. [Carbon empty states](https://v10.carbondesignsystem.com/patterns/empty-states-pattern/)
12. Keep the status line legible through model loading, reasoning, generation, interruption, and completion. Use live status for important changes while token updates stay in the transcript. [WCAG status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
13. Keep keyboard behavior native. Use buttons, visible field labels, a native modal dialog, and a clear focus outline. Settings can close with Escape. [WAI modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [GOV.UK accessibility guidance](https://www.gov.uk/service-manual/helping-people-to-use-your-service/understanding-wcag)
14. Give primary controls 40–44 px of height. Wrap download rows, settings actions, and long pairing codes on narrow screens. [WCAG pointer targets](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
15. Keep font files local and compressed. Text appears immediately with a fallback during font loading, and a paired app remains styled offline. [web.dev web-font guidance](https://web.dev/articles/font-best-practices)
16. Use native confirmations and transient secrets. The operator explicitly reveals the pairing code. Wallet approval stays in the wallet interface, and public enrollment reports its actual deployment status.

## Review before adding a screen

Check whether a user can tell what to do in a few seconds. Read the copy with an offline engine, an empty model list, and a failed pairing. Tab through a narrow viewport, check that focused controls stay visible, and zoom in far enough to make wrapping problems obvious. Test with real model names and long worker addresses. Every decorative choice should reinforce the material, hierarchy, or state.
