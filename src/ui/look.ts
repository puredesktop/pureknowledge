import { createGlobalStyle, css } from 'styled-components'
import { PALETTE_DARK, PALETTE_LIGHT } from './palette.generated'

/**
 * The look: a library of what the team knows. White sheets ruled with hairlines, dense and aligned,
 * with square corners and no shadows on rows.
 *
 * Backgrounds are white and neutral grey only (--n-*). Colour is never an area. It is saved for what acts or says something,
 * and there it is solid: PureKnowledge's teal on the wordmark and the main action, and in the shared look of what is selected, edge to edge; the
 * system colours on status labels and marks, the same in every app: amber needs you, blue is working, green is done, red has
 * failed, violet is AI, teal is people, grey has not started. A status always keeps its word.
 * A page's own words, headings, tables and images are content and keep their look; the page reads on white.
 *
 * Everything the shared frame and editor draw reads --platform-colors-* and --pure-chrome-*, so those are set here. They are
 * set on body, not :root: the desktop's appearance rules say !important on :root, and an element's own value still beats one
 * it would inherit. The desktop's glass and tints stop at the door.
 */

const NEUTRAL_LIGHT = `--n-ground: #eef0f2; --n-panel: #f6f7f8; --n-sheet: #ffffff; --n-hover: #eef0f2; --n-selected: #e6e8eb; --n-line: #c8ccd2; --n-fence: #e2e5e8; --n-strong: #8d939b; --n-ink: #14171a; --n-soft: #474c54; --n-faint: #666c75; --n-disabled: #8d939b; --n-text-selection: #d3d7dc; --n-btn-line: #c3c8cf; --n-btn-foot: #a7adb5; --n-zebra: rgb(0 0 0 / 0.025);`
const NEUTRAL_DARK = `--n-ground: #141414; --n-panel: #212121; --n-sheet: #1c1c1c; --n-hover: #262626; --n-selected: #303030; --n-line: #3a3a3a; --n-fence: #2b2b2b; --n-strong: #6e6e6e; --n-ink: #ededed; --n-soft: #c2c2c2; --n-faint: #9c9c9c; --n-disabled: #7d7d7d; --n-text-selection: #4a4a4a; --n-btn-line: #3a3a3a; --n-btn-foot: #5a5a5a; --n-zebra: rgb(255 255 255 / 0.03);`
/**
 * Sepia: the desktop's warm paper in place of white, light theme only. Declared on :root, where --platform-colors-* are
 * still the desktop's own values; ROLES (on body) then derive the shared variables from these, so nothing refers to itself.
 */
const NEUTRAL_SEPIA = `--n-ground: var(--platform-colors-bg, #f4ecd8); --n-panel: var(--platform-colors-surface-subtle, #f7f0e1); --n-sheet: var(--platform-colors-surface, #fcf8ef); --n-hover: var(--platform-colors-surface-hover, #f1e8d4); --n-selected: var(--platform-colors-surface-selected, #eadfc6); --n-line: var(--platform-colors-border, #d9cbaf); --n-fence: var(--platform-colors-divider, #e8dcc4); --n-strong: #a8977a; --n-ink: var(--platform-colors-text, #33260f); --n-soft: var(--platform-colors-text-secondary, #5a4a30); --n-faint: var(--platform-colors-text-muted, #7a6a4f); --n-disabled: #a8977a; --n-text-selection: #e6d6b0; --n-btn-line: #d2c3a5; --n-btn-foot: #b9a888; --n-zebra: rgb(90 60 20 / 0.035);`

/** PureKnowledge's colour on everything the frame draws in the app's colour: the wordmark, the desk dot, the main action. */
const FRAME = `--app-acc: var(--p-text); --app-bg: var(--n-panel); --app-text: var(--p-deep); --app-block: var(--p-deep); --app-primary-fill: var(--p-text); --pure-chrome-accent: var(--p-text); --pure-chrome-on-accent: var(--p-on-text);`

