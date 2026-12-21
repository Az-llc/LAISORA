import * as l10n from "@vscode/l10n";
import { buttonElement, element } from "./element";
import { handleSegmentedArrow, setRovingState } from "./segmented-keys";
import { renderSwitch, rowNote, row, section, sectionParts, settingsButton, switchButton } from "./settings-rows";
import { appearanceSectionTitle } from "./accent-settings";
import { createReplyFormatPreview } from "./reply-format-preview";
import { settingsGeneralTitle } from "../settings-labels";
import {
  REPLY_FONT_SIZES, REPLY_LINE_HEIGHT_KEYS, REPLY_SHAPE_VARIANTS, REPLY_STYLES,
  type ReplyFormatSetting, type ReplyFormatSettings, type ReplyLineHeight, type ReplyShapeVariant, type ReplyStyle,
} from "../reply-format-settings";

type SegmentedSetting = "shape" | "style" | "lineHeight" | "fontSize";
type SwitchSetting = "alignNumbers" | "foldSections";
type SettingValue = ReplyFormatSettings[ReplyFormatSetting];

export interface ReplyFormatTab {
  readonly layoutCard: HTMLElement;
  readonly revealTarget: HTMLElement;
  render(state: ReplyFormatSettings | undefined, figures: boolean, replyTo: number | undefined): void;
  anchor(setting: ReplyFormatSetting): HTMLElement;
}

function styleLabels(): Record<ReplyStyle, { label: string; note: string }> {
  return {
    plain: { label: l10n.t("Plain layout"), note: l10n.t("Separates parts with rules and space, without boxes or fills. What you need to do is shown with the YOU mark and an accent line.") },
    label: { label: l10n.t("Labels and rules"), note: l10n.t("Turns headings into labels and separates the evidence with rules. What you need to do is shown with a left line and a strong label.") },
    card: { label: l10n.t("Colored cards"), note: l10n.t("Puts the conclusion on a filled band and frames what you need to do and each evidence item.") },
    lane: { label: l10n.t("Left lines"), note: l10n.t("Runs a line down the left of each part and fills only what you need to do.") },
    headline: { label: l10n.t("Headline reading"), note: l10n.t("Draws every heading at the same size, with the tags in one column and the text in the next, so your eye runs straight down the headings. The kind of each part shows only in the colour of its tag.") },
    off: { label: l10n.t("Off"), note: l10n.t("Shows replies as ordinary text. Numbers are not aligned and parts are not folded.") },
  };
}

function shapeLabels(): Record<ReplyShapeVariant, string> {
  return { summary: l10n.t("Summary of the part"), labels: l10n.t("Fixed labels") };
}

function lineHeightLabels(): Record<ReplyLineHeight, string> {
  return { standard: l10n.t("Standard"), wide: l10n.t("Wide"), wider: l10n.t("Wider") };
}

