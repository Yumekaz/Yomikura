import english from "./guide/guide-en";

export type GuideMessages = Record<keyof typeof english, string>;

const guides = import.meta.glob<GuideMessages>(["./guide/guide-*.ts", "!./guide/guide-en.ts"], { import: "default" });
export async function browserSetupCopy(language: string) {
  const load = guides[`./guide/guide-${language}.ts`];
  if (language === "en" || !load) return { copy: english, language: "en" };
  try { return { copy: await load(), language }; }
  catch { return { copy: english, language: "en" }; }
}