/** What each shared variable is here. Read where it is declared, so a held page can restate it over its own light values. */
const ROLES = `
  ${FRAME}

  --platform-colors-bg: var(--n-sheet);
  --platform-colors-background: var(--n-sheet);
  --platform-colors-app-viewport: var(--n-ground);
  --platform-colors-chrome-titlebar: var(--n-sheet);
  --platform-colors-chrome-tab-strip: var(--n-sheet);
  --platform-colors-surface: var(--n-sheet);
  --platform-colors-surface-raised: var(--n-sheet);
  --platform-colors-surface-subtle: var(--n-panel);
  --platform-colors-surface-hover: var(--n-hover);
  --platform-colors-surface-active: var(--n-selected);
  --platform-colors-surface-selected: var(--n-selected);
  --platform-colors-elevated: var(--n-sheet);
  --platform-colors-text: var(--n-ink);
  --platform-colors-text-primary: var(--n-ink);
  --platform-colors-text-secondary: var(--n-soft);
  --platform-colors-text-tertiary: var(--n-faint);
  --platform-colors-text-muted: var(--n-faint);
  --platform-colors-text-disabled: var(--n-disabled);
  --platform-colors-text-inverse: var(--p-failed-on-text);
  --platform-colors-text-on-accent: var(--p-on-text);
  --platform-colors-border: var(--n-line);
  --platform-colors-border-soft: var(--n-fence);
  --platform-colors-border-strong: var(--n-strong);
  --platform-colors-divider: var(--n-fence);
  --platform-colors-selection: var(--n-text-selection);
  --platform-colors-accent: var(--p-text);
  --platform-colors-accent-hover: var(--p-deep);
  --platform-colors-accent-muted: var(--n-selected);
  --platform-colors-accent-text: var(--p-deep);
  --platform-colors-focus: var(--p-text);
  --platform-colors-focus-ring: var(--p-text);
  --platform-colors-success: var(--p-done-text);
  --platform-colors-success-text: var(--p-done-text);
  --platform-colors-success-muted: var(--n-selected);
  --platform-colors-warning: var(--b-amber);
  --platform-colors-warning-text: var(--p-needs-you-text);
  --platform-colors-warning-muted: var(--n-selected);
  --platform-colors-danger: var(--p-failed-text);
  --platform-colors-danger-text: var(--p-failed-text);
  --platform-colors-danger-muted: var(--n-selected);
  --platform-colors-text-danger: var(--p-failed-text);
  --platform-colors-info: var(--p-working-text);
  --platform-colors-semantic-green: var(--p-done-text);
  --platform-colors-semantic-green-text: var(--p-done-text);
  --platform-colors-semantic-green-muted: var(--n-selected);
  --platform-colors-semantic-green-border: var(--p-done-mark);
  --platform-colors-semantic-orange: var(--b-amber);
  --platform-colors-semantic-orange-text: var(--p-needs-you-text);
  --platform-colors-semantic-orange-muted: var(--n-selected);
  --platform-colors-semantic-orange-border: var(--b-amber);
  --platform-colors-semantic-red: var(--p-failed-text);
  --platform-colors-semantic-red-text: var(--p-failed-text);
  --platform-colors-semantic-red-muted: var(--n-selected);
  --platform-colors-semantic-red-border: var(--p-failed-mark);
  --platform-colors-semantic-blue: var(--p-working-text);
  --platform-colors-semantic-blue-text: var(--p-working-text);
  --platform-colors-semantic-blue-muted: var(--n-selected);
  --platform-colors-semantic-blue-border: var(--p-working-mark);

  --pure-chrome-bar: var(--n-sheet);
  --pure-chrome-format-bar: var(--n-sheet);
  --pure-chrome-wordmark-bar: var(--n-sheet);
  --pure-chrome-sidebar: var(--n-sheet);
  --pure-chrome-surface: var(--n-sheet);
  --pure-chrome-paper: var(--n-sheet);
  --pure-chrome-well: var(--n-hover);
  --pure-chrome-hover: var(--n-hover);
  --pure-chrome-selection: var(--n-selected);
  --pure-chrome-line: var(--n-line);
  --pure-chrome-fence: var(--n-fence);
  --pure-chrome-hairline: var(--n-fence);
  --pure-chrome-soft: var(--n-soft);
  --pure-chrome-secondary: var(--n-soft);
  --pure-chrome-muted: var(--n-faint);
  --pure-chrome-tertiary: var(--n-faint);
  --pure-chrome-radius: 3px;
  --pure-chrome-label-size: 10.5px;
  --pure-chrome-label-tracking: 0.05em;
  --platform-radius-sm: 3px;
  --platform-radius-md: 3px;
  --platform-radius-lg: 4px;
  --platform-radius-full: 3px;
  --pure-radius-pill: 3px;
  --platform-palette-dropdown-radius: 3px;
  --platform-button-height-sm: 26px;
  --platform-button-height-md: 30px;
  --pure-disabled-primary: var(--n-disabled);
  --platform-shadow-sm: none;
  --platform-shadow-md: 0 2px 8px rgb(0 0 0 / 0.14);
  --platform-shadow-lg: 0 2px 8px rgb(0 0 0 / 0.14);

  --page-shadow: none;
  --white-panel-shadow: none;
  --glass-blur: none;
  --glass-shadow: 0 2px 8px rgb(0 0 0 / 0.14);
  --glass-panel: var(--n-sheet);
  --glass-panel-strong: var(--n-sheet);
  --glass-card: var(--n-sheet);
  --glass-popover: var(--n-sheet);
  --glass-well: var(--n-hover);
  --glass-edge: var(--n-line);
  --glass-edge-strong: var(--n-strong);
  --glass-line: var(--n-line);
`