export function createReplyFormatTab(category: HTMLElement, write: (setting: ReplyFormatSetting, value: SettingValue) => number, openAppearance: () => void): ReplyFormatTab {
  let settings: ReplyFormatSettings | undefined;
  let previewKey = "";
  const pending: Record<ReplyFormatSetting, { readonly id: number; readonly value: SettingValue } | null> = { shape: null, style: null, alignNumbers: null, foldSections: null, lineHeight: null, fontSize: null };

  const request = (setting: ReplyFormatSetting, value: SettingValue): void => {
    if (settings === undefined || pending[setting] !== null || settings[setting] === value) return;
    pending[setting] = { id: write(setting, value), value };
    draw();
  };
  const shown = (setting: SegmentedSetting): SettingValue | undefined => pending[setting]?.value ?? settings?.[setting];

  const layout = element("div", "settings-reply-layout");
  const controls = element("div", "settings-reply-controls");
  const preview = createReplyFormatPreview();
  const pane = sectionParts(l10n.t("Preview"), "settings-reply-preview-title", "settings-section settings-reply-preview-pane");
  layout.append(controls, pane.wrap);
  category.appendChild(layout);

  const segmentedRadios = new Map<SegmentedSetting, HTMLButtonElement[]>();
  function segmented<V extends Exclude<SettingValue, boolean>>(setting: SegmentedSetting, options: ReadonlyArray<readonly [V, string]>, extraClass = ""): HTMLElement {
    const group = element("div", `settings-segmented ${extraClass}`.trim());
    group.id = `setting-reply-format-${setting}`;
    group.setAttribute("role", "radiogroup");
    const radios = options.map(([value, text]) => {
      const radio = buttonElement("settings-segment", text);
      radio.id = `${group.id}-${value}`;
      radio.setAttribute("role", "radio");
      radio.dataset.value = String(value);
      radio.tabIndex = -1;
      radio.disabled = true;
      radio.addEventListener("click", () => request(setting, value));
      group.appendChild(radio);
      return radio;
    });
    group.addEventListener("keydown", (event) => handleSegmentedArrow(event, radios, (radio) => radio.click(), () => settings !== undefined && pending[setting] === null));
    segmentedRadios.set(setting, radios);
    return group;
  }
  const checkedRadio = (setting: SegmentedSetting) => (): HTMLButtonElement | undefined =>
    segmentedRadios.get(setting)?.find((radio) => radio.getAttribute("aria-checked") === "true");

  const styles = styleLabels();
  const layoutCard = section(controls, l10n.t("Reply layout"));
  const shapes = shapeLabels();
  const shapeText = row(layoutCard, l10n.t("How headings are written"), l10n.t("How the reply shape has Claude write each heading: a short tag and a one-line summary of that part, so the headings alone tell you the reply, or only the name of the part. If the installed reply-shape file is still as LAISORA wrote it, the file is rewritten right away and the change applies to conversations started afterwards."),
    segmented("shape", REPLY_SHAPE_VARIANTS.map((variant) => [variant, shapes[variant]] as const)), checkedRadio("shape"));
  const styleGroup = segmented("style", REPLY_STYLES.map((style) => [style, styles[style].label] as const), "settings-reply-segmented-wrap");
  const styleText = row(layoutCard, l10n.t("Reply appearance"), l10n.t("Choose how headings, dividers and emphasis are drawn in Claude's replies. The reply text and what is copied do not change."), styleGroup, checkedRadio("style"));
  styleText.parentElement?.classList.add("settings-row-stack");
  const styleNote = rowNote(styleText, "settings-row-note", "");
  styleNote.setAttribute("aria-live", "polite");
  const switches: Record<SwitchSetting, HTMLButtonElement> = {
    alignNumbers: switchButton("setting-reply-format-align-numbers"),
    foldSections: switchButton("setting-reply-format-fold-sections"),
  };
  const alignNumbersText = row(layoutCard, l10n.t("Align numbers in a column"), l10n.t("In lines shaped “item: number unit”, align the number at the right end of the line so numbers stack in a column and are easier to compare."), switches.alignNumbers);
  const foldSectionsText = row(layoutCard, l10n.t("Fold the parts from the evidence down"), l10n.t("Folds every part except the conclusion and what you need to do into one line: the heading, the item count and the start of the first item. Click to open it. Off does not fold and shows no fold marks."), switches.foldSections);
  for (const setting of Object.keys(switches) as SwitchSetting[]) {
    switches[setting].addEventListener("click", () => request(setting, settings?.[setting] !== true));
  }

  const textCard = section(controls, l10n.t("Text"));
  const lineHeights = lineHeightLabels();
  const fontSizeText = row(textCard, l10n.t("Text size"), l10n.t("The size of the reply text. Headings, notes, labels and code change by the same ratio. “Match VS Code” follows VS Code's chat font size (chat.fontSize), not the editor's."),
    segmented("fontSize", REPLY_FONT_SIZES.map((size) => [size, size === "vscode" ? l10n.t("Match VS Code") : `${size} px`] as const)), checkedRadio("fontSize"));
  const lineHeightText = row(textCard, l10n.t("Line spacing"), l10n.t("The space between the lines of a reply. Wider spacing makes the lines of a long reply easier to follow."),
    segmented("lineHeight", REPLY_LINE_HEIGHT_KEYS.map((key) => [key, lineHeights[key]] as const)), checkedRadio("lineHeight"));
  const texts: Record<ReplyFormatSetting, HTMLElement> = { shape: shapeText, style: styleText, alignNumbers: alignNumbersText, foldSections: foldSectionsText, fontSize: fontSizeText, lineHeight: lineHeightText };

  const head = element("div", "settings-reply-preview-head");
  const body = element("div", "settings-reply-preview-body");
  body.id = "settings-reply-preview-body";
  const toggle = settingsButton("settings-link settings-reply-preview-toggle", l10n.t("Collapse"), "settings-reply-preview-toggle", false);
  toggle.setAttribute("aria-controls", body.id);
  toggle.setAttribute("aria-expanded", "true");
  toggle.addEventListener("click", () => {
    const collapse = !pane.wrap.hasAttribute("data-collapsed");
    pane.wrap.toggleAttribute("data-collapsed", collapse);
    toggle.textContent = collapse ? l10n.t("Expand") : l10n.t("Collapse");
    toggle.setAttribute("aria-expanded", String(!collapse));
  });
  const jump = settingsButton("settings-link settings-reply-preview-jump", l10n.t("Open {0}", appearanceSectionTitle()), "setting-reply-format-open-appearance", false);
  jump.title = l10n.t("You can change the accent color in “{1}” under “{0}”. The preview uses that color too.", settingsGeneralTitle(), appearanceSectionTitle());
  jump.addEventListener("click", openAppearance);
  head.append(pane.heading, jump, toggle);
  const frame = element("div", "settings-reply-preview-frame");
  frame.tabIndex = 0;
  frame.setAttribute("role", "group");
  frame.setAttribute("aria-labelledby", pane.heading.id);
  frame.appendChild(preview.element);
  const lead = element("p", "settings-row-description settings-reply-preview-lead",
    l10n.t("Changes show here and in conversations right away."));
  body.append(lead, frame);
  pane.wrap.append(head, body);

  function draw(): void {
    for (const [setting, radios] of segmentedRadios) {
      const focused = radios.some((radio) => radio === document.activeElement);
      for (const radio of radios) {
        setRovingState(radio, "aria-checked", settings !== undefined && radio.dataset.value === String(shown(setting)));
        radio.disabled = settings === undefined;
      }
      if (!radios.some((radio) => radio.tabIndex === 0)) radios[0].tabIndex = 0;
      if (focused) checkedRadio(setting)()?.focus();
    }
    for (const setting of Object.keys(switches) as SwitchSetting[]) {
      renderSwitch(switches[setting], settings?.[setting] === true, settings === undefined || pending[setting] !== null || shown("style") === "off");
    }
    styleNote.textContent = settings === undefined ? "" : styles[shown("style") as ReplyStyle].note;
  }

  return {
    layoutCard,
    revealTarget: layoutCard.closest<HTMLElement>(".settings-section") ?? layout,
    render(state, figures, replyTo) {
      for (const setting of Object.keys(pending) as ReplyFormatSetting[]) if (pending[setting]?.id === replyTo) pending[setting] = null;
      settings = state;
      draw();
      const key = JSON.stringify([settings, figures]);
      if (settings === undefined || key === previewKey) return;
      previewKey = key;
      preview.render(settings, figures);
    },
    anchor: (setting) => texts[setting],
  };
}
