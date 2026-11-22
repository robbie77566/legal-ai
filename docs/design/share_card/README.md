# Share card (Open Graph image)

`apps/web/app/(daybreak)/opengraph-image.png` is the 1200 × 630 image Facebook, iMessage, Slack and search show when a page of the site is shared. It is rendered from `card.html` here with the local Chromium:

```
node docs/design/share_card/render.cjs "$PWD/docs/design/share_card/card.html" "apps/web/app/(daybreak)/opengraph-image.png"
```

Rules for its words (2026-11-22): nothing that addresses the viewer's situation ("your loved one's conviction") because Meta's personal-attributes policy refuses ads that imply a criminal record, and boosted link posts carry this image; no outcome words; the short statement stays on the card. Change the headline here and in `apps/web/app/(daybreak)/layout.tsx` together.