/** A button does something: raised on a firm edge, pressed in when pressed, plain grey when it can't be pressed. */
export const quiet = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-sizing: border-box;
  height: 28px;
  min-height: 0;
  padding: 0 10px;
  border: 1px solid var(--n-btn-line);
  border-bottom-color: var(--n-btn-foot);
  border-radius: 3px;
  background: var(--n-sheet);
  box-shadow: 0 1px 1px rgb(0 0 0 / 0.08);
  color: var(--n-ink);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.1s ease, border-color 0.1s ease;

  &:hover:not(:disabled) { border-color: var(--n-btn-foot); background: var(--n-hover); }
  &:active:not(:disabled) { background: var(--n-selected); box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.16); }
  &:disabled { border-color: var(--n-fence); background: var(--n-panel); box-shadow: none; color: var(--n-faint); cursor: default; opacity: 1; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: 2px; }
`


/** The one main action in an area: PureKnowledge's colour, solid. */
export const primaryLook = css`
  border-color: var(--p-text);
  background: var(--p-text);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18), 0 1px 2px rgb(0 0 0 / 0.24);
  color: var(--p-on-text);

  &:hover:not(:disabled) { border-color: var(--p-deep); background: var(--p-deep); }
  &:active:not(:disabled) { background: var(--p-deep); box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.35); }
  &:disabled { border-color: var(--n-fence); background: var(--n-panel); box-shadow: none; color: var(--n-faint); }
`

const dangerLook = css`
  border-color: var(--p-failed-text);
  background: var(--p-failed-text);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18), 0 1px 2px rgb(0 0 0 / 0.24);
  color: var(--p-failed-on-text);

  &:hover:not(:disabled) { border-color: var(--p-failed-deep); background: var(--p-failed-deep); }
  &:active:not(:disabled) { background: var(--p-failed-deep); box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.35); }
  &:disabled { border-color: var(--n-fence); background: var(--n-panel); box-shadow: none; color: var(--n-faint); }
`

/**
 * What is selected: the look every app shares, from the generated palette (--p-chosen, --p-chosen-edge), edge to edge and square,
 * the same on hover. The words stay ink, and everything else in it keeps its own colours.
 */
export const selectedRow = css`
  border-radius: 0;
  background: var(--p-chosen);
  box-shadow: var(--p-chosen-edge);

  &:hover,
  &:hover:not(:disabled) {
    background: var(--p-chosen);
  }
