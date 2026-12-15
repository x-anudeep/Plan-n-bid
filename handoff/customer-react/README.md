# PLAN N BID · U.S. Stair customer quotation flow (React)

This is the React version of the customer quotation flow prototype: portal sign-in and quote request, the request waiting for review, uploading plans, review and send, U.S. Stair's scope call, quotation progress, my quotations, and the Decide screen with the "Why U.S. Stair" and "Next steps" pages. It has the same 8 screens, copy, sample data and behaviour as the HTML version, built with React 18 and Vite.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/, works from any folder
```

## How it's organised

| Path | What it is |
| --- | --- |
| `src/App.jsx` | Prototype shell: Prev / Next, screen menu, light / dark, hash routing (`#sign-up`, `#decide`…) |
| `src/routes.js` | The flow: route key, screen, menu label, in prototype order. Links to staff screens (Jobs, Projects, Home) open the U.S. Stair staff prototype in a new tab |
| `src/screens/*.jsx` | One file per screen (8) |
| `src/screens/index.js` | Route → screen component, each loaded on demand |
| `src/runtime.js` | Shared helpers: the screen logic base class, `useScreen` hook, style and link helpers |
| `src/shell.css` | Styles for the prototype bar only |
| `tools/convert.mjs` | Converter that generated `src/screens` from the HTML prototype's `screens/*.dc.html` |
| `tools/names.mjs` | Screen names, plus the extra way-forward buttons added to some bottom bars |

## How a screen works

Each screen file has three parts:

1. **`CSS`**: the screen's styles. It's rendered in a `<style>` tag while the screen is on, and uses the same colour variables as the HTML version (`--ink`, `--paper`, `--brand`…). Dark is the default, and `.light` switches the theme.
2. **`class Component extends DCLogic`**: the screen's logic, carried over unchanged from the HTML version.
   - `this.state` / `this.setState` hold the state.
   - `renderVals()` builds the view model: every value and handler the markup uses.
   - All sample data is hard-coded here.
3. **`export default function <Screen>()`**: the markup as JSX. It reads the view model as `v`.

Screen state is kept for the whole session, so you can move around the flow and come back to where you were, the same as the HTML version.

Screen names:

| Route | File | Who sees it |
| --- | --- | --- |
| `#sign-up` | PortalSignIn | Customer: sign in or request a quote (engineer notes on the right of each step) |
| `#request-waiting` | RequestWaiting | Customer: request waiting for U.S. Stair to accept |
| `#upload-plan` | UploadPlan | Customer: upload plans |
| `#review-components` | ReviewAndSend | Customer: review what AI found, then send |
| `#scope-call` | ScopeCall | U.S. Stair staff: scope call and assign an estimator |
| `#receive-quotation` | QuotationProgress | Customer: quotation in progress |
| `#my-quotations` | MyQuotations | Customer: all their quotations |
| `#decide` | Decide | Customer: read the quotation, accept, revise or decline |

## Notes for engineers

- **It's still a prototype.** The screens were converted mechanically, so the JSX mirrors the original markup and the logic stays in one class per screen.
- **Moving to production:** when building the real app, split screens into smaller components, replace `renderVals()` sample data with API calls (see `docs/openapi.yaml` in the customer-flow handoff package), and move to your router and styling approach.
- **Hand-offs between screens use `sessionStorage`,** where a screen uses them. In production, pass these as URL parameters.
- **Prototype-only controls:** "(demo)" buttons, preview switches and the top prototype bar. Don't build these.
- **Regenerating screens:** after a change to the HTML prototype, run `node tools/convert.mjs <folder with the .dc.html screens>` and `node tools/write-index.mjs`. Any hand edits in `src/screens` would be overwritten.
