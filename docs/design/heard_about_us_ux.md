# "How did you hear about us?" — UX design

Status: designed and built 2026-12-04 · Owner: founder · Stories: [Snot Nose Legal — "Where did you hear about us" user stories](https://claude.ai/artifact/Ka4QTprrTGLoaHjBTxaujQ) (A1–A4, B1–B2, C1–C2, D1)

One optional question appears after the free check's result: a quiet card under the next steps, nine short choices, and a Skip link. A family can answer it with one tap or ignore it. Buyers who never answered are asked once more, as an optional field, on the account step. Staff see the answer on the case file, and the founder sees the totals on `/ops/sources`.

## 1. Review of the stories

The stories hold up. Six design changes came out of the review, and the build follows them:

| # | Finding | Change |
| --- | --- | --- |
| R1 | Nine full-sentence buttons stacked on a 360px phone take about 470px. That is a second screen of "form" under the result. Wrapping pills did not fix it: at 360px most labels are too wide to pair, so they still stacked one per row (checked in a 360px screenshot). | Short labels (§4) in a fixed two-column grid of tiles. Labels wrap inside their tile. That gives five rows, about 270px. The full meaning stays in the stored code. |
| R2 | On a fit result the card could compete with the one action that matters, "Continue — $299". | The card sits **below** the call to action, has no accent border, uses muted text, and is visibly secondary (§3). |
| R3 | "Thank you" replacing the card moves the focus point for keyboard and screen-reader users. | Focus moves to the thank-you line, which is announced politely (§6). |
| R4 | The account step (A4) is a form already, so tiles would look odd there. | A native `<select>`, marked optional, under "Your name (optional)" (§5). |
| R5 | A family who skipped on the check and then buys has not been asked twice by surprise. | The account step asks only when this browser has no answer. Skipping on the check does not count as an answer, which is what A4 intends. |
| R6 | A one-line reason helps answer rates without pressure. | Helper line: "Optional. It tells us where to reach more families." It states a true reason, makes no promise, and has no urgency. |

## 2. Where it appears

```
/check ── questions ──▶ result screen
                          ├─ not-a-substitute line
                          ├─ outcome card (title, body, resources or "Continue — $299")
                          └─ HEARD-FROM CARD  ◀── new, only if this browser has no answer/skip yet
/buy ── disclosures ──▶ account step
                          └─ "How did you hear about us? (optional)" select ◀── new, only if no answer in this browser
/ops/cases/:id ── header meta line ── "· heard: Facebook group" ◀── new
/ops/sources ◀── new ADMIN page
```

It never appears:

- among the eligibility questions, or before the result
- on or near the seven pre-payment disclosures
- on the signed-in returning-family path, which skips the account step
- on counsel sign-up, which is out of scope

## 3. The result-screen card

```
┌───────────────────────────────────────────────┐
│ One quick question: how did you hear     Skip │
│ about us?                                     │
│ Optional. It tells us where to reach more     │
│ families.                                     │
│                                               │
│ [Facebook post or ad ] [A Facebook group    ] │
│ [Google or other     ] [Friend or family    ] │
│ [ search             ]                        │
│ [Someone in prison   ] [Support or family   ] │
│ [ or jail            ] [ group              ] │
│ [Lawyer or legal aid ] [News, radio or      ] │
│                        [ podcast            ] │
│ [Somewhere else                             ] │
└───────────────────────────────────────────────┘
          ↓ tap any tile
┌───────────────────────────────────────────────┐
│ Thank you.                                    │
└───────────────────────────────────────────────┘
```

- **Surface:** `border-db-line`, `bg-db-surface`, 16px padding, 12px radius, 24px above it. No accent colour anywhere on the card.
- **Title:** 15px semibold. **Helper:** 13px `text-db-muted`.
- **Skip:** a text button, top right, 13px, underlined, muted. Tapping it hides the card and records nothing on the server.
- **Tiles:** a two-column grid with 8px gaps. Each tile is `rounded-xl` with a 1px `border-db-line`, left-aligned 14px text with snug leading, and padding 8px × 12px. Minimum height 44px, the touch-target floor. Labels wrap to two lines inside their tile. "Somewhere else" spans both columns. Hover or focus draws an accent border. While a tap is saving, every tile is disabled for about 300ms.
- **Order:** fixed, as in §4, with "Somewhere else" last. No default is selected, and the order is not shuffled: shuffling would make a family's second visit look different, and with this little traffic the order bias is small.
- **When it shows:** only once a draft token exists, which is about 200ms after the result renders. The card fades in at 150ms, so the result never jumps. Nothing above the card moves.
- **Failure:** if the save fails, the card still says "Thank you." The family is never shown an error for something optional.
- **Memory:** `localStorage['snl_heard']` = `answered` | `skipped`. Either value suppresses the card on later checks in this browser, including after the resume prompt. If storage is blocked (private mode), the card may show again. That is acceptable.

## 4. Choices and words

The stored code never changes. Labels can be reworded without changing what past answers mean. Adding a choice is allowed; renaming or merging codes is not.

| Code | Tile (EN) | Tile (ES) |
| --- | --- | --- |
| `facebook` | Facebook post or ad | Publicación o anuncio de Facebook |
| `facebook_group` | A Facebook group | Un grupo de Facebook |
| `search` | Google or other search | Google u otro buscador |
| `family_friend` | Friend or family | Amigo o familiar |
| `inside` | Someone in prison or jail | Alguien en prisión o cárcel |
| `organisation` | Support or family group | Grupo de apoyo o de familias |
| `lawyer` | Lawyer or legal aid | Abogado o asistencia legal |
| `news` | News, radio or podcast | Noticias, radio o podcast |
| `other` | Somewhere else | En otro lugar |

| String | EN | ES |
| --- | --- | --- |
| Title | One quick question: how did you hear about us? | Una pregunta rápida: ¿cómo supo de nosotros? |
| Helper | Optional. It tells us where to reach more families. | Opcional. Nos ayuda a saber dónde llegar a más familias. |
| Skip | Skip | Omitir |
| Thanks | Thank you. | Gracias. |
| Account field label | How did you hear about us? (optional) | ¿Cómo supo de nosotros? (opcional) |
| Account placeholder | Choose one (optional) | Elija una (opcional) |

The account step's other strings are English-only today, so its new field is English-only too. The Spanish label is kept ready for when that page is translated.

## 5. Account step (A4)

```
Email                [                    ]
Password             [                    ]
Your name (optional) [                    ]
How did you hear about us? (optional)
                     [ Choose one (optional)   ▾ ]
[        Continue to payment        ]
```

- A native `<select>` with the same nine labels and an empty first option. Leaving it empty sends nothing.
- It is shown only when `localStorage['snl_heard'] !== 'answered'`.
- Picking a choice does not move focus or change the button. The answer rides along with the checkout request.

## 6. Accessibility

- The card is a `section` with `aria-labelledby` pointing at its title. The tiles sit in a `div role="group"` with the same label. Each tile is a `button`, not a radio, because tapping it acts at once.
- After an answer, focus moves to the "Thank you." paragraph (`tabIndex=-1`), which sits inside an `aria-live="polite"` region. After Skip, focus moves to the outcome heading, so it is never left on a removed node.
- Text contrast follows the Daybreak tokens. Muted text on the surface already passes AA (`BrandReadability.test.tsx`).
- With `prefers-reduced-motion`, the card appears without fading.

## 7. Staff surfaces

**Case file (C2).** The header meta line gains "· heard: <EN label>" when the case has an answer, and "· heard: not answered" otherwise. It is read-only and appears on family cases only.

**Sources page (C1), `/ops/sources`, ADMIN only, ops palette:**

```
Sources                                            [7 days][30 days][90 days]  from [____] to [____]
Where families say they heard about us. Answers are what people remember: read them as direction, not exact counts.

 Finished checks 212 │ Answered 141 (67%) │ Fits 120 │ Paid reviews 9

 Source                     Checks  Fits  Paid  Paid / checks
 A Facebook group               58    31     4       6.9%
 Facebook post or ad            40    22     2       5.0%
 ...
 Not answered                   71    40     2       2.8%
 (rows under 5 checks are greyed: "too few to compare")

 What they said vs. the link they clicked (checks with both)
 Said \ link tag      facebook   google   (none)
 A Facebook group           12        1       45
 ...
```

- The presets set the dates in Central time. The default is the last 30 days.
- Counts only: no names, no emails, no case links.
- An empty range shows "No finished checks in these dates."
- Rows under 5 checks show at 50% opacity with a "too few to compare" note.

## 8. What this design does not do

- No free-text "Other, please say".
- No follow-up question asking which group.
- No incentive for answering.
- No reminder to answer.
- No use of the answer anywhere the family can see after the card closes: not in the report, not in emails, not on the case page.
