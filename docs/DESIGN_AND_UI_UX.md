# Design System & UI/UX Architecture

Social-Hub follows a high-contrast monochrome **Crisp Studio / Daylight Canvas** aesthetic inspired by studio productivity tools: flat surfaces, hairline borders, tight corner radii, tabular numbers, and zero decorative clutter.

---

## 1. Visual Design Tokens ([tailwind.config.ts](../tailwind.config.ts) & [globals.css](../src/app/globals.css))

### Color Palette
| Token | Value | Usage |
| :--- | :--- | :--- |
| `apple.canvas` | `#ffffff` | Card & modal primary surfaces |
| `apple.parchment` | `#fafafa` | Global page background & frosted sub-nav |
| `apple.pearl` | `#f4f4f5` | Subtle hover/chip containers |
| `apple.ink` | `#111827` | Primary headings & body copy |
| `apple.ink-subtle` | `#374151` | Secondary labels |
| `apple.ink-muted` | `#6b7280` | Captions, hints, metadata |
| `apple.body-muted` | `#9ca3af` | Placeholder & disabled text |
| `apple.black` | `#0a0a0a` | Top Global Navigation bar |
| `apple.blue` / `blue-focus` | `#0066cc` / `#0052a3` | Interactive links, focus rings, active indicators |
| `apple.hairline` | `#e5e7eb` | Primary `1px` borders & card dividers |
| `apple.divider-soft` | `#f3f4f6` | Internal list dividers |

### Typography
- **Body (`--font-sans`):** `-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", system-ui, sans-serif` — base `15px`, `line-height: 1.5`, `-0.01em` tracking, font smoothing enabled.
- **Scale:**
  - `apple-headline`: `32px` / `1.15` / `-0.02em`
  - `apple-tagline`: `18px` / `1.35` / `-0.01em`
  - `apple-body`: `15px` / `1.5` / `-0.01em`
  - `apple-caption`: `13px` / `1.4` / `-0.005em`
- Use `tabular-nums` on timestamps, progress percentages, view counters, and queue indices (`#1`, `#2`) to avoid layout jitter.

### Geometry & Elevation (Strict `<= 8px` Radius Ceiling)
- `sharp-xs` / `apple-pill`: `2px` / `4px`
- `apple-sm`: `4px` (buttons, inputs, badges, scrollbars)
- `apple-md`: `6px` (cards, dropdowns)
- `apple-lg` / `xl` / `2xl` / `3xl`: capped at `8px` (modals, command palette)
- Shadows:
  - `shadow-apple-soft`: `0 1px 2px rgba(0, 0, 0, 0.04)`
  - `shadow-apple-product`: `0 8px 24px rgba(0, 0, 0, 0.08)`

---

## 2. Layout & Navigation Architecture

```text
RootLayout (src/app/layout.tsx)
├── PublicNavGate -> GlobalNav (#0a0a0a sticky 48px header, user menu / Sign In)
├── BatchUploadProvider (non-blocking background batch queue state)
│   ├── Public Pages (/, /login, /reset-password, /account-status, /privacy, /terms, /grievance, /data-deletion, /cookies)
│   └── WorkspaceShell (src/components/layout/workspace-shell.tsx)
│       ├── Frosted Sub-Nav / Workspace Sidebar & Tab Links
│       ├── SubNavFrosted (sticky page title + action bar)
│       └── Page Content (Dashboard, Upload, Calendar, Channels, Analytics, History, Settings, Admin)
├── CommandPalette (Cmd/Ctrl+K modal for G+D/U/C/H/A/L/S navigation & quick connect)
└── ToastProvider (react-hot-toast studio styling + UndoToast)
```

---

## 3. Core Shared UI Primitives (`src/components/ui/`)

| Component | Path | Design Role |
| :--- | :--- | :--- |
| `AppleCard` / `Card` | [card.tsx](../src/components/ui/apple/card.tsx) | `canvas`, `parchment`, `dark`, and `utility` surfaces (`6px` radius, hairline border) |
| `AppleButton` | [button.tsx](../src/components/ui/apple/button.tsx) | Consistent sizes & variants (`primary`, `secondary`, `ghost`, `danger`) |
| `AppleBadge` | [badge.tsx](../src/components/ui/apple/badge.tsx) | Platform (`youtube`, `facebook`, `instagram`) & status (`success`, `warning`, `error`, `neutral`) pills |
| `AppleInput` | [input.tsx](../src/components/ui/apple/input.tsx) | Monochrome hairline form input primitives |
| `AlertBanner` | [alert-banner.tsx](../src/components/ui/alert-banner.tsx) | Actionable error/warning/info callouts |
| `ConfirmModal` | [confirm-modal.tsx](../src/components/ui/confirm-modal.tsx) | Non-native confirmation modal for destructive actions (channel disconnect, key removal, account deletion) |
| `PaginationBar` | [pagination-bar.tsx](../src/components/ui/pagination-bar.tsx) | Compact URL-link and stateful pagination bar across History, Admin, Drafts, and Analytics |
| `LocalTime` | [local-time.tsx](../src/components/ui/local-time.tsx) | Hydration-safe UTC→local browser timestamp renderer |
| `UndoToast` | [undo-toast.tsx](../src/components/ui/undo-toast.tsx) | Post-batch undo bar calling `cancelBatchDraftsAction` |

---

## 4. Signature UX Flows & Guardrails
- **Pre-Flight File Feedback Before Upload:** Immediately warns creators when a selected video exceeds Supabase Free tier's 50 MB Storage limit while scheduling for Instagram, keeping large files unblocked for YouTube/Facebook and offering an inline verified `HostedVideoUrl` option with a guided setup modal (`HostedUrlGuideModal`).
- **Pre-Distribute Safety Dialog (`DistributeConfirmModal`):** Explicitly notifies the user *before* dispatching whether oversized videos will be skipped on Instagram without a hosted link.
- **Hydration-Safe Local Times (`<LocalTime />`):** Prevents SSR vs client timezone mismatches across Dashboard, Calendar, and History.
- **Guided Integrations (`InstagramPreConnectModal`, `GeminiGuideModal`):** In-app step-by-step modals prevent common OAuth Business-link errors and invalid API key confusion without sending creators away to raw documentation mid-task.
- **Keyboard-First Navigation:** `Cmd/Ctrl + K` opens `CommandPalette` anywhere in the workspace (`G D`, `G U`, `G C`, `G H`, `G A`, `G L`, `G S`).