`


/** A finger, or a narrow window: at least 44px to press. Desktop density is untouched. */
export const pressable = css`
  @media (pointer: coarse), (max-width: 768px) {
    min-height: 44px;
  }
`

/**
 * A row of modes (Wiki / Bases, List / Table / Cards / Kanban, Files / Paste): one hairline box, square segments.
 * Every segment is 600 whether chosen or not, and the chosen look is an inset outline, so switching never moves a thing.
 */
export const segmentGroup = css`
  display: inline-flex;
  align-items: stretch;
  box-sizing: border-box;
  max-width: 100%;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  overflow: hidden;
`

export const segment = css<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  box-sizing: border-box;
  height: 28px;
  margin: 0;
  padding: 0 10px;
  border: 0;
  border-right: 1px solid var(--n-line);
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'transparent')};
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  font-family: var(--platform-typography-font-family);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;

  &:last-child { border-right: 0; }
  &:hover { background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')}; color: var(--n-ink); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }

  @media (pointer: coarse), (max-width: 768px) {
    height: auto;
    min-height: 44px;
    padding-inline: 14px;
  }
`

/** A field or a native menu: a hairline box on the sheet, the platform sans, the app's colour only on focus. */
export const fieldLook = css`
  box-sizing: border-box;
  height: 28px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  font-size: 12.5px;

  &::placeholder { color: var(--n-faint); }
  &:hover:not(:disabled):not(:focus) { border-color: var(--n-strong); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -1px; border-color: var(--p-text); }

  @media (pointer: coarse), (max-width: 768px) {
    height: auto;
    min-height: 44px;
  }
`

/** A section's name: small capitals in the platform sans, soft ink. */
export const sectionLabel = css`
  font-family: var(--platform-typography-font-family);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: var(--pure-chrome-label-tracking, 0.05em);
  line-height: 1.2;
  text-transform: uppercase;
  color: var(--n-soft);
`

/** The system colour of a page's workflow status: draft is working (blue), review needs you (amber), verified is done (green), archived is grey. */
export function statusMarkColor(status: string): string {
  switch (status) {
    case 'verified': return 'var(--p-done-mark)'
    case 'review': return 'var(--b-amber)'
    case 'archived': return 'var(--p-idle-mark)'
    default: return 'var(--p-working-mark)'
  }
}

/** A status label: its word in ink with a small solid square of its system colour. A status always keeps its word. */
export const statusLabel = css<{ $status: string }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 22px;
  padding: 0 7px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;

  &::before {
    content: '';
    flex: none;
    width: 7px;
    height: 7px;
    background: ${({ $status }) => statusMarkColor($status)};
  }
