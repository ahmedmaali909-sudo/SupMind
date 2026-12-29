export const defaults = {
  enabled: true, maintenance: false, pdf_mib: 20, chat_rate: 10,
  language: "fr", registrations: true, documents: true, indexing: true,
};
export type Settings = typeof defaults;
export function validSettings(value: unknown): value is Settings {
  if (!value || typeof value !== "object") return false;
  const s = value as Settings;
  return Object.keys(s).length === Object.keys(defaults).length
    && Object.entries(defaults).every(([key, def]) => Object.hasOwn(s,key) && typeof s[key as keyof Settings] === typeof def)
    && Number.isInteger(s.pdf_mib) && s.pdf_mib >= 1 && s.pdf_mib <= 20
    && Number.isInteger(s.chat_rate) && s.chat_rate >= 1 && s.chat_rate <= 10
    && ["fr","ar","en"].includes(s.language);
}
