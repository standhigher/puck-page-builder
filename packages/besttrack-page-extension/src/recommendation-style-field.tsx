import type { FieldProps } from "@standhigher/puck-page-builder/runtime";
import { createBestTrackAdminI18n } from "./admin";

const selectorStyles = `
.bt-recommendation-style {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  container-type: inline-size;
}
.bt-recommendation-style button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 9px 4px;
  border: 1px solid #dedfe2;
  border-radius: 8px;
  background: #fff;
  color: #303030;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms, border-color 140ms, box-shadow 140ms;
}
.bt-recommendation-style button[aria-pressed=false]:enabled:hover { background: #f5f5f5; border-color: #aaa; }
.bt-recommendation-style button[aria-pressed=true] {
  background: #f7f7f7;
  color: #000;
  font-weight: 600;
  border-color: #000;
  box-shadow: 0 0 0 .5px #000;
}
.bt-recommendation-style button:focus-visible { outline: 2px solid #005bd3; outline-offset: 1px; }
.bt-recommendation-style button:disabled { opacity: .5; cursor: not-allowed; }
@container (max-width: 278px) {
  .bt-recommendation-style button { gap: 5px; }
  .bt-recommendation-style svg { width: 30px; }
}
`;

export function RecommendationStyleField({ value, onChange, disabled, adminLocale }: FieldProps) {
  const { t } = createBestTrackAdminI18n(adminLocale);
  const label = t("editor.fields.recommendations.displayStyle");
  const selected = value === "grid" ? "grid" : "carousel";

  return <>
    <style>{selectorStyles}</style>
    <div className="pb-inspector-field__heading"><p>{label}</p></div>
    <div className="bt-recommendation-style" role="group" aria-label={label}>
      {(["carousel", "grid"] as const).map((style) => (
        <button key={style} type="button" aria-pressed={selected === style} disabled={disabled}
          onClick={() => { if (selected !== style) onChange(style); }}>
          <svg aria-hidden="true" width="37" height="23" viewBox="0 0 64 40" fill="currentColor">
            {style === "grid" ? [1, 17, 33, 49].map(x => <g key={x}>
              <rect x={x} y="4" width="13" height="14" rx="2.6" />
              <rect x={x} y="22" width="13" height="14" rx="2.6" opacity=".48" />
            </g>) : <>
              <rect x="12" y="6" width="18" height="27" rx="2.6" />
              <rect x="33" y="6" width="18" height="27" rx="2.6" />
              <path d="M7 14l-5 6 5 6m50-12 5 6-5 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </>}
          </svg>
          {t(`editor.fields.recommendations.${style}`)}
        </button>
      ))}
    </div>
  </>;
}