`

export const KnowledgeLook = createGlobalStyle`
  :root {
    ${PALETTE_DARK} ${NEUTRAL_DARK}
    /* needs you: amber at full strength, with dark words on it, so it can't be taken for PureKnowledge's teal */
    --b-amber: oklch(0.8 0.165 78);
    --b-on-amber: #22190a;
    ${FRAME}
  }
  :root:not([data-platform-theme='dark']) { ${PALETTE_LIGHT} ${NEUTRAL_LIGHT} }
  :root[data-platform-surface-palette='sepia']:not([data-platform-theme='dark']),
  :root[data-theme='sepia']:not([data-platform-theme='dark']) { ${NEUTRAL_SEPIA} }
  :root body { ${ROLES} }
  /* Held in a page on the desk's warm paper: the ground under the frame. compact-in-room.css keeps every rule under its
     attribute, so this one (like its white counterpart there) sits on html itself. Literal, as the held sepia is. */
  html[data-held-in-room][data-platform-surface-palette='sepia']:not([data-platform-theme='dark']),
  html[data-held-in-room][data-platform-surface-palette='sepia']:not([data-platform-theme='dark']) body,
  html[data-held-in-room][data-theme='sepia']:not([data-platform-theme='dark']),
  html[data-held-in-room][data-theme='sepia']:not([data-platform-theme='dark']) body { background: #fcf8ef; }

  /* The page does not shift sideways when a long page brings its scrollbar, and nothing pushes the window wider. */
  html { scrollbar-gutter: stable; }
  html, body { max-width: 100%; overflow-x: clip; }
  #root { min-width: 0; }
  /* The frame again: the platform names this app's colour on [data-app] too. */
  :root [data-app] { ${FRAME} }

  /* Beats the desktop's frost and wallpaper on body, which say !important too. */
  :root:root:root body { background: var(--n-sheet) !important; color: var(--n-ink); }

  /* The desktop gives sidebars their own warm hairlines and sage selection. */
  :root:root:root body [data-chrome='sidebar'] {
    --pure-chrome-line: var(--n-line);
    --pure-chrome-fence: var(--n-fence);
    --pure-chrome-muted: var(--n-faint);
    --pure-chrome-hover: var(--n-hover);
    --pure-chrome-selection: var(--n-selected);
    background: var(--n-sheet);
    border-right: 1px solid var(--n-line);
  }
  :root:root:root body [data-chrome='sidebar'][data-side='right'] {
    border-right: 0;
    border-left: 1px solid var(--n-line);
  }
  :root:root:root body [data-chrome='sidebar'] :is([aria-current]:not([aria-current='false']), [aria-selected='true'], [data-active]):not([data-chrome]) { box-shadow: none; }
  /* Every row in a list runs edge to edge, square, with what is in it starting 10px in. What is selected has the woven ground and outline;
     hover is the same shape in neutral grey. */
  :root:root body :is([data-chrome='row'], [data-chrome='list-row']) {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    padding-inline: 10px;
    border-radius: 0;
  }
  :root:root body :is([data-chrome='row'], [data-chrome='list-row']):is([aria-current]:not([aria-current='false']), [aria-selected='true'], [data-active]) {
    ${selectedRow}
    font-weight: 600;
  }
  /* A tool that is on (Bold and so on) is pressed, not selected: grey, with ink, no colour. */
  :root:root body :is([data-chrome='toolbar-control'], [data-editor-toolbar] button):is([aria-pressed='true'], [data-active]) {
    border-radius: var(--pure-chrome-radius);
    background: var(--n-selected);
    box-shadow: none;
    color: var(--n-ink);
  }

  /* The shared toolbar draws its controls and dropdowns as pills (999px); here they are square like every other button. */
  :root:root body :is([data-chrome='toolbar-control'], [data-chrome='toolbar-select']) { border-radius: var(--pure-chrome-radius); }

  /* Counts, times, status lines and section labels in the platform sans, not the mono of the old family look. */
  :root:root body :is([data-chrome='meta'], [data-chrome='section-label']) { font-family: var(--platform-typography-font-family); letter-spacing: 0; }

  /* A panel's head: its name in small capitals on a band a shade down from the sheet. */
  :root:root body [class*='PanelToolbarHeader__StyledWrap-'] {
    --platform-kicker-color: var(--n-soft);
    flex: none;
    margin: 0;
    padding: 0 4px 0 2px;
    border-bottom: 1px solid var(--n-line);
    background: var(--n-panel);
  }
  :root:root body [class*='PanelToolbarHeader__StyledRow-'] { min-height: 36px; }

  /* Every platform button, one design. A word that only reads as a link stays one. The writing bar keeps its flat tools. */
  :root:root body button[class*='Button__StyledButton-']:not([data-pureknowledge-flat], [data-editor-toolbar] *) {
    ${quiet}
  }
  :root:root body button[class*='Button__StyledButton-'][data-pureknowledge-primary] {
    ${primaryLook}
  }
  :root:root body button[class*='Button__StyledButton-'][data-pureknowledge-danger] {
    ${dangerLook}
  }

  /* The library: the same buttons; rows told apart by a hairline and a shade, each with its menu always there. */
  :root:root body [class*='DocumentSwitcher__SecondaryButton-'] {
    ${quiet}
  }
  :root:root body [class*='DocumentSwitcher__PrimaryButton-'] {
    ${quiet}
    ${primaryLook}
  }
  :root:root body [class*='DocumentSwitcher__Row-']:nth-child(even) { background-image: linear-gradient(var(--n-zebra), var(--n-zebra)); }
  :root:root body [class*='DocumentSwitcher__ItemMenuTrigger-'] { opacity: 1; visibility: visible; }

  /* A notice: a full outline in its status colour on grey, with a small square of it. The outline is the component's own border,
     which knows the kind, and the square inherits that colour. */
  :root:root body [class*='InlineBanner__StyledRoot-'] {
    background: var(--n-panel);
    color: var(--n-ink);
  }
  :root:root body [class*='InlineBanner__StyledRoot-']::before {
    content: '';
    flex: none;
    box-sizing: border-box;
    width: 8px;
    height: 8px;
    border: 4px solid;
    border-color: inherit;
  }
  /* Dots are small squares. */
  :root:root body [class*='AppHeader__HomeDot-'] { border-radius: 1px; }
  :root input:is([type='checkbox'], [type='radio']) { accent-color: var(--p-text); }
  /* Native menus and fields open in the theme's own colours, not a white list on a dark sheet. */
  :root:not([data-platform-theme='dark']) body :is(select, input, textarea):not([data-compact-room] *) { color-scheme: light; }
  :root[data-platform-theme='dark'] body :is(select, input, textarea):not([data-compact-room] *) { color-scheme: dark; }

  /* A narrow window: bars wrap rather than clip, and a dialog keeps a 12px margin each side. */
  @media (max-width: 768px) {
    :root body [role='dialog'],
    :root body [data-selector='modal'] {
      box-sizing: border-box;
      max-width: calc(100vw - 24px);
    }
    :root body [data-chrome='toolbar'],
    :root body [data-editor-toolbar] [role='toolbar'] {
      flex-wrap: wrap;
      height: auto;
      min-height: 36px;
    }
  }

  /* A finger, or a narrow window: every control at least 44px to press. Desktop density is untouched, and so is the
     compact copy held in a page with a mouse (the block below raises it for a finger only). */
  @media (pointer: coarse), (max-width: 768px) {
    :root:root body button[class*='Button__StyledButton-']:not([data-pureknowledge-flat], [data-editor-toolbar] *, [data-compact-room] *),
    :root:root body :is([class*='DocumentSwitcher__SecondaryButton-'], [class*='DocumentSwitcher__PrimaryButton-']):not([data-compact-room] *),
    :root:root body :is([data-chrome='toolbar-control'], [data-chrome='toolbar-select'], [role='tab']):not([data-compact-room] *) {
      height: auto;
      min-height: 44px;
      padding-inline: 14px;
    }
    :root:root body :is(input:not([type='checkbox'], [type='radio'], [type='hidden'], [type='file']), textarea, select):not([data-compact-room] *) {
      min-height: 44px;
    }
    /* 16px at least, so a phone does not zoom in; the page's title keeps its own larger size. */
    :root:root body :is(input:not([type='checkbox'], [type='radio'], [type='hidden'], [type='file'], [aria-label='Page title']), textarea, select):not([data-compact-room] *) {
      font-size: max(16px, 1em);
    }
    :root:root body input:is([type='checkbox'], [type='radio']) {
      width: 20px;
      height: 20px;
      margin: 0;
    }
  }

  /* Held in a page (compact-in-room.css) with a finger: the compact controls grow to 44px to press. With a mouse the
     28px density stays. Kept here because compact-in-room.css holds only selectors that start from the attribute. */
  @media (pointer: coarse) {
    [data-compact-room] [data-compact-part='sheet'] button,
    [data-compact-room] .knowledge-compact-start-action button,
    [data-compact-room] .knowledge-compact-back {
      height: auto;
      min-height: 44px;
    }
    [data-compact-room] .knowledge-compact-search input {
      height: auto;
      min-height: 44px;
      font-size: max(16px, 1em);
    }
  }

`
